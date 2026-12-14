// 기관(공식 사이트)별 연동 허용 수준 — Feature Flag (docs/integration-matrix.md).
// L1 Discovery · L2 Handoff · L3 Prefill · L4 Assisted(사전 작성 → 부모 인증·제출 → 접수 확인).
// 기본은 모두 L2: 허용 범위·어댑터 검증 전에는 사전 작성을 하지 않는다. 올리는 것은 Remote Config `site_levels`(JSON) 로.
import { adminRemoteConfig } from "@/lib/firebaseAdmin";
import type { SupportLevel } from "@/agent/stateMachine";
import { parseSiteEmbed, type ApplySite, type EmbedPolicy } from "@/lib/applySites";
import { isDeployed } from "./env";

export const SITES = ["isarang", "bokjiro", "gov24"] as const;
export type Site = (typeof SITES)[number] | "other";

export const SITE_LABEL: Record<Site, string> = { isarang: "아이사랑", bokjiro: "복지로", gov24: "정부24", other: "기관 누리집" };
export const SITE_HOME: Record<Site, string> = {
  isarang: "https://www.childcare.go.kr/",
  bokjiro: "https://www.bokjiro.go.kr/",
  gov24: "https://www.gov.kr/",
  other: "",
};

/** 검증된 어댑터가 있는 사이트만 L3 이상으로 올릴 수 있다 (플래그만 바꿔서는 못 올림) */
const ADAPTER_READY: Record<Site, boolean> = { isarang: false, bokjiro: false, gov24: false, other: false };
const DEFAULTS: Record<Site, SupportLevel> = { isarang: "L2", bokjiro: "L2", gov24: "L2", other: "L2" };
const LEVELS: SupportLevel[] = ["L1", "L2", "L3", "L4"];

export function parseSiteLevels(raw: string | undefined): Record<Site, SupportLevel> {
  const out = { ...DEFAULTS };
  if (!raw) return out;
  try {
    const j = JSON.parse(raw) as Record<string, string>;
    for (const [k, v] of Object.entries(j)) {
      if (!(k in out) || !LEVELS.includes(v as SupportLevel)) continue;
      const site = k as Site;
      // 어댑터 검증 전에는 L3·L4 를 L2 로 낮춘다
      out[site] = (v === "L3" || v === "L4") && !ADAPTER_READY[site] ? "L2" : (v as SupportLevel);
    }
  } catch {
    /* 잘못된 값이면 기본값 */
  }
  return out;
}

let cache: { at: number; levels: Record<Site, SupportLevel> } | null = null;
export async function siteLevels(now = Date.now()): Promise<Record<Site, SupportLevel>> {
  if (!isDeployed()) return parseSiteLevels(process.env.SITE_LEVELS);
  if (cache && now - cache.at < 60_000) return cache.levels;
  try {
    const t = await adminRemoteConfig().getTemplate();
    const v = (t.parameters.site_levels?.defaultValue as { value?: string } | undefined)?.value;
    cache = { at: now, levels: parseSiteLevels(v ?? process.env.SITE_LEVELS) };
  } catch {
    cache = { at: now, levels: cache?.levels ?? parseSiteLevels(process.env.SITE_LEVELS) };
  }
  return cache.levels;
}

export function setAdapterReadyForTests(site: Site, ready: boolean) {
  ADAPTER_READY[site] = ready;
}

/**
 * 실제 사이트 검증용: 허용된 테스터 계정(SITE_TESTER_UIDS, 쉼표)에만 검증 전 사이트를 L4 로 연다.
 * 다른 사용자는 그대로(siteLevels). 기본은 비어 있음 → 운영 영향 없음. 확장 프로그램 쪽도 테스터 모드를 켜야 동작한다.
 */
export async function siteLevelFor(uid: string, site: Site): Promise<SupportLevel> {
  const testers = (process.env.SITE_TESTER_UIDS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (site !== "other" && testers.includes(uid)) return "L4";
  return (await siteLevels())[site];
}

// --- Agent 2.0 코파일럿: 공식 사이트를 앱 안 '신청 진행 중' 화면으로 여는가 (사이트별, docs/agent/AGENT_2_0_COPILOT_SPEC.md §4) ---
// 기본은 모두 앱 안. 앱 안에서 문제가 확인된(또는 기관이 원하지 않는) 사이트만 Remote Config `site_embed`(JSON, 예: {"gov24":"external"})로 브라우저 열기로 돌린다.
let embedCache: { at: number; v: Record<ApplySite, EmbedPolicy> } | null = null;
export async function siteEmbed(now = Date.now()): Promise<Record<ApplySite, EmbedPolicy>> {
  if (!isDeployed()) return parseSiteEmbed(process.env.SITE_EMBED);
  if (embedCache && now - embedCache.at < 60_000) return embedCache.v;
  try {
    const t = await adminRemoteConfig().getTemplate();
    const v = (t.parameters.site_embed?.defaultValue as { value?: string } | undefined)?.value;
    embedCache = { at: now, v: parseSiteEmbed(v ?? process.env.SITE_EMBED) };
  } catch {
    embedCache = { at: now, v: embedCache?.v ?? parseSiteEmbed(process.env.SITE_EMBED) };
  }
  return embedCache.v;
}
