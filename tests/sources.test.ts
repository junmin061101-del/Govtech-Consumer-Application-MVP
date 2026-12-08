import { describe, expect, it } from "vitest";
import { dropDuplicates } from "@/lib/extras";
import { normalizeRow } from "@/lib/normalize";

describe("카카오 장소 검색 보조 결과", () => {
  it("공공데이터와 겹치는 카카오 검색 결과는 뺀다", () => {
    const official = normalizeRow({ STCODE: "11440000001", CRNAME: "가상 어린이집", CRSTATUSNAME: "정상", CRCAPAT: "20", CRCHCNT: "15", LA: "37.5765", LO: "126.8943" })!;
    const dup = { ...official, id: "kakao:1", source: "kakao-places", lat: official.lat + 0.0002 };
    const other = { ...dup, id: "kakao:2", lat: official.lat + 0.01 };
    expect(dropDuplicates([dup, other], [official]).map((f) => f.id)).toEqual(["kakao:2"]);
  });
});

describe("어린이집 명세 v1.7 필드", () => {
  const base = { STCODE: "1", CRNAME: "가", CRSTATUSNAME: "정상", CRCAPAT: "20", CRCHCNT: "15", LA: "37.5", LO: "126.9" };
  it("보육교직원수(CHCRTESCNT)와 입소대기 아동수(EW_CNT_*)를 읽는다", () => {
    const f = normalizeRow({ ...base, CHCRTESCNT: "7", EW_CNT_00: "3", EW_CNT_02: "12" })!;
    expect(f.staff).toBe(7);
    expect(f.waitlist).toEqual([3, 0, 12, 0, 0, 0]);
    expect(normalizeRow(base)!.staff).toBeNull();
    expect(normalizeRow(base)!.waitlist).toBeNull();
  });
  it("영유아혼합반(M3)은 만 2~3세를 연다", () => {
    expect(normalizeRow({ ...base, CLASS_CNT_M3: 1 })!.ageOpen.slice(0, 6)).toEqual([false, false, true, true, false, false]);
  });
});
