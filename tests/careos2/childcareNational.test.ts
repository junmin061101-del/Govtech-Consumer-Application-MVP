import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { childcareCpmsSource, nonSeoulArcodes } from "@/lib/server/sources/childcareNational";
import { syncFacilities } from "@/lib/server/facilities";
import { store } from "@/lib/server/store";
import { fresh } from "../helpers";

// 가상 어린이집 (실존 시설·개인정보 아님)
const XML = `<response><item><stcode>41111000001</stcode><crname>가상 해님 어린이집</crname><crtypename>국공립</crtypename><crstatusname>정상</crstatusname><craddr>경기도 수원시 장안구 가상로 1</craddr><crcapat>40</crcapat><crchcnt>30</crchcnt><la>37.30</la><lo>127.01</lo><ew_cnt_00>3</ew_cnt_00></item></response>`;

const env = { ...process.env };
beforeEach(() => fresh());
afterEach(() => {
  process.env = { ...env };
});

describe("서울 밖 어린이집 (cpmsapi030 키 자리)", () => {
  it("서울 밖 시군구 코드: 구가 있는 시는 구 코드만", () => {
    const codes = nonSeoulArcodes();
    expect(codes.some((c) => c.startsWith("11"))).toBe(false);
    expect(codes).toContain("41111");
    expect(codes).not.toContain("41110");
    expect(codes).toContain("26110");
  });

  it("키가 없으면 건너뛴다", async () => {
    delete process.env.CHILDCARE_CPMS_KEY;
    const r = await childcareCpmsSource().run();
    expect(r.parts[0].skipped).toMatch(/CHILDCARE_CPMS_KEY/);
    expect(r.facilities).toEqual([]);
  });

  it("키가 오면 지정 시군구를 받아 시군구 코드·입소대기까지 저장한다 (행정동 경계 없는 지역도)", async () => {
    process.env.CHILDCARE_CPMS_KEY = "k";
    process.env.CHILDCARE_CPMS_ARCODES = "41111";
    const src = childcareCpmsSource({ fetch: (async () => new Response(XML)) as unknown as typeof fetch });
    const r = await syncFacilities([src]);
    expect(r.total).toBe(1);
    const [saved] = await store().list<Record<string, unknown>>("facilities");
    expect(saved).toMatchObject({ id: "41111000001", sigunguCode: "41111", sidoCode: "41", source: "childcare-cpms", waitlist: [3, 0, 0, 0, 0, 0] });
  });
});
