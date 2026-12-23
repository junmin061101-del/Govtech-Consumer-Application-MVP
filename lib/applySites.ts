// Agent 2.0 코파일럿 — 공식 신청 사이트 규칙 (서버 · 웹 · 모바일 앱 공용, 순수 값). docs/agent/AGENT_2_0_COPILOT_SPEC.md
// - 공식 신청 페이지는 기본으로 AI 상담 안 '신청 진행 중' 화면(WebView)에서 연다 — 부모가 앱을 떠나지 않고 신청한다 (2026-12-14 사용자 확정).
//   앱은 화면을 읽거나 입력·클릭하지 않는다(일반 브라우저처럼 보여 주기만). 문제가 확인된 사이트만 서버 설정(site_embed)으로 브라우저 열기로 돌린다.
// - 본인인증·전자서명 단계에서 다른 기관(인증 기관 등) 페이지를 거치므로 https 페이지는 앱 안에서 이어 가고, 주소창에 공식 도메인 밖임을 표시한다.
// - 화면은 모델이 쓴 주소가 아니라 서버 도구 결과(show_apply_link)로만 링크를 만든다.

export const APPLY_SITES = ["isarang", "bokjiro", "gov24"] as const;
export type ApplySite = (typeof APPLY_SITES)[number] | "other";

/** 공식 도메인 (하위 도메인 포함). 본인인증·전자서명 단계에서 거치는 공공 인증 도메인도 같은 사이트로 본다 */
export const SITE_DOMAINS: Record<ApplySite, string[]> = {
  // 아이사랑 로그인·본인인증은 enter.childinfo.go.kr 로 넘어간다 (2026-12-23 공개 로그인 링크로 확인)
  isarang: ["childcare.go.kr", "childinfo.go.kr"],
  bokjiro: ["bokjiro.go.kr", "ssis.go.kr"],
  gov24: ["gov.kr"],
  other: [],
};

export type EmbedPolicy = "allowed" | "external";
export const DEFAULT_EMBED: Record<ApplySite, EmbedPolicy> = { isarang: "allowed", bokjiro: "allowed", gov24: "allowed", other: "allowed" };

/** 서버 설정 문자열(JSON {"gov24":"external"}) → 사이트별 정책. 적지 않은 사이트·모르는 값은 기본(앱 안) */
export function parseSiteEmbed(raw: string | undefined | null): Record<ApplySite, EmbedPolicy> {
  const out = { ...DEFAULT_EMBED };
  if (!raw) return out;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    for (const s of [...APPLY_SITES, "other"] as ApplySite[]) if (j[s] === "external" || j[s] === "allowed") out[s] = j[s] as EmbedPolicy;
  } catch {
    /* 잘못된 값이면 기본 */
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

/** 앱 안에서 처음 열어도 되는 주소: https (개발용 합성 사이트는 http 허용) */
export const isOpenableUrl = (url: string, devHosts: string[] = []) => /^https:\/\/[^/?#\s]+/i.test(url) || devHosts.some((h) => url.startsWith(h));

/** 주소창 표시: 그 사이트 공식 도메인 안인가 (밖이면 '다른 기관 페이지'로 알린다). 사이트를 모르면(other) 처음 연 주소의 호스트와 같은지로 본다 */
export function isOfficialPage(site: ApplySite, url: string, startUrl: string, devHosts: string[] = []): boolean {
  if (site !== "other") return isSiteUrl(site, url, devHosts);
  const a = hostOf(url);
  const b = hostOf(startUrl);
  return Boolean(a && b && (a === b || a.endsWith(`.${b.replace(/^www\./, "")}`)));
}

/** 주소 → 사이트 (모르면 other) */
export function siteOfUrl(url: string): ApplySite {
  const host = hostOf(url);
  if (!host) return "other";
  return APPLY_SITES.find((s) => SITE_DOMAINS[s].some((d) => under(host, d))) ?? "other";
}

/**
 * WebView 안에서 이동할 때: https 페이지는 앱 안에서 이어 간다(인증 기관 등을 거쳐도 앱을 떠나지 않게),
 * 본인인증·결제 앱 호출은 휴대폰에 넘기고, 암호화되지 않은 http(개발용 제외)는 브라우저로, 스크립트·파일 주소는 막는다.
 */
export function navigationAction(_site: ApplySite, url: string, devHosts: string[] = []): "stay" | "app" | "external" | "block" {
  if (/^(about:blank|data:)/i.test(url)) return "stay";
  if (/^https:/i.test(url)) return "stay";
  if (/^http:/i.test(url)) return devHosts.some((h) => url.startsWith(h)) ? "stay" : "external";
  // intent://, passauth://, kakaotalk:// 같은 인증·결제 앱 호출은 휴대폰이 연다
  if (/^[a-z][\w+.-]*:/i.test(url) && !/^(javascript|file|content):/i.test(url)) return "app";
  return "block";
}

/**
 * 공식 링크의 종류 — 섞어 부르지 않는다.
 * apply: 온라인 신청으로 바로 가는 주소 · detail: 그 제도의 공식 안내 페이지 · home: 기관 첫 화면 · none: 주소 없음
 */
export type LinkKind = "apply" | "detail" | "home" | "none";

/** 기관 첫 화면 주소인가 (신청·안내 페이지가 아니다) */
export function isHomeUrl(url: string): boolean {
  const m = /^https?:\/\/[^/?#]+([^?#]*)(\?[^#]*)?/i.exec(url.trim());
  if (!m) return false;
  if (m[2] && m[2] !== "?") return false;
  return /^\/?$|^\/(?:index|main|home|default)(?:\.[a-z]+)?\/?$|^\/portal\/main(?:\/nologin)?\/?$|^\/portal\/?$|^\/ssis-tbu\/?(?:index\.do)?$/i.test(m[1]);
}

/** 버튼 이름 (웹·앱 공용). 종류를 모르는 예전 기록은 신청 페이지라고 단정하지 않는다 */
export function linkTitle(kind: LinkKind | undefined, siteLabel: string): string {
  if (kind === "apply") return "공식 신청 페이지";
  if (kind === "detail") return "공식 안내 보기";
  return `${siteLabel} 열기`;
}
/** 버튼 아래 한 줄 (신청 페이지가 아닐 때 부모가 헷갈리지 않게) */
export function linkHint(kind: LinkKind | undefined): string | null {
  if (kind === "detail") return "바로 신청하는 주소는 없어요. 안내 페이지에서 신청 방법을 확인해 주세요.";
  if (kind === "home") return "기관 첫 화면이에요. 혜택 이름으로 검색해 주세요.";
  return null;
}

/** show_apply_link 도구 결과 (서버가 만든다) */
export interface ApplyCard {
  card: "apply";
  task_id: string | null;
  target: { type: "benefit" | "facility"; id: string; name: string };
  site: ApplySite;
  site_label: string;
  official_url: string;
  /** 주소가 무엇인가 (신청 페이지 · 안내 페이지 · 기관 첫 화면 · 없음) */
  link_kind?: LinkKind;
  /** 원문에 적힌 신청 방법 (바로 신청하는 주소가 없을 때 보여 준다) */
  how?: string | null;
  /** 앱 안 '신청 진행 중' 화면으로 여는가 (기본 예, 사이트별로 끌 수 있다) */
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
