// 어린이집 데이터 (§3.3)
//  A. 기본정보 API cpmsapi030 — 어린이집정보공개포털 별도 키(승인심의). 입소대기 ew_cnt_* 포함
//  B. 서울 ChildCareInfo — 기존 파이프라인(lib/server/sources/seoulChildcare.ts)
// 범위는 서울만(2026-12-08 결정). A 는 B 로 받은 서울 어린이집에 입소대기·최신 반/현원 등을 덧붙이는 보강용이다.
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

/** 시군구 하나의 가공 전 행 (대문자 필드) */
export async function fetchCpmsRows(key: string, arcode: string, f: typeof fetch = fetch): Promise<RawRow[]> {
  if (!/^\d{5}$/.test(arcode)) throw new ChildcareApiError("ARG", "arcode 는 시군구 5자리");
  const res = await f(cpmsUrl(key, arcode), { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new ChildcareApiError(String(res.status), "HTTP 오류");
  return parseCpms(await res.text()); // HTTP 200 이어도 errcode 를 검사한다
}

export async function fetchCpms(key: string, arcode: string, f: typeof fetch = fetch): Promise<Facility[]> {
  if (!/^\d{5}$/.test(arcode)) throw new ChildcareApiError("ARG", "arcode 는 시군구 5자리");
  const res = await f(cpmsUrl(key, arcode), { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new ChildcareApiError(String(res.status), "HTTP 오류");
  // HTTP 200 이어도 errcode 를 검사한다
  return normalizeRows(parseCpms(await res.text()));
}
