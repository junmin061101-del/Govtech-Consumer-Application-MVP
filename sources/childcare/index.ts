// 어린이집 데이터 (§3.3)
//  A. 기본정보 API cpmsapi030 — 어린이집정보공개포털 별도 키(승인심의). 입소대기 ew_cnt_* 포함
//  B. SHEET — 키 불필요, 전국 정원·현원·주소·좌표, 월 1회 (입소대기·반수 없음)
//  C. 서울 ChildCareInfo — 기존 파이프라인(lib/server/sources/seoulChildcare.ts) 그대로
// 전국 확장은 SHEET 로 먼저 깔고, 입소대기 정밀도가 필요한 지역만 A 로 승격한다.
// 주의: cpmsapi030 은 키 오류에도 HTTP 200 + <errcode>INFO-100</errcode> 를 돌려준다 → errcode 를 반드시 검사한다.
import { XMLParser } from "fast-xml-parser";
import { normalizeRows, type RawRow } from "@/lib/normalize";
import type { Facility } from "@/lib/types";

export const CPMS_URL = "https://api.childcare.go.kr/mediate/rest/cpmsapi030/cpmsapi030/request";

export class ChildcareApiError extends Error {
  constructor(public readonly code: string, message = "") {
    super(`어린이집 API 오류 ${code}${message ? `: ${message}` : ""}`);
    this.name = "ChildcareApiError";
  }
}

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true, isArray: (n) => n === "item" });

/** 문서 어디에 있든 errcode 를 찾는다 (정상: 없음 또는 INFO-000) */
function findErr(node: unknown): { code: string; msg: string } | null {
  if (!node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  if (o.errcode !== undefined) {
    const code = String(o.errcode).trim();
    if (code && code !== "INFO-000" && code !== "0") return { code, msg: String(o.errmsg ?? o.errMsg ?? "").trim() };
  }
  for (const v of Object.values(o)) {
    const hit = Array.isArray(v) ? v.map(findErr).find(Boolean) : findErr(v);
    if (hit) return hit;
  }
  return null;
}

/** cpmsapi030 XML → 기존 정규화기(lib/normalize.ts)가 읽는 대문자 필드 행 */
export function parseCpms(xml: string): RawRow[] {
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch {
    throw new ChildcareApiError("PARSE", "XML 이 아니에요");
  }
  const err = findErr(doc);
  if (err) throw new ChildcareApiError(err.code, err.msg);
  const items = ((doc.response as { item?: Record<string, unknown>[] } | undefined)?.item ?? []) as Record<string, unknown>[];
  return items.map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k.toUpperCase(), typeof v === "string" ? v : String(v ?? "")])) as RawRow);
}

/** 시군구(5자리) 단위 조회 URL */
export const cpmsUrl = (key: string, arcode: string, stcode?: string) =>
  `${CPMS_URL}?${new URLSearchParams({ key, arcode, ...(stcode ? { stcode } : {}) })}`;

export async function fetchCpms(key: string, arcode: string, f: typeof fetch = fetch): Promise<Facility[]> {
  if (!/^\d{5}$/.test(arcode)) throw new ChildcareApiError("ARG", "arcode 는 시군구 5자리");
  const res = await f(cpmsUrl(key, arcode), { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new ChildcareApiError(String(res.status), "HTTP 오류");
  // HTTP 200 이어도 errcode 를 검사한다
  return normalizeRows(parseCpms(await res.text()));
}

// --- B. SHEET 월 스냅샷 ---
/**
 * SHEET(CSV) 한 줄 → 대문자 필드 행. 열 이름은 내려받은 파일의 머리글을 아래 표로 맞춘다.
 * TODO(첫 내려받기): 실제 머리글과 대조해 SHEET_COLUMNS 를 확정한다 (페이지가 스크립트로 그려져 형식 미확인, 2026-12-08).
 */
export const SHEET_COLUMNS: Record<string, keyof RawRow> = {
  어린이집코드: "STCODE",
  어린이집명: "CRNAME",
  어린이집유형: "CRTYPENAME",
  운영현황: "CRSTATUSNAME",
  주소: "CRADDR",
  전화번호: "CRTELNO",
  정원: "CRCAPAT",
  현원: "CRCHCNT",
  위도: "LA",
  경도: "LO",
  기준일자: "DATASTDRDT",
  보육교직원수: "CHCRTESCNT",
};

/** 따옴표·쉼표를 다루는 최소 CSV 파서 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

export function parseSheet(csv: string): { rows: RawRow[]; unknownColumns: string[] } {
  const [head, ...body] = parseCsv(csv);
  if (!head) return { rows: [], unknownColumns: [] };
  const map = head.map((h) => SHEET_COLUMNS[h.trim()] ?? null);
  const unknownColumns = head.filter((_, i) => !map[i]).map((h) => h.trim());
  const rows = body.map((cells) => {
    const r: Record<string, string> = {};
    map.forEach((k, i) => k && (r[k] = (cells[i] ?? "").trim()));
    return r as RawRow;
  });
  return { rows, unknownColumns };
}

/** SHEET 스냅샷 → 시설 (입소대기·반수 없음 → waitlist null, ageOpen 은 반 정보가 없어 모두 false 가 되므로 0~5세로 둔다) */
export function sheetToFacilities(csv: string): Facility[] {
  return normalizeRows(parseSheet(csv).rows).map((f) => (f.ageOpen.some(Boolean) ? f : { ...f, ageOpen: f.ageOpen.map((_, a) => a <= 5) }));
}
