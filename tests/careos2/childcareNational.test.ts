import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { childcareCpmsSource, childcareSheetSource, decodeCsv, nonSeoulArcodes } from "@/lib/server/sources/childcareNational";
import { syncFacilities } from "@/lib/server/facilities";
import { store } from "@/lib/server/store";
import { fresh } from "../helpers";

const CSV = [
  "어린이집코드,어린이집명,어린이집유형,운영현황,주소,전화번호,정원,현원,위도,경도,기준일자",
  "41111000001,수원 해님,국공립,정상,경기도 수원시 장안구 정자로 1,031-000-0000,40,35,37.30,127.01,2026-11-30",
  "26110000002,부산 달님,가정,정상,부산광역시 중구 중앙대로 2,051-000-0000,20,20,35.10,129.03,2026-11-30",
  "11110000003,종로 별님,민간,정상,서울특별시 종로구 1,02-000-0000,30,10,37.57,126.98,2026-11-30",
  "41111000004,폐지된 곳,민간,폐지,경기도 수원시 1,,10,0,37.3,127.0,2026-11-30",
].join("\n");

const env = { ...process.env };
beforeEach(() => fresh());
afterEach(() => {
  process.env = { ...env };
});

describe("전국 어린이집 (SHEET 월 스냅샷 + cpmsapi030 키 자리)", () => {
  it("서울 밖 시군구 코드: 구가 있는 시는 구 코드만", () => {
    const codes = nonSeoulArcodes();
    expect(codes.some((c) => c.startsWith("11"))).toBe(false);
    expect(codes).toContain("41111");
    expect(codes).not.toContain("41110");
    expect(codes).toContain("26110");
  });

  it("EUC-KR CSV 도 읽는다", () => {
    const euc = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]); // "한글"
    expect(decodeCsv(euc.buffer)).toBe("한글");
    expect(decodeCsv(new TextEncoder().encode("﻿a,b").buffer as ArrayBuffer)).toBe("a,b");
  });

  it("URL 이 없으면 건너뛰고, 있으면 서울 밖만 받아 시군구 코드까지 붙여 저장 · 28일 안엔 다시 받지 않는다", async () => {
    let calls = 0;
    const f = (async () => (calls++, new Response(CSV))) as unknown as typeof fetch;
    const now = () => new Date("2026-12-08T00:00:00Z");
    expect((await childcareSheetSource({ fetch: f, now }).run()).parts[0].skipped).toMatch(/CHILDCARE_SHEET_URL/);
    process.env.CHILDCARE_SHEET_URL = "https://example.test/sheet.csv";
    const r = await syncFacilities([childcareSheetSource({ fetch: f, now })]);
    expect(r.total).toBe(2);
    const saved = await store().list<{ id: string; sigunguCode: string; sidoCode: string; source: string }>("facilities");
    expect(saved.map((x) => [x.id, x.sigunguCode, x.sidoCode, x.source]).sort()).toEqual([
      ["26110000002", "26110", "26", "childcare-sheet"],
      ["41111000001", "41111", "41", "childcare-sheet"],
    ]);
    const again = await childcareSheetSource({ fetch: f, now }).run();
    expect(again.parts[0].skipped).toMatch(/월 1회/);
    expect(calls).toBe(1);
  });

  it("cpms 키가 오면 그 지역은 SHEET 에서 빼고 API 가 맡는다 · 키가 없으면 건너뜀", async () => {
    expect((await childcareCpmsSource().run()).parts[0].skipped).toMatch(/CHILDCARE_CPMS_KEY/);
    process.env.CHILDCARE_SHEET_URL = "https://example.test/sheet.csv";
    process.env.CHILDCARE_CPMS_KEY = "k";
    process.env.CHILDCARE_CPMS_ARCODES = "41111";
    const sheet = await childcareSheetSource({ fetch: (async () => new Response(CSV)) as unknown as typeof fetch, force: true }).run();
    expect(sheet.facilities.map((x) => x.id)).toEqual(["26110000002"]);
    const xml = `<response><item><stcode>41111000001</stcode><crname>수원 해님</crname><crtypename>국공립</crtypename><crstatusname>정상</crstatusname><craddr>경기도 수원시</craddr><crcapat>40</crcapat><crchcnt>30</crchcnt><la>37.30</la><lo>127.01</lo><ew_cnt_00>3</ew_cnt_00></item></response>`;
    const cp = await childcareCpmsSource({ fetch: (async () => new Response(xml)) as unknown as typeof fetch }).run();
    expect(cp.parts).toEqual([{ key: "41111", count: 1 }]);
    expect(cp.facilities[0]).toMatchObject({ sigunguCode: "41111", source: "childcare-cpms", waitlist: [3, 0, 0, 0, 0, 0] });
  });
});
