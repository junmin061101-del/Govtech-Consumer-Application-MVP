// 전국(서울 밖) 어린이집 — 어린이집정보공개포털 기본정보 API cpmsapi030 (CHILDCARE_CPMS_KEY, 2026-12-14 운영계정 승인, 일 1,000건).
// 시군구마다 한 번씩(서울 밖 약 245회/일) 불러 매일 최신 정원·현원·연령별 입소대기·반·특성을 받는다. 시설 ID 는 공식 시설코드(STCODE).
// 키가 없으면 이 소스는 건너뛰고 월 1회 CSV(childcare-sheet)를 그대로 쓴다.
// 처음 넘어갈 때: CSV 의 시설 ID(시군구+이름+주소 해시)를 시설코드로 잇는 표(aliases)를 돌려준다 → 수집기가 리뷰·빈자리 알림·신청 작업을
// 새 ID 로 옮기고, 전체를 받은 날에만 CSV 자료를 정리한다(supersedes).
import SIGUNGU_KR from "@/data/regions/sigungu-kr.json";
import { normalizeRows, type RawRow } from "@/lib/normalize";
import { fetchCpmsRows } from "@/sources/childcare";
import type { FacilitySource, SourceRun } from "./index";
import { SHEET_SOURCE, sheetId } from "./childcareSheet";

export const CPMS_SOURCE = "childcare-cpms";
type Fetcher = typeof fetch;

/**
 * API 가 지금 시군구 코드와 다르게 받는 지역 (2026-12-14 실제 호출로 확인).
 * - 구 코드로는 결과가 없고 시 코드로 부르면 구 전체가 오는 시: 용인·천안·포항
 * - 예전 코드로만 오는 곳: 제주시·서귀포시(49xxx), 여주시(옛 여주군 41730)
 * 결과가 없는 곳(대구 군위·당진·계룡·증평 — 옛 코드 47720·논산·괴산 등도 확인했으나 없음)은 그대로 불러 오류로 남긴다 → 그 지역은 CSV 자료를 지우지 않고 유지한다.
 */
const CALL_OVERRIDES: { call: string; covers: string[] }[] = [
  { call: "41460", covers: ["41461", "41463", "41465"] },
  { call: "44130", covers: ["44131", "44133"] },
  { call: "47110", covers: ["47111", "47113"] },
  { call: "49110", covers: ["50110"] },
  { call: "49130", covers: ["50130"] },
  { call: "41730", covers: ["41670"] },
];

/**
 * 서울 밖 호출 목록: 부를 코드(call)와 그 결과가 맡는 지금 시군구 코드(covers).
 * 구가 있는 시(예: 성남시 41130)는 시 코드로 부르면 구 호출과 겹치므로 구 코드만 부른다 (위 예외 제외).
 */
export const NON_SEOUL_CALLS: { call: string; covers: string[] }[] = (() => {
  const entries = Object.entries(SIGUNGU_KR as Record<string, string>).filter(([, c]) => /^\d{5}$/.test(c) && !c.startsWith("11"));
  const names = entries.map(([n]) => n);
  const parent = (n: string) => names.some((m) => m !== n && m.startsWith(n) && /구$/.test(m));
  const covered = new Set(CALL_OVERRIDES.flatMap((o) => o.covers));
  const plain = [...new Set(entries.filter(([n]) => !parent(n)).map(([, c]) => c))].filter((c) => !covered.has(c));
  return [...plain.map((c) => ({ call: c, covers: [c] })), ...CALL_OVERRIDES].sort((a, b) => a.call.localeCompare(b.call));
})();
/** 맡는 지금 시군구 코드 전체 */
export const NON_SEOUL_SIGUNGU = NON_SEOUL_CALLS.flatMap((x) => x.covers).sort();

/** "경기도"+"용인시수지구" → 지금 시군구 코드 (띄어쓰기 무시) */
const CODE_BY_NAME = new Map(Object.entries(SIGUNGU_KR as Record<string, string>).map(([n, c]) => [n.replace(/\s+/g, ""), c]));
const codeOfRow = (r: RawRow, fallback: string) => {
  const x = r as RawRow & { SIDONAME?: string; SIGUNNAME?: string };
  return CODE_BY_NAME.get(`${x.SIDONAME ?? ""}${x.SIGUNNAME ?? ""}`.replace(/\s+/g, "")) ?? fallback;
};

export function childcareCpmsSource(deps: { key?: () => string | undefined; fetcher?: Fetcher; codes?: string[]; concurrency?: number } = {}): FacilitySource {
  return {
    id: CPMS_SOURCE,
    kind: "daycare",
    label: "전국 어린이집 (정보공개포털 API)",
    async run(): Promise<SourceRun> {
      const key = (deps.key ?? (() => process.env.CHILDCARE_CPMS_KEY))()?.trim();
      if (!key) return { facilities: [], parts: [{ key: CPMS_SOURCE, count: 0, skipped: "CHILDCARE_CPMS_KEY 없음 → CSV 사용" }], partial: true };
      const calls = deps.codes ? deps.codes.map((c) => ({ call: c, covers: [c] })) : NON_SEOUL_CALLS;
      const rows: { row: RawRow; sgg: string }[] = [];
      const parts: SourceRun["parts"] = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: deps.concurrency ?? 4 }, async () => {
          while (next < calls.length) {
            const c = calls[next++];
            try {
              const got = await fetchCpmsRows(key, c.call, deps.fetcher ?? fetch);
              for (const r of got) rows.push({ row: r, sgg: codeOfRow(r, c.covers[0]) });
              // 수집기는 시설의 지금 시군구 코드로 정리 범위를 정하므로, 맡는 코드마다 성공으로 적는다
              for (const k of c.covers) parts.push({ key: k, count: got.filter((r) => codeOfRow(r, c.covers[0]) === k).length });
            } catch (e) {
              // 오류 문구에 인증키가 섞이지 않게
              const error = (e instanceof Error ? e.message : "unknown").replace(/key=[^&\s]+/g, "key=***").slice(0, 120);
              for (const k of c.covers) parts.push({ key: k, count: 0, error });
            }
          }
        }),
      );
      const facilities = normalizeRows(rows.map((x) => x.row)).map((f) => ({ ...f, source: CPMS_SOURCE }));
      // CSV ID → 시설코드 (같은 지금 시군구·이름·주소). 시설코드 앞자리는 예전 행정코드일 수 있어 쓰지 않는다
      const aliases: Record<string, string> = {};
      for (const { row: r, sgg } of rows) if (r.STCODE && r.CRNAME && r.CRADDR) aliases[sheetId(sgg, r.CRNAME, r.CRADDR)] = String(r.STCODE);
      const failed = parts.filter((p) => p.error).length;
      return {
        facilities,
        parts: parts.sort((a, b) => a.key.localeCompare(b.key)),
        // 모든 시군구를 받았을 때만 complete → 사라진 시설 정리·CSV 자료 정리
        partial: false,
        complete: failed === 0,
        aliases,
        supersedes: SHEET_SOURCE,
      };
    },
  };
}

export const childcareCpms = childcareCpmsSource();
