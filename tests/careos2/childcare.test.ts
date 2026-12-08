import { describe, expect, it } from "vitest";
import { ChildcareApiError, fetchCpms, parseCpms, parseCsv, sheetToFacilities } from "@/sources/childcare";

const OK = `<?xml version="1.0" encoding="UTF-8"?><response><item>
<sidoname>서울특별시</sidoname><sigunname>동작구</sigunname><stcode>11590000123</stcode><crname>구립상도어린이집</crname><crtypename>국공립</crtypename>
<crstatusname>정상</crstatusname><craddr>서울특별시 동작구 양녕로36길 15</craddr><crtelno>02-825-0505</crtelno><crcapat>46</crcapat><crchcnt>45</crchcnt>
<la>37.5021</la><lo>126.9412</lo><class_cnt_02>1</class_cnt_02><class_cnt_03>1</class_cnt_03><crspec>야간연장형</crspec>
<ew_cnt_00>3</ew_cnt_00><ew_cnt_01>5</ew_cnt_01><ew_cnt_02>2</ew_cnt_02><ew_cnt_03>0</ew_cnt_03><ew_cnt_04>0</ew_cnt_04><ew_cnt_05>0</ew_cnt_05><datastdrdt>20261201</datastdrdt>
</item></response>`;
const BAD_KEY = `<?xml version="1.0" encoding="UTF-8"?><response><item><errcode>INFO-100</errcode><errmsg>인증키가 유효하지 않습니다</errmsg></item></response>`;

describe("sources/childcare", () => {
  it("cpmsapi030 정상 응답 → 정원·현원·입소대기·야간연장", async () => {
    expect(parseCpms(OK)[0]).toMatchObject({ STCODE: "11590000123", CRCAPAT: "46", EW_CNT_01: "5" });
    const f = (async () => new Response(OK)) as unknown as typeof fetch;
    const [fac] = await fetchCpms("k", "11590", f);
    expect(fac).toMatchObject({ name: "구립상도어린이집", capacity: 46, enrolled: 45, vacancy: 1, waitlist: [3, 5, 2, 0, 0, 0], extended: { night: true } });
  });

  it("INFO-100 은 HTTP 200 이어도 실패로 처리", async () => {
    expect(() => parseCpms(BAD_KEY)).toThrow(ChildcareApiError);
    const f = (async () => new Response(BAD_KEY, { status: 200 })) as unknown as typeof fetch;
    await expect(fetchCpms("bad", "11590", f)).rejects.toThrow(/INFO-100/);
    await expect(fetchCpms("k", "1159", f)).rejects.toThrow(ChildcareApiError);
  });

  it("SHEET CSV (따옴표·BOM) → 시설, 반 정보가 없으면 0~5세", () => {
    expect(parseCsv('a,"b,c","d ""q"""\n1,2,3')).toEqual([["a", "b,c", 'd "q"'], ["1", "2", "3"]]);
    const csv = '﻿어린이집코드,어린이집명,어린이집유형,운영현황,주소,정원,현원,위도,경도,기준일자\n41000001,"해솔 어린이집",가정,정상,"경기도 수원시 팔달구 1",20,18,37.28,127.01,2026-11-30\n';
    const [f] = sheetToFacilities(csv);
    expect(f).toMatchObject({ name: "해솔 어린이집", capacity: 20, enrolled: 18, vacancy: 2, waitlist: null });
    expect(f.ageOpen.slice(0, 6).every(Boolean)).toBe(true);
  });
});
