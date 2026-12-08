// 서울 밖 어린이집 (§3.3) — 서울은 seoulChildcare(ChildCareInfo)가 더 자세하므로 여기서는 서울 밖만 받는다.
//  cpmsapi030: CHILDCARE_CPMS_KEY (어린이집정보공개포털 승인 심사 중 — 비어 있으면 건너뜀).
//  키가 들어오면 CHILDCARE_CPMS_ARCODES(쉼표 목록, 비우면 서울 밖 전 시군구)를 받는다.
import { fetchCpms } from "@/sources/childcare";
import SIGUNGU_KR from "@/data/regions/sigungu-kr.json";
import type { Facility } from "@/lib/types";
import type { FacilitySource, SourceRun } from "./index";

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

export const childcareCpms = childcareCpmsSource();
