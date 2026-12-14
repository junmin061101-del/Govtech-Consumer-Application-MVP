// 전국 어린이집 — 정보공개포털 API(cpmsapi030)로 CSV 대체: 시설코드 ID, 입소대기, 키 없으면 CSV, 예전 ID 기록 이전 (가상 응답)
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FACILITIES, migrateFacilityIds, syncFacilities } from "@/lib/server/facilities";
import { childcareCpmsSource, CPMS_SOURCE, NON_SEOUL_SIGUNGU } from "@/lib/server/sources/childcareCpms";
import { SHEET_SOURCE, sheetId } from "@/lib/server/sources/childcareSheet";
import { store } from "@/lib/server/store";
import { fresh } from "../helpers";

const SGG = "41135"; // 성남시 분당구
const row = (stcode: string, name: string, extra = "") =>
  `<item><stcode>${stcode}</stcode><crname>${name}</crname><crtypename>국공립</crtypename><crstatusname>정상</crstatusname><craddr>경기도 성남시 분당구 가상로 ${stcode.slice(-2)}</craddr><crcapat>40</crcapat><crchcnt>30</crchcnt><la>37.38</la><lo>127.12</lo><datastdrdt>2026-12-14</datastdrdt><ew_cnt_02>3</ew_cnt_02>${extra}</item>`;
const xml = (...items: string[]) => `<?xml version="1.0" encoding="UTF-8"?><response><item>${""}</item>${items.join("")}</response>`.replace("<item></item>", "");
const fetcher = (bySgg: Record<string, string | Error>) =>
  (async (url: string) => {
    const code = new URL(url).searchParams.get("arcode")!;
    const v = bySgg[code];
    if (v instanceof Error) throw v;
    return new Response(v ?? xml(), { status: 200 });
  }) as unknown as typeof fetch;

beforeEach(() => fresh());
afterEach(() => delete process.env.CHILDCARE_CPMS_KEY);

describe("정보공개포털 API 전국 소스", () => {
  it("서울 밖 시군구만, 키 없으면 건너뜀", async () => {
    expect(NON_SEOUL_SIGUNGU.some((c) => c.startsWith("11"))).toBe(false);
    expect(NON_SEOUL_SIGUNGU.length).toBeGreaterThan(200);
    const r = await childcareCpmsSource({ key: () => undefined }).run();
    expect(r.facilities).toHaveLength(0);
    expect(r.parts[0].skipped).toContain("CSV");
  });

  it("시설코드 ID·입소대기·CSV ID 연결표, 오류 문구에 키를 남기지 않는다", async () => {
    const src = childcareCpmsSource({ key: () => "SECRETKEY", codes: [SGG, "41131"], fetcher: fetcher({ [SGG]: xml(row("41135000011", "가상 해님 어린이집")), "41131": new Error("fetch failed key=SECRETKEY&arcode=41131") }) });
    const r = await src.run();
    expect(r.facilities[0]).toMatchObject({ id: "41135000011", source: CPMS_SOURCE, capacity: 40, enrolled: 30, vacancy: 10 });
    expect(r.facilities[0].waitlist?.[2]).toBe(3);
    expect(r.complete).toBe(false);
    expect(JSON.stringify(r.parts)).not.toContain("SECRETKEY");
    expect(r.aliases?.[sheetId(SGG, "가상 해님 어린이집", "경기도 성남시 분당구 가상로 11")]).toBe("41135000011");
  });
});

describe("CSV → API 넘어가기", () => {
  it("받은 시군구의 CSV 자료를 지우고, 리뷰·빈자리 알림·신청 작업을 시설코드로 옮긴다", async () => {
    const oldId = sheetId(SGG, "가상 해님 어린이집", "경기도 성남시 분당구 가상로 11");
    await store().set(FACILITIES, oldId, { id: oldId, kind: "daycare", name: "가상 해님 어린이집", source: SHEET_SOURCE, sigunguCode: SGG, lat: 37.38, lng: 127.12 });
    await store().set(FACILITIES, "cc41131_other", { id: "cc41131_other", kind: "daycare", name: "못 받은 구", source: SHEET_SOURCE, sigunguCode: "41131", lat: 37.4, lng: 127.1 });
    await store().set("reviews", `${oldId}_u1`, { facilityId: oldId, uid: "u1", rating: 5, text: "", tags: [], nickname: "가", updatedAt: null });
    await store().set("vacancy_alerts", "a1", { uid: "u1", target: { type: "facility", facilityId: oldId, facilityName: "가상 해님 어린이집" } });
    await store().set("agent_tasks", "t1", { owner: "u1", target: { type: "facility", id: oldId, name: "가상 해님 어린이집" } });

    const src = childcareCpmsSource({ key: () => "K", codes: [SGG, "41131"], fetcher: fetcher({ [SGG]: xml(row("41135000011", "가상 해님 어린이집")), "41131": new Error("down") }) });
    await syncFacilities([src], new Date("2026-12-14T00:00:00Z"));

    expect(await store().get(FACILITIES, oldId)).toBeNull();
    expect(await store().get(FACILITIES, "41135000011")).not.toBeNull();
    expect(await store().get(FACILITIES, "cc41131_other")).not.toBeNull(); // 못 받은 시군구는 그대로
    expect(await store().get("reviews", `${oldId}_u1`)).toBeNull();
    expect(await store().get("reviews", "41135000011_u1")).toMatchObject({ facilityId: "41135000011" });
    expect(await store().get("vacancy_alerts", "a1")).toMatchObject({ target: { facilityId: "41135000011" } });
    expect(await store().get("agent_tasks", "t1")).toMatchObject({ target: { id: "41135000011" } });
  });

  it("같은 ID 끼리는 옮기지 않는다", async () => {
    expect(await migrateFacilityIds({ a: "a", "": "b" })).toEqual({ reviews: 0, alerts: 0, tasks: 0 });
  });
});
