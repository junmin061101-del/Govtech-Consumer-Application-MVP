// 원문 지역명 → 지역 코드 사전 (자격 판별의 '원문 지역 거주' 조건용). 전국 지역 목록(regionsPayload)으로 만든다.
// 코드: 시도 2자리 · 시(구가 있는 시) 4자리 · 시군구 5자리 → 사는 시군구 코드가 이 코드로 시작하면 해당 지역.
import type { RegionDict } from "@/eligibility/rules";
import { regionsPayload } from "./regions";

/** 합쳐진 시도의 예전 이름 (전남광주통합특별시 = 12) */
const SIDO_ALIASES: Record<string, string[]> = { "12": ["광주광역시", "전라남도"] };
const shortSido = (n: string) =>
  ({ 경상북도: "경북", 경상남도: "경남", 충청북도: "충북", 충청남도: "충남", 전라북도: "전북", 전북특별자치도: "전북", 전남광주통합특별시: "전남광주" })[n] ??
  n.replace(/(특별자치시|특별자치도|통합특별시|특별시|광역시|도)$/, "");

let cached: RegionDict | null = null;
export function regionDict(): RegionDict {
  if (cached) return cached;
  const r = regionsPayload();
  const out = new Map<string, string>();
  const seen = new Map<string, Set<string>>(); // 이름 → 시도들 (같은 이름이 여러 시도에 있으면 뺀다)
  const add = (name: string, code: string) => {
    if (name.length < 2) return;
    const sido = code.slice(0, 2);
    seen.set(name, (seen.get(name) ?? new Set()).add(sido));
    if (!out.has(name) || out.get(name)!.length > code.length) out.set(name, code);
  };
  for (const s of r.sido) {
    add(s.name, s.code);
    const short = shortSido(s.name);
    if (short.length >= 2) add(short, s.code);
    for (const a of SIDO_ALIASES[s.code] ?? []) add(a, s.code);
  }
  for (const g of r.sigungu) {
    const parts = g.name.split(/\s+/);
    if (parts.length > 1) {
      // "수원시 장안구" → "수원시"(시 단위 4자리) + 전체 이름(5자리)
      add(parts[0], g.code.slice(0, 4));
      add(g.name, g.code);
      add(g.name.replace(/\s+/g, ""), g.code);
    } else add(g.name, g.code);
  }
  const names = [...out.entries()].filter(([n]) => (seen.get(n)?.size ?? 0) <= 1).sort((a, b) => b[0].length - a[0].length);
  cached = { names };
  return cached;
}
