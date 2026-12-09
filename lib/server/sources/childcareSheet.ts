// 전국 어린이집 기본정보 SHEET (어린이집정보공개포털 '엑셀파일저장' → CSV, 매월 말일 기준).
// 원본: data/childcare_YYYYMMDD_compressed.zip (+ README). 23열, 시설코드(STCODE) 없음.
// 서울은 열린데이터 ChildCareInfo(매일, STCODE 있음)가 더 새롭고 자세하므로 기본은 서울 밖만 쓴다.
//
// 시설 ID: 원천에 코드가 없어 '시군구 + 이름 + 도로명 주소 핵심부'로 만든다 → 매월 같은 시설은 같은 ID.
//   (이름·주소가 바뀌면 새 ID 가 되고 옛 ID 는 다음 전체 적재 때 지워진다. cpmsapi030 키가 오면 STCODE 로 옮긴다)
import { createHash } from "node:crypto";
import SIGUNGU_KR from "@/data/regions/sigungu-kr.json";
import { normalizeRow, type RawRow } from "@/lib/normalize";
import type { Facility } from "@/lib/types";

export const SHEET_SOURCE = "childcare-sheet";
export const SHEET_HEADER = [
  "시도", "시군구", "어린이집명", "어린이집유형구분", "운영현황", "우편번호", "주소", "어린이집전화번호", "어린이집팩스번호",
  "보육실수", "보육실면적", "놀이터수", "CCTV설치수", "보육교직원수", "정원수", "현원수", "위도", "경도",
  "통학차량운영여부", "홈페이지주소", "인가일자", "휴지시작일자", "휴지종료일자",
] as const;
type Col = (typeof SHEET_HEADER)[number];
export type SheetRow = Record<Col, string>;

export class SheetFormatError extends Error {
  constructor(m: string) {
    super(m);
    this.name = "SheetFormatError";
  }
}

/** RFC 4180 CSV (따옴표·쉼표·CRLF) */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), rows.push(row), (row = []), (cell = "");
    } else cell += c;
  }
  if (cell !== "" || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

export function parseSheet(text: string): SheetRow[] {
  const [head, ...body] = parseCsv(text.replace(/^﻿/, ""));
  if (!head || head.join("|") !== SHEET_HEADER.join("|")) throw new SheetFormatError(`머리글이 다릅니다: ${head?.slice(0, 5).join(",")}…`);
  const bad = body.findIndex((r) => r.length !== SHEET_HEADER.length);
  if (bad >= 0) throw new SheetFormatError(`${bad + 2}행의 열 수가 ${body[bad].length}개입니다`);
  return body.map((r) => Object.fromEntries(SHEET_HEADER.map((h, i) => [h, r[i].trim()])) as SheetRow);
}

// --- 시군구 코드 ---
const TABLE = SIGUNGU_KR as Record<string, string>;
/** 원천 표기 → 코드표 표기 (2026-11-30 실측: 22개 시군구 2,805행이 띄어쓰기·옛 이름 차이) */
const ALIAS: Record<string, string> = {
  "세종특별자치시 세종특별자치시": "세종특별자치시 세종시",
  "경상남도 김해시장유출장소": "경상남도 김해시",
  "경상남도 마산시(구)": "경상남도 창원시",
};
export function sigunguCodeOf(sido: string, sgg: string): string | null {
  const full = `${sido} ${sgg}`;
  return TABLE[ALIAS[full] ?? full] ?? TABLE[`${sido} ${sgg.replace(/\s+/g, "")}`] ?? null;
}

// --- 좌표 ---
const inKorea = (lat: number, lng: number) => lat >= 33 && lat <= 38.7 && lng >= 124.5 && lng <= 132;
/** 위도·경도가 뒤바뀐 행은 바로잡고, 한국 범위 밖이면 null (주소로 다시 찾을 대상) */
export function fixCoord(la: string, lo: string): { lat: number; lng: number; swapped: boolean } | null {
  const a = Number(la);
  const b = Number(lo);
  if (!la || !lo || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (inKorea(a, b)) return { lat: a, lng: b, swapped: false };
  if (inKorea(b, a)) return { lat: b, lng: a, swapped: true };
  return null;
}

// --- 시설 ID ---
const normName = (s: string) => s.replace(/\s+/g, "").replace(/어린이집$/, "");
/** 도로명 주소 핵심부 (괄호·층·호 제거) */
export const addrCore = (s: string) =>
  s
    .replace(/\(.*?\)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .match(/^(\S+ \S+(?: \S+구)? \S+ [\d-]+)/)?.[1] ?? s.replace(/\s+/g, " ").trim();
export function sheetId(sgg: string, name: string, addr: string): string {
  return `cc${sgg}_${createHash("sha1").update(`${normName(name)}|${addrCore(addr)}`).digest("hex").slice(0, 10)}`;
}

export interface SheetFacility extends Facility {
  source: typeof SHEET_SOURCE;
  sidoCode: string;
  sigunguCode: string;
  /** SHEET 에만 있는 시설 정보 (상세 화면용) */
  sheet: { rooms: number; playgrounds: number; cctv: number; bus: boolean | null; licensedAt: string };
}

export interface SheetReport {
  rows: number;
  seoulSkipped: number;
  closed: number; // 휴지 (지도에서 뺀다)
  noRegion: { sido: string; sgg: string; n: number }[];
  noCoord: number; // 좌표 없음·범위 밖 → 주소로 다시 찾을 대상
  swapped: number;
  duplicateIds: number;
  facilities: number;
}

/** SHEET 행 → 시설. 서울은 기본으로 뺀다 (ChildCareInfo 가 더 새롭다) */
export function sheetToFacilities(rows: SheetRow[], opts: { asOf: string; includeSeoul?: boolean }): { facilities: SheetFacility[]; pendingGeocode: SheetRow[]; report: SheetReport } {
  const report: SheetReport = { rows: rows.length, seoulSkipped: 0, closed: 0, noRegion: [], noCoord: 0, swapped: 0, duplicateIds: 0, facilities: 0 };
  const noRegion = new Map<string, number>();
  const byId = new Map<string, SheetFacility>();
  const pendingGeocode: SheetRow[] = [];
  for (const r of rows) {
    if (r.시도 === "서울특별시" && !opts.includeSeoul) {
      report.seoulSkipped++;
      continue;
    }
    if (r.운영현황 !== "정상" && r.운영현황 !== "재개") {
      report.closed++;
      continue;
    }
    const sgg = sigunguCodeOf(r.시도, r.시군구);
    if (!sgg) {
      const k = `${r.시도}|${r.시군구}`;
      noRegion.set(k, (noRegion.get(k) ?? 0) + 1);
      continue;
    }
    const c = fixCoord(r.위도, r.경도);
    if (!c) {
      report.noCoord++;
      pendingGeocode.push(r);
      continue;
    }
    if (c.swapped) report.swapped++;
    const id = sheetId(sgg, r.어린이집명, r.주소);
    const raw: RawRow = {
      STCODE: id,
      CRNAME: r.어린이집명,
      CRTYPENAME: r.어린이집유형구분,
      CRSTATUSNAME: r.운영현황,
      CRADDR: r.주소,
      CRTELNO: r.어린이집전화번호,
      CRHOME: r.홈페이지주소,
      CRCAPAT: r.정원수,
      CRCHCNT: r.현원수,
      CHCRTESCNT: r.보육교직원수,
      LA: c.lat,
      LO: c.lng,
      DATASTDRDT: opts.asOf,
    };
    const f = normalizeRow(raw);
    if (!f) continue;
    if (byId.has(id)) report.duplicateIds++;
    byId.set(id, {
      ...f,
      // 반 정보가 없어 연령별 반을 모른다 → 어린이집 대상 연령(만 0~5세)으로 둔다
      ageOpen: f.ageOpen.some(Boolean) ? f.ageOpen : f.ageOpen.map((_, a) => a <= 5),
      source: SHEET_SOURCE,
      sidoCode: sgg.slice(0, 2),
      sigunguCode: sgg,
      sheet: {
        rooms: Number(r.보육실수) || 0,
        playgrounds: Number(r.놀이터수) || 0,
        cctv: Number(r.CCTV설치수) || 0,
        bus: r.통학차량운영여부 === "운영" ? true : r.통학차량운영여부 === "미운영" ? false : null,
        licensedAt: r.인가일자,
      },
    });
  }
  report.noRegion = [...noRegion].map(([k, n]) => {
    const [sido, sgg] = k.split("|");
    return { sido, sgg, n };
  });
  report.facilities = byId.size;
  return { facilities: [...byId.values()], pendingGeocode, report };
}

/** 저장 전 해시 (수집일 등 매번 바뀌는 값 제외) → 바뀐 시설만 쓴다 */
export const facilityHash = (f: Facility) => {
  const { collectedAt: _c, hash: _h, ...rest } = f as Facility & { collectedAt?: string; hash?: string };
  void _c;
  void _h;
  return createHash("sha1").update(stable(rest)).digest("hex").slice(0, 16);
};

/** 키 순서와 무관한 JSON (중첩 포함) */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}
