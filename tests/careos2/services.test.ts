import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { memoryCache } from "@/sources/bokjiro";
import { loadCandidates, SERVICES, syncServices } from "@/lib/server/services";
import { store } from "@/lib/server/store";
import { fresh } from "../helpers";

const gov = JSON.parse(readFileSync("tests/fixtures/careos2/gov24-sample.json", "utf8"));
const fx = (f: string) => readFileSync(`tests/fixtures/careos2/${f}`, "utf8");

/** 원천 API 흉내: 보조금24 JSON 3종 + 복지로 XML 4종 */
function fakeFetch(opts: { failGov?: boolean } = {}) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    if (url.includes("odcloud")) {
      if (opts.failGov) return new Response("err", { status: 500 });
      const ep = url.includes("serviceDetail") ? "serviceDetail" : url.includes("supportConditions") ? "supportConditions" : "serviceList";
      return new Response(JSON.stringify({ totalCount: gov[ep].length, data: gov[ep] }));
    }
    if (url.includes("NationalWelfarelist")) return new Response(fx("bokjiro-central-list.xml"));
    if (url.includes("NationalWelfaredetailed")) return new Response(fx("bokjiro-central-detail.xml"));
    if (url.includes("LcgvWelfarelist")) return new Response(fx("bokjiro-local-list.xml"));
    if (url.includes("LcgvWelfaredetailed")) return new Response(fx("bokjiro-local-detail.xml"));
    return new Response("?", { status: 404 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("공공 혜택 수집 배치 (§3.5)", () => {
  beforeEach(() => {
    fresh();
    process.env.DATA_GO_KR_SERVICE_KEY = "test-key";
  });
  afterEach(() => delete process.env.DATA_GO_KR_SERVICE_KEY);

  it("보조금24·복지로를 자체 DB 에 적재하고, 출처(citation)·지역 코드를 붙인다", async () => {
    const { f } = fakeFetch();
    const r = await syncServices(new Date("2026-12-08T20:00:00Z"), { fetch: f, cache: memoryCache() });
    expect(r.gov24).toMatchObject({ written: expect.any(Number) });
    expect(r.bokjiro).toMatchObject({ central: 3, local: expect.any(Number), stale: false });
    expect(r.lastSuccessAt).toBeTruthy();
    const all = await store().list<Record<string, any>>(SERVICES);
    expect(all.some((x) => x.source === "GOV24")).toBe(true);
    expect(all.some((x) => x.source === "BOKJIRO_CENTRAL")).toBe(true);
    const local = all.find((x) => x.source === "BOKJIRO_LOCAL" && x.serviceId === "WLF00005700");
    expect(local).toMatchObject({ regionCodes: ["51830"], citation: { source: "BOKJIRO_LOCAL", serviceId: "WLF00005700" } });
    expect(all.every((x) => x.citation?.sourceUrl !== undefined)).toBe(true);
    expect((await loadCandidates()).every((x) => x.audience !== "PROVIDER")).toBe(true);
  });

  it("다음 날 바뀐 게 없으면 쓰지 않고, 복지로 상세는 다시 부르지 않는다 (지자체는 수정일 그대로)", async () => {
    await syncServices(new Date("2026-12-08T20:00:00Z"), { fetch: fakeFetch().f, cache: memoryCache() });
    const { f, calls } = fakeFetch();
    const r = await syncServices(new Date("2026-12-09T20:00:00Z"), { fetch: f, cache: memoryCache() });
    expect(r.gov24).toMatchObject({ written: 0, removed: 0 });
    expect(calls.filter((u) => u.includes("LcgvWelfaredetailed"))).toHaveLength(0);
  });

  it("원천 오류면 직전 스냅샷을 지우지 않고, 마지막 성공 시각을 유지한다. 키가 없으면 건너뛴다", async () => {
    const first = await syncServices(new Date("2026-12-08T20:00:00Z"), { fetch: fakeFetch().f, cache: memoryCache() });
    const before = (await store().list(SERVICES)).length;
    const r = await syncServices(new Date("2026-12-09T20:00:00Z"), { fetch: fakeFetch({ failGov: true }).f, cache: memoryCache() });
    expect(r.gov24).toHaveProperty("error");
    expect(r.lastSuccessAt).toBe(first.lastSuccessAt);
    expect((await store().list(SERVICES)).length).toBe(before);
    delete process.env.DATA_GO_KR_SERVICE_KEY;
    expect((await syncServices()).gov24).toHaveProperty("skipped");
  });
});
