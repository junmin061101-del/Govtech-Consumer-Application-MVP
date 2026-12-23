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

  it("수집 주제를 넓혀 처음 들어온 사업은 받되 '신규'로 보지 않는다 (유아학비 = 영유아·교육)", async () => {
    // 교육 주제에만 있는 사업 1건
    const withEdu = (edu: boolean) => {
      const base = fakeFetch().f as unknown as (u: string) => Promise<Response>;
      return (async (url: string) => {
        if (url.includes("NationalWelfarelist") && url.includes("intrsThemaArray=100"))
          return new Response(edu ? `<wantedList><totalCount>1</totalCount><resultCode>0</resultCode><servList><servId>WLF00000969</servId><servNm>유아학비 지원(3~5세 누리과정 지원)</servNm><jurMnofNm>교육부</jurMnofNm><servDgst>유치원에 다니는 유아</servDgst><svcfrstRegTs>20210903</svcfrstRegTs><lifeArray>영유아</lifeArray><intrsThemaArray>교육</intrsThemaArray></servList></wantedList>` : `<wantedList><totalCount>0</totalCount><resultCode>0</resultCode></wantedList>`);
        return base(url);
      }) as unknown as typeof fetch;
    };
    const seen = async () => (await store().get<{ firstSeenAt: string }>(SERVICES, "BOKJIRO_CENTRAL_WLF00000969"))?.firstSeenAt;
    // 예전 기록: 교육 주제를 받은 적이 없다
    await syncServices(new Date("2026-12-08T20:00:00Z"), { fetch: withEdu(false), cache: memoryCache() });
    const run = (await store().get<Record<string, unknown>>("sync_runs", "services"))!;
    delete run.bokjiroFilters;
    await store().set("sync_runs", "services", run);
    const r = await syncServices(new Date("2026-12-23T20:00:00Z"), { fetch: withEdu(true), cache: memoryCache() });
    expect(r.bokjiroFilters).toContain("infantEducation");
    expect(await seen()).toBe("");
    // 다음 날부터 새로 생긴 사업은 신규다
    await store().delete(SERVICES, "BOKJIRO_CENTRAL_WLF00000969");
    await syncServices(new Date("2026-12-24T20:00:00Z"), { fetch: withEdu(true), cache: memoryCache() });
    expect(await seen()).toBe("2026-12-24T20:00:00.000Z");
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

describe("복지로 상세를 다시 안 부른 날", () => {
  it("목록 값(태그·등록일)은 새로 계산하고 상세 글은 유지", async () => {
    const { parseList } = await import("@/sources/bokjiro");
    const { fromBokjiro, refreshFromList } = await import("@/lib/server/services");
    const it0 = parseList(fx("bokjiro-central-list.xml")).items[0];
    const now = new Date("2026-12-08T00:00:00Z");
    const old = { ...fromBokjiro("central", { ...it0, trgterIndvdlArray: [] }, null, now), target: "가상 대상 (상세)", content: "첫째 줄&#13;둘째 줄", householdTags: [] };
    const next = refreshFromList("central", { ...it0, trgterIndvdlArray: ["다문화·탈북민"] }, old, now);
    expect(next.target).toBe("가상 대상 (상세)");
    expect(next.content).toBe("첫째 줄\n둘째 줄"); // 예전에 저장한 글의 줄바꿈 기호도 정리
    expect(next.householdTags).toEqual(["MULTICULTURAL", "NORTH_DEFECTOR"]);
    expect(next.registeredYmd).toBe(it0.lastModYmd);
    expect(next.hash).not.toBe(old.hash);
  });

  it("중앙부처 기준일은 상세의 기준연도(crtrYr)다. 등록일로 대신하지 않고, 상세를 다시 안 부른 날에도 남는다", async () => {
    const { parseDetail, parseList } = await import("@/sources/bokjiro");
    const { fromBokjiro, refreshFromList, sourceAsOf } = await import("@/lib/server/services");
    const { asOfText } = await import("@/lib/benefits");
    const it0 = parseList(fx("bokjiro-central-list.xml")).items[0];
    const det = parseDetail(fx("bokjiro-central-detail.xml"));
    const now = new Date("2026-12-08T00:00:00Z");
    expect(det.refYear).toBe("2026");
    expect(JSON.stringify(det)).not.toMatch(/&(#13|lsquo|rsquo);/); // 원문 기호가 화면에 글자로 나오지 않게
    const full = fromBokjiro("central", it0, det, now);
    expect(sourceAsOf(full)).toBe("2026");
    expect(asOfText(sourceAsOf(full))).toBe("2026년");
    expect(sourceAsOf(refreshFromList("central", it0, full, now))).toBe("2026");
    expect(sourceAsOf(fromBokjiro("central", it0, null, now))).toBe("");
    expect(asOfText("20260220")).toBe("2026.02.20");
  });
});
