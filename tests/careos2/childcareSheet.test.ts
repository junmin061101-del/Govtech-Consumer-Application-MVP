// 전국 어린이집 SHEET 변환 (가상 행으로 검사, 실제 시설 정보 아님)
import { describe, expect, it } from "vitest";
import { addrCore, facilityHash, fixCoord, parseCsv, parseSheet, SHEET_HEADER, sheetId, sheetToFacilities, sigunguCodeOf, SheetFormatError } from "@/lib/server/sources/childcareSheet";

const row = (o: Record<string, string>) => {
  const base: Record<string, string> = Object.fromEntries(SHEET_HEADER.map((h) => [h, ""]));
  Object.assign(base, { 시도: "경기도", 시군구: "수원시 장안구", 어린이집명: "가상해님어린이집", 어린이집유형구분: "국공립", 운영현황: "정상", 주소: "경기도 수원시 장안구 가상로 1 (정자동)", 정원수: "40", 현원수: "35", 보육교직원수: "9", 위도: "37.30", 경도: "127.01", 통학차량운영여부: "운영", 인가일자: "2020-03-01", 보육실수: "4", 놀이터수: "1", CCTV설치수: "6" }, o);
  return SHEET_HEADER.map((h) => (/[",\r\n]/.test(base[h]) ? `"${base[h].replace(/"/g, '""')}"` : base[h])).join(",");
};
const csv = (...rows: string[]) => [SHEET_HEADER.join(","), ...rows].join("\r\n") + "\r\n";

describe("전국 어린이집 SHEET 변환", () => {
  it("CSV: 따옴표·쉼표·CRLF, 머리글·열 수 검사", () => {
    expect(parseCsv('a,"b,c","d ""q"""\r\n1,2,3\r\n')).toEqual([["a", "b,c", 'd "q"'], ["1", "2", "3"]]);
    expect(() => parseSheet("이름,주소\r\n가,나\r\n")).toThrow(SheetFormatError);
    expect(() => parseSheet(`${SHEET_HEADER.join(",")}\r\n1,2,3\r\n`)).toThrow(/열 수/);
  });

  it("시군구 코드: 구가 있는 시의 띄어쓰기·세종·출장소·옛 마산시 (실측 22곳)", () => {
    expect(sigunguCodeOf("충청남도", "천안시 서북구")).toBe("44133");
    expect(sigunguCodeOf("경기도", "화성시 동탄구")).toBe("41597");
    expect(sigunguCodeOf("세종특별자치시", "세종특별자치시")).toBe("36110");
    expect(sigunguCodeOf("경상남도", "김해시장유출장소")).toBe("48250");
    expect(sigunguCodeOf("경상남도", "마산시(구)")).toBe("48120");
    expect(sigunguCodeOf("가상도", "없는시")).toBeNull();
  });

  it("좌표: 뒤바뀐 값은 바로잡고, 한국 밖은 주소로 다시 찾을 대상", () => {
    expect(fixCoord("37.5", "127.0")).toEqual({ lat: 37.5, lng: 127, swapped: false });
    expect(fixCoord("126.78", "37.49")).toEqual({ lat: 37.49, lng: 126.78, swapped: true });
    expect(fixCoord("38.94", "123.36")).toBeNull();
    expect(fixCoord("", "")).toBeNull();
  });

  it("ID: 같은 시설은 매달 같은 ID (괄호 속 동 이름·층 표기가 바뀌어도), 이름이 다르면 다른 ID", () => {
    expect(addrCore("경기도 수원시 장안구 가상로 1 2층 (정자동)")).toBe("경기도 수원시 장안구 가상로 1");
    const a = sheetId("41111", "가상해님어린이집", "경기도 수원시 장안구 가상로 1 (정자동)");
    expect(sheetId("41111", "가상해님 어린이집", "경기도 수원시 장안구 가상로 1 2층(정자동, 가상아파트)")).toBe(a);
    expect(sheetId("41111", "가상달님어린이집", "경기도 수원시 장안구 가상로 1")).not.toBe(a);
    expect(a).toMatch(/^cc41111_[0-9a-f]{10}$/);
  });

  it("행 → 시설: 서울·휴지 제외, 시군구·시설 정보, 연령은 0~5세, 좌표 이상은 따로", () => {
    const rows = parseSheet(
      csv(
        row({}),
        row({ 시도: "서울특별시", 시군구: "종로구", 어린이집명: "가상서울어린이집", 주소: "서울특별시 종로구 가상로 2" }),
        row({ 어린이집명: "가상휴지어린이집", 운영현황: "휴지" }),
        row({ 어린이집명: "가상좌표없음어린이집", 위도: "", 경도: "" }),
      ),
    );
    const { facilities, pendingGeocode, report } = sheetToFacilities(rows, { asOf: "2026-11-30" });
    expect(report).toMatchObject({ rows: 4, seoulSkipped: 1, closed: 1, noCoord: 1, facilities: 1 });
    expect(pendingGeocode[0].어린이집명).toBe("가상좌표없음어린이집");
    expect(facilities[0]).toMatchObject({
      kind: "daycare",
      source: "childcare-sheet",
      sigunguCode: "41111",
      sidoCode: "41",
      capacity: 40,
      enrolled: 35,
      vacancy: 5,
      staff: 9,
      waitlist: null,
      asOf: "2026-11-30",
      sheet: { rooms: 4, playgrounds: 1, cctv: 6, bus: true, licensedAt: "2020-03-01" },
    });
    expect(facilities[0].ageOpen.slice(0, 6).every(Boolean)).toBe(true);
    expect(sheetToFacilities(rows, { asOf: "2026-11-30", includeSeoul: true }).report.facilities).toBe(2);
  });

  it("해시: 수집일만 바뀌면 같고, 현원(중첩 값 포함)이 바뀌면 다르다", () => {
    const [f] = sheetToFacilities(parseSheet(csv(row({}))), { asOf: "2026-11-30" }).facilities;
    expect(facilityHash({ ...f, collectedAt: "a" } as never)).toBe(facilityHash({ ...f, collectedAt: "b" } as never));
    expect(facilityHash({ ...f, enrolled: 36 })).not.toBe(facilityHash(f));
    expect(facilityHash({ ...f, sheet: { ...f.sheet, bus: false } } as never)).not.toBe(facilityHash(f));
  });
});

describe("전국 SHEET 매일 수집 (가상 데이터)", () => {
  const PLACE = { 위도: "37.56647", 경도: "126.977963" }; // 원천의 자리표시 좌표(서울시청)
  const rows = (n: number, extra: string[] = []) =>
    csv(
      ...Array.from({ length: n }, (_, i) =>
        row({ 어린이집명: `가상${i}어린이집`, 주소: `경기도 수원시 장안구 가상로 ${i + 1}`, 위도: String(37.30 + i * 0.001), 경도: "127.01" }),
      ),
      ...extra,
    );
  const load = (text: string, fp: string) => () => ({ text, asOf: "2026-11-30", fingerprint: fp });

  it("자리표시·시도 불일치 좌표는 주소로 다시 찾고, 같은 원본이면 건너뛰고, 바뀐 것만 쓴다", async () => {
    const { fresh } = await import("../helpers");
    fresh();
    const { syncFacilities, FACILITIES } = await import("@/lib/server/facilities");
    const { childcareSheetSource } = await import("@/lib/server/sources/childcareSheet");
    const { store } = await import("@/lib/server/store");
    const placeholders = ["부산광역시|해운대구", "대구광역시|중구", "인천광역시|부평구", "대전광역시|서구", "울산광역시|남구"].map((k, i) => {
      const [sido, sgg] = k.split("|");
      return row({ 시도: sido, 시군구: sgg, 어린이집명: `가상자리표시${i}`, 주소: `${sido} ${sgg} 가상로 ${i}`, ...PLACE });
    });
    const geocoded: string[] = [];
    const geocoder = async (a: string) => {
      geocoded.push(a);
      return a.startsWith("부산") ? { lat: 35.163, lng: 129.163 } : null; // 부산만 찾음
    };
    const text = rows(20, placeholders);
    const r1 = await syncFacilities([childcareSheetSource({ load: load(text, "fp1"), geocoder })]);
    expect(geocoded).toHaveLength(5);
    expect(r1.sources[0]).toMatchObject({ count: 21, written: 21 }); // 수원 20 + 부산 1 (나머지 4곳은 좌표 못 찾아 제외)
    expect(r1.sources[0].parts).toEqual(expect.arrayContaining([{ key: "dropped", count: 4, skipped: "좌표를 찾지 못함" }]));
    const saved = await store().list<{ id: string; sigunguCode: string; emdCode: string }>(FACILITIES);
    expect(saved.find((f) => f.sigunguCode.startsWith("26"))?.emdCode).toMatch(/^26350/);
    expect(saved.filter((f) => f.sigunguCode.startsWith("4111")).every((f) => /^4111\d{6}$/.test(f.emdCode))).toBe(true);

    // 같은 원본 → 건너뜀 (읽기는 목록표뿐, 쓰기 0)
    const r2 = await syncFacilities([childcareSheetSource({ load: load(text, "fp1"), geocoder })]);
    expect(r2.sources[0]).toMatchObject({ count: 0, written: 0, removed: 0 });
    expect(r2.sources[0].parts[0].skipped).toMatch(/같은 원본/);

    // 다음 달: 1곳 현원 변경, 1곳 폐원 → 쓰기 1, 지우기 1
    const next = csv(
      ...Array.from({ length: 20 }, (_, i) =>
        row({ 어린이집명: `가상${i}어린이집`, 주소: `경기도 수원시 장안구 가상로 ${i + 1}`, 위도: String(37.30 + i * 0.001), 경도: "127.01", ...(i === 0 ? { 현원수: "39" } : {}), ...(i === 2 ? { 운영현황: "휴지" } : {}) }),
      ),
      ...placeholders,
    );
    const r3 = await syncFacilities([childcareSheetSource({ load: load(next, "fp2"), geocoder })]);
    expect(r3.sources[0]).toMatchObject({ count: 20, written: 1, removed: 1 });
    expect(r3.changes).toEqual([expect.objectContaining({ prevVacancy: 5, vacancy: 1 })]);
  });

  it("지난번보다 10% 넘게 줄면 멈춘다 (쓰지도 지우지도 않음)", async () => {
    const { fresh } = await import("../helpers");
    fresh();
    const { syncFacilities } = await import("@/lib/server/facilities");
    const { childcareSheetSource } = await import("@/lib/server/sources/childcareSheet");
    await syncFacilities([childcareSheetSource({ load: load(rows(20), "a"), geocoder: null })]);
    const r = await syncFacilities([childcareSheetSource({ load: load(rows(10), "b"), geocoder: null })]);
    expect(r.sources[0]).toMatchObject({ count: 0, written: 0, removed: 0 });
    expect(r.sources[0].parts[0].error).toMatch(/줄었어요/);
  });

  it("ZIP 원본을 그대로 연다 (저장소의 2026-11-30 원본)", async () => {
    const fs = await import("node:fs");
    const { readZipEntry, zipEntries } = await import("@/lib/server/zip");
    const buf = fs.readFileSync("data/childcare_20261130_compressed.zip");
    expect(zipEntries(buf).map((e) => e.name).sort()).toEqual(["childcare_national_20261130.csv", "childcare_non_seoul_20261130.csv"]);
    const rowsAll = parseSheet(readZipEntry(buf, "childcare_national_20261130.csv").toString("utf8"));
    expect(rowsAll).toHaveLength(25538);
  });
});
