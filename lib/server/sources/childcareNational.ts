// 전국 어린이집 (§3.3) — 서울은 seoulChildcare(ChildCareInfo)가 더 자세하므로 여기서는 서울 밖만 받는다.
//  B. SHEET 월 스냅샷: CHILDCARE_SHEET_URL (어린이집정보공개포털에서 내려받은 CSV 를 올려 둔 주소). 키 불필요.
//     28일 안에 받은 적이 있으면 건너뛴다 (월 1회). 입소대기·반수 없음.
//  A. cpmsapi030: CHILDCARE_CPMS_KEY (승인 심사 중 — 비어 있으면 건너뜀). 키가 들어오면
//     CHILDCARE_CPMS_ARCODES(쉼표 목록, 비우면 서울 밖 전 시군구)를 이 소스가 맡고, SHEET 는 그 지역을 뺀다.
import { fetchCpms, sheetToFacilities } from "@/sources/childcare";
import SIGUNGU_KR from "@/data/regions/sigungu-kr.json";
import type { Facility } from "@/lib/types";
import { store } from "../store";
import type { FacilitySource, SourceRun } from "./index";

const RUNS = "sync_runs";
const MONTH_MS = 28 * 86_400_000;
const isSeoul = (code: string) => code.startsWith("11");

/** 서울 밖 시군구 코드 (구가 있는 시의 상위 코드는 빼고 실제 구 코드만) */
export function nonSeoulArcodes(table: Record<string, string> = SIGUNGU_KR as Record<string, string>): string[] {
  const codes = [...new Set(Object.values(table))].filter((c) => !isSeoul(c)).sort();
  return codes.filter((c) => !(c.endsWith("0") && codes.some((o) => o !== c && o.slice(0, 4) === c.slice(0, 4))));
}

export const cpmsKey = () => process.env.CHILDCARE_CPMS_KEY?.trim() || "";
export function cpmsArcodes(): string[] {
  const raw = process.env.CHILDCARE_CPMS_ARCODES?.trim();
  return raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : nonSeoulArcodes();
}

/** 어린이집 코드 앞 5자리 = 시군구 코드 → 행정동 경계가 없는 지역도 시군구까지는 붙인다 */
export function withRegion(f: Facility, source: string): Facility & { source: string } {
  const sgg = f.id.slice(0, 5);
  return /^\d{5}$/.test(sgg) ? { ...f, sigunguCode: sgg, sidoCode: sgg.slice(0, 2), source } : { ...f, source };
}

/** EUC-KR 로 내려오는 경우가 많아 UTF-8 이 깨지면 EUC-KR 로 다시 읽는다 */
export function decodeCsv(buf: ArrayBuffer): string {
  const utf = new TextDecoder("utf-8").decode(buf);
  return utf.includes("�") ? new TextDecoder("euc-kr").decode(buf) : utf.replace(/^﻿/, "");
}

export function childcareSheetSource(deps: { fetch?: typeof fetch; now?: () => Date; force?: boolean } = {}): FacilitySource {
  return {
    id: "childcare-sheet",
    kind: "daycare",
    label: "전국 어린이집 (월 스냅샷)",
    async run(): Promise<SourceRun> {
      const url = process.env.CHILDCARE_SHEET_URL?.trim();
      if (!url) return { facilities: [], parts: [{ key: "sheet", count: 0, skipped: "CHILDCARE_SHEET_URL 없음" }], partial: true };
      const now = (deps.now ?? (() => new Date()))();
      const last = await store().get<{ fetchedAt: string }>(RUNS, "childcare_sheet");
      if (!deps.force && last && now.getTime() - Date.parse(last.fetchedAt) < MONTH_MS)
        return { facilities: [], parts: [{ key: "sheet", count: 0, skipped: `월 1회 (마지막 ${last.fetchedAt.slice(0, 10)})` }], partial: true };
      try {
        const res = await (deps.fetch ?? fetch)(url);
        if (!res.ok) throw new Error(`SHEET HTTP ${res.status}`);
        const byCpms = new Set(cpmsKey() ? cpmsArcodes() : []);
        const list = sheetToFacilities(decodeCsv(await res.arrayBuffer()))
          .filter((f) => !isSeoul(f.id) && !byCpms.has(f.id.slice(0, 5)))
          .map((f) => withRegion(f, "childcare-sheet"));
        if (list.length === 0) throw new Error("SHEET 에서 읽은 어린이집이 없음 (머리글 확인: SHEET_COLUMNS)");
        await store().set(RUNS, "childcare_sheet", { fetchedAt: now.toISOString(), count: list.length });
        const count = new Map<string, number>();
        for (const f of list) count.set(f.id.slice(0, 2), (count.get(f.id.slice(0, 2)) ?? 0) + 1);
        // 전국 파일 한 번에 받으므로 complete → 사라진(폐지) 시설을 지운다
        return { facilities: list, parts: [...count].map(([key, n]) => ({ key, count: n })), partial: false, complete: true };
      } catch (e) {
        return { facilities: [], parts: [{ key: "sheet", count: 0, error: e instanceof Error ? e.message : "unknown" }], partial: true };
      }
    },
  };
}

export function childcareCpmsSource(deps: { fetch?: typeof fetch } = {}): FacilitySource {
  return {
    id: "childcare-cpms",
    kind: "daycare",
    label: "어린이집 기본정보 API (입소대기)",
    async run(): Promise<SourceRun> {
      const key = cpmsKey();
      if (!key) return { facilities: [], parts: [{ key: "cpms", count: 0, skipped: "CHILDCARE_CPMS_KEY 없음 (승인 심사 중)" }], partial: true };
      const facilities: Facility[] = [];
      const parts: SourceRun["parts"] = [];
      const codes = cpmsArcodes();
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(4, codes.length) }, async () => {
          while (next < codes.length) {
            const code = codes[next++];
            try {
              const list = (await fetchCpms(key, code, deps.fetch)).map((f) => withRegion(f, "childcare-cpms"));
              facilities.push(...list);
              parts.push({ key: code, count: list.length });
            } catch (e) {
              parts.push({ key: code, count: 0, error: e instanceof Error ? e.message : "unknown" });
            }
          }
        }),
      );
      // 실패한 시군구는 그대로 두고, 성공한 시군구에서 사라진 시설만 지운다 (sigunguCode 기준)
      return { facilities, parts, partial: false };
    },
  };
}

export const childcareSheet = childcareSheetSource();
export const childcareCpms = childcareCpmsSource();
