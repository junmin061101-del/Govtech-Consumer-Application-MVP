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
import fs from "node:fs";
import path from "node:path";
import { coordToDong } from "../regions";
import { readZipEntry } from "../zip";
import { readManifest } from "../facilities";
import type { FacilitySource, SourceRun } from "./index";
import { geocodeAll, kakaoGeocoder, type Geocoder } from "./seoulKindergarten";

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
  sheet: NonNullable<Facility["sheet"]>;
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

export { facilityHash } from "../facilityHash";

// --- 매일 수집에 붙이는 소스 ---

/** 변환 규칙이 바뀌면 올린다 (같은 원본이어도 다시 변환·비교하게) */
export const SHEET_CODE_VERSION = 1;
/** 지난번보다 이만큼 넘게 줄면 원본이 잘못된 것으로 보고 멈춘다 */
export const MAX_DROP = 0.1;
/** 같은 좌표가 이만큼 넘게 여러 시군구에 쓰였으면 자리표시 좌표로 본다 (2026-11-30: 서울시청 좌표 183건) */
const PLACEHOLDER_MIN = 5;

/** data/ 안의 가장 최근 원본 (childcare_YYYYMMDD_compressed.zip) */
export function latestSheetZip(dir = path.join(process.cwd(), "data")): { file: string; asOf: string } | null {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^childcare_\d{8}_compressed\.zip$/.test(f)).sort() : [];
  const f = files.at(-1);
  if (!f) return null;
  const d = f.match(/(\d{4})(\d{2})(\d{2})/)!;
  return { file: path.join(dir, f), asOf: `${d[1]}-${d[2]}-${d[3]}` };
}

/** 좌표를 믿을 수 없는 시설: 좌표의 시도가 원천 시도와 다르거나, 여러 시군구에 같은 좌표가 쓰인 경우 */
export function suspectCoords(list: SheetFacility[]): Set<string> {
  const byCoord = new Map<string, Set<string>>();
  for (const f of list) {
    const k = `${f.lat},${f.lng}`;
    (byCoord.get(k) ?? byCoord.set(k, new Set()).get(k)!).add(f.sigunguCode);
  }
  const out = new Set<string>();
  for (const f of list) {
    const shared = byCoord.get(`${f.lat},${f.lng}`)!;
    const r = coordToDong(f.lat, f.lng);
    if ((shared.size >= 2 && countCoord(list, f) >= PLACEHOLDER_MIN) || (r && r.sidoCode !== f.sidoCode)) out.add(f.id);
  }
  return out;
}
const coordCounts = new WeakMap<SheetFacility[], Map<string, number>>();
function countCoord(list: SheetFacility[], f: SheetFacility): number {
  let m = coordCounts.get(list);
  if (!m) {
    m = new Map();
    for (const x of list) m.set(`${x.lat},${x.lng}`, (m.get(`${x.lat},${x.lng}`) ?? 0) + 1);
    coordCounts.set(list, m);
  }
  return m.get(`${f.lat},${f.lng}`) ?? 0;
}

export function childcareSheetSource(deps: { load?: () => { text: string; asOf: string; fingerprint: string } | null; geocoder?: Geocoder | null } = {}): FacilitySource {
  return {
    id: SHEET_SOURCE,
    kind: "daycare",
    label: "전국 어린이집 (서울 밖, 월간 기본정보)",
    async run(): Promise<SourceRun> {
      // 정보공개포털 API 키가 있으면 전국을 매일 API(childcare-cpms)로 받으므로 CSV 는 건너뛴다 (자료 정리는 API 소스가 한다)
      if (!deps.load && process.env.CHILDCARE_CPMS_KEY?.trim()) return { facilities: [], parts: [{ key: "sheet", count: 0, skipped: "정보공개포털 API 사용 중" }], partial: true };
      let input: { text: string; asOf: string; fingerprint: string } | null;
      try {
        input = deps.load ? deps.load() : loadLatest();
      } catch (e) {
        return { facilities: [], parts: [{ key: "sheet", count: 0, error: e instanceof Error ? e.message : "unknown" }], partial: true };
      }
      if (!input) return { facilities: [], parts: [{ key: "sheet", count: 0, skipped: "원본 zip 없음" }], partial: true };

      const prev = await readManifest(SHEET_SOURCE);
      if (prev?.meta.fingerprint === input.fingerprint) {
        return { facilities: [], parts: [{ key: "sheet", count: prev.meta.count, skipped: `같은 원본 (${input.asOf})` }], partial: true };
      }
      try {
        const rows = parseSheet(input.text);
        const first = sheetToFacilities(rows, { asOf: input.asOf });
        // 좌표 바로잡기: 좌표 없음·한국 밖 + 시도 불일치·자리표시 좌표 → 주소로 다시 찾는다
        const bad = suspectCoords(first.facilities);
        const geocode = deps.geocoder !== undefined ? deps.geocoder : process.env.KAKAO_REST_API_KEY?.trim() ? kakaoGeocoder(process.env.KAKAO_REST_API_KEY.trim()) : null;
        const addrs = [...first.pendingGeocode.map((r) => r.주소), ...first.facilities.filter((f) => bad.has(f.id)).map((f) => f.address)];
        const found = geocode && addrs.length ? await geocodeAll(addrs, geocode) : new Map<string, { lat: number; lng: number } | null>();
        const fixedRows = first.pendingGeocode.flatMap((r) => {
          const p = found.get(r.주소);
          return p ? [{ ...r, 위도: String(p.lat), 경도: String(p.lng) }] : [];
        });
        const retried = sheetToFacilities(fixedRows, { asOf: input.asOf }).facilities;
        let dropped = first.pendingGeocode.length - retried.length;
        const facilities = [...first.facilities, ...retried].flatMap((f) => {
          if (!bad.has(f.id)) return [f];
          const p = found.get(f.address);
          const r = p ? coordToDong(p.lat, p.lng) : null;
          if (p && r && r.sidoCode === f.sidoCode) return [{ ...f, lat: p.lat, lng: p.lng }];
          dropped++;
          return [];
        });

        // 안전장치: 지난번보다 크게 줄면 원본 이상으로 보고 멈춘다 (지우지도 쓰지도 않는다)
        if (prev && facilities.length < prev.meta.count * (1 - MAX_DROP)) {
          throw new Error(`시설 수가 ${prev.meta.count} → ${facilities.length} 로 ${MAX_DROP * 100}% 넘게 줄었어요 (원본 확인 필요)`);
        }
        const bySido = new Map<string, number>();
        for (const f of facilities) bySido.set(f.sidoCode, (bySido.get(f.sidoCode) ?? 0) + 1);
        return {
          facilities,
          parts: [
            ...[...bySido].map(([key, count]) => ({ key, count })),
            { key: "fixed", count: bad.size + first.pendingGeocode.length - dropped },
            ...(dropped ? [{ key: "dropped", count: dropped, skipped: "좌표를 찾지 못함" }] : []),
          ],
          partial: false,
          // 전국 파일 하나를 빠짐없이 받았으므로 → 이번에 없는 시설(폐원)은 지운다 (이 원천 것만)
          complete: true,
          fingerprint: input.fingerprint,
        };
      } catch (e) {
        return { facilities: [], parts: [{ key: "sheet", count: 0, error: e instanceof Error ? e.message : "unknown" }], partial: true };
      }
    },
  };
}

function loadLatest(): { text: string; asOf: string; fingerprint: string } | null {
  const z = latestSheetZip();
  if (!z) return null;
  const buf = fs.readFileSync(z.file);
  const d = z.asOf.replace(/-/g, "");
  const text = readZipEntry(buf, `childcare_national_${d}.csv`).toString("utf8");
  const sha = createHash("sha1").update(buf).digest("hex").slice(0, 12);
  return { text, asOf: z.asOf, fingerprint: `${z.asOf}:${sha}:v${SHEET_CODE_VERSION}` };
}

export const childcareSheet = childcareSheetSource();
