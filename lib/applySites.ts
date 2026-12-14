// Agent 2.0 코파일럿 — 공식 신청 사이트 규칙 (서버 · 웹 · 모바일 앱 공용, 순수 값). docs/agent/AGENT_2_0_COPILOT_SPEC.md
// - 사이트별 공식 도메인: 앱 WebView 는 그 도메인 안에서만 이동하고, 다른 주소는 공식 브라우저로 연다.
// - WebView 표시 허용(embed)은 서버가 사이트별로 정한다(site_embed). 기본은 모두 외부 브라우저.
// - 화면은 모델이 쓴 주소가 아니라 서버 도구 결과(show_apply_link)로만 링크를 만든다.

export const APPLY_SITES = ["isarang", "bokjiro", "gov24"] as const;
export type ApplySite = (typeof APPLY_SITES)[number] | "other";

/** 공식 도메인 (하위 도메인 포함). 본인인증·전자서명 단계에서 거치는 공공 인증 도메인도 같은 사이트로 본다 */
export const SITE_DOMAINS: Record<ApplySite, string[]> = {
  isarang: ["childcare.go.kr"],
  bokjiro: ["bokjiro.go.kr", "ssis.go.kr"],
  gov24: ["gov.kr"],
  other: [],
};

export type EmbedPolicy = "allowed" | "external";
export const DEFAULT_EMBED: Record<ApplySite, EmbedPolicy> = { isarang: "external", bokjiro: "external", gov24: "external", other: "external" };

/** 서버 설정 문자열(JSON {"gov24":"allowed"}) → 사이트별 정책. 모르는 값은 기본(외부) */
export function parseSiteEmbed(raw: string | undefined | null): Record<ApplySite, EmbedPolicy> {
  const out = { ...DEFAULT_EMBED };
  if (!raw) return out;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    for (const s of APPLY_SITES) if (j[s] === "allowed") out[s] = "allowed";
  } catch {
    /* 잘못된 값이면 모두 외부 */
  }
  return out;
}

const hostOf = (url: string) => {
  const m = /^https?:\/\/([^/?#:]+)(?::\d+)?(?:[/?#]|$)/i.exec(url.trim());
  return m ? m[1].toLowerCase() : null;
};
const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** 주소가 그 사이트의 공식 도메인(또는 개발용 허용 호스트)인가 — https 만 (개발용 호스트는 http 허용) */
export function isSiteUrl(site: ApplySite, url: string, devHosts: string[] = []): boolean {
  const host = hostOf(url);
  if (!host) return false;
  if (devHosts.some((h) => url.startsWith(h))) return true;
  return /^https:/i.test(url) && SITE_DOMAINS[site].some((d) => under(host, d));
}

/** 주소 → 사이트 (모르면 other) */
export function siteOfUrl(url: string): ApplySite {
  const host = hostOf(url);
  if (!host) return "other";
  return APPLY_SITES.find((s) => SITE_DOMAINS[s].some((d) => under(host, d))) ?? "other";
}

/** WebView 안에서 이동할 때: 같은 사이트면 그대로, 본인인증 앱 호출이면 휴대폰에 넘김, 그 밖은 공식 브라우저로 */
export function navigationAction(site: ApplySite, url: string, devHosts: string[] = []): "stay" | "app" | "external" | "block" {
  if (/^(about:blank|data:)/i.test(url)) return "stay";
  if (/^https?:/i.test(url)) return isSiteUrl(site, url, devHosts) ? "stay" : "external";
  // intent://, passauth://, kakaotalk:// 같은 인증·결제 앱 호출은 휴대폰이 연다
  if (/^[a-z][\w+.-]*:/i.test(url) && !/^(javascript|file|content):/i.test(url)) return "app";
  return "block";
}

/** show_apply_link 도구 결과 (서버가 만든다) */
export interface ApplyCard {
  card: "apply";
  task_id: string | null;
  target: { type: "benefit" | "facility"; id: string; name: string };
  site: ApplySite;
  site_label: string;
  official_url: string;
  /** 앱 안 WebView 로 열어도 되는가 (사이트별 허용) */
  embeddable: boolean;
  prep: { label: string; status: "ok" | "check" | "info" }[];
}

/** record_application 도구 결과 */
export interface RecordCard {
  card: "record";
  task_id: string;
  name: string;
  /** 부모가 '신청 완료'라고 확인함 (공식 접수 확인과 다르다) */
  user_confirmed: boolean;
  /** 공식 접수 증거가 있음 (COMPLETED) */
  verified: boolean;
  applied_on: string | null;
  follow_up_on: string | null;
}

export const isApplyCard = (v: unknown): v is ApplyCard => (v as ApplyCard)?.card === "apply" && typeof (v as ApplyCard).official_url === "string";
export const isRecordCard = (v: unknown): v is RecordCard => (v as RecordCard)?.card === "record" && typeof (v as RecordCard).task_id === "string";

/** 결과 확인 알림 기본: 신청일로부터 며칠 뒤 (부모가 바꿀 수 있다) */
export const FOLLOW_UP_DAYS = [7, 14, 30] as const;
export const isYmd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const addDays = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
