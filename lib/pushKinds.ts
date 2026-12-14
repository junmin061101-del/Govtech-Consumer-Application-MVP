// 앱 푸시 알림 종류·기본 설정 (서버 lib/server/push · 모바일 앱 설정 화면 공용, 순수 값).
// 푸시는 앱 알림함(inapp)에 같은 알림이 남은 위에 '바로 알려 주기'만 더한다. 알림톡에 동의·인증했으면 알림톡이 먼저다.

export const PUSH_KINDS = [
  { id: "vacancy", label: "빈자리 알림", sub: "등록한 시설·조건에 자리가 생겼을 수 있을 때" },
  { id: "alert_expiring", label: "알림 만료 예정", sub: "빈자리 알림이 곧 끝날 때" },
  { id: "application", label: "신청 결과 확인", sub: "신청한 혜택·시설의 결과를 확인할 날" },
  { id: "community_reply", label: "커뮤니티 댓글", sub: "내 글·댓글에 새 댓글·답글이 달렸을 때" },
  { id: "system", label: "서비스 안내", sub: "계정·개인정보 등 꼭 필요한 안내" },
] as const;
export type PushKind = (typeof PUSH_KINDS)[number]["id"];

/** 알림 종류(서버 AppNotification.kind) → 푸시 설정 항목. 빈자리 후속 질문은 빈자리 알림을 따른다 */
export const pushKindOf = (kind: string): PushKind | null =>
  kind === "vacancy" || kind === "vacancy_followup" ? "vacancy" : kind === "application_followup" ? "application" : kind === "alert_expiring" || kind === "community_reply" || kind === "system" ? kind : null;

export interface PushPrefs {
  /** 이 계정에서 푸시 받기 (기기에서 알림 권한을 허용하고 켠 경우만 true) */
  enabled: boolean;
  kinds: Record<PushKind, boolean>;
}
export const DEFAULT_PUSH_PREFS: PushPrefs = { enabled: false, kinds: { vacancy: true, alert_expiring: true, application: true, community_reply: true, system: true } };

export function validatePushPrefs(v: unknown): PushPrefs {
  const o = (v ?? {}) as { enabled?: unknown; kinds?: Record<string, unknown> };
  const kinds = { ...DEFAULT_PUSH_PREFS.kinds };
  for (const k of PUSH_KINDS) if (typeof o.kinds?.[k.id] === "boolean") kinds[k.id] = o.kinds[k.id] as boolean;
  return { enabled: o.enabled === true, kinds };
}

/** 기기 토큰 형식 (FCM·APNs 토큰: 영문·숫자·기호, 길이 제한) */
export const isPushToken = (t: unknown): t is string => typeof t === "string" && /^[\w:.\-]{20,4096}$/.test(t);
export type PushPlatform = "android" | "ios";
