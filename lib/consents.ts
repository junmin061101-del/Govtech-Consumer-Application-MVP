// 회원가입 동의 항목 (웹 가입 화면·모바일 앱 공용). 문구를 한 곳에서 관리한다. 순수 값.
export type ConsentKey = "terms" | "privacy" | "age14" | "notify" | "aiLog";

export interface ConsentItem {
  key: ConsentKey;
  required: boolean;
  /** 앞 글 · 링크 글(약관·처리방침) · 뒤 글 */
  before: string;
  link?: { text: string; href: "/terms" | "/privacy" };
  after: string;
}

export const SIGNUP_CONSENTS: ConsentItem[] = [
  { key: "age14", required: true, before: "만 14세 이상 보호자예요", after: "" },
  { key: "terms", required: true, before: "", link: { text: "이용약관", href: "/terms" }, after: "에 동의해요" },
  { key: "privacy", required: true, before: "", link: { text: "개인정보 수집·이용", href: "/privacy" }, after: "에 동의해요" },
  { key: "notify", required: false, before: "빈자리 알림을 카카오 알림톡으로 받을래요 (휴대폰 인증 후 발송)", after: "" },
  {
    key: "aiLog",
    required: false,
    before: "AI 상담 대화 내용 수집·이용에 동의해요 — 서비스 개선과 구청의 돌봄 정책 참고용, 개인정보는 자동으로 가리고 90일 뒤 삭제 (",
    link: { text: "자세히", href: "/privacy" },
    after: ")",
  },
];

export const EMPTY_CONSENTS: Record<ConsentKey, boolean> = { terms: false, privacy: false, age14: false, notify: false, aiLog: false };

/** 가입 버튼이 꺼진 이유 (없으면 null) */
export function signupBlocker(c: Record<ConsentKey, boolean>, dongCount: number): string | null {
  if (!(c.terms && c.privacy && c.age14)) return "필수 항목(만 14세 이상·이용약관·개인정보)에 동의해 주세요";
  if (dongCount === 0) return "관심 지역(행정동)을 골라 주세요";
  return null;
}

export const SIGNUP_STATS_NOTICE =
  "검색·신청·알림 이용 기록은 누구인지 알 수 없는 통계(행정동·시간대·연령대 단위)로 바뀌어 돌봄 수요 분석에 쓰여요. 이름·연락처·정확한 위치는 통계에 들어가지 않고, 탈퇴하면 기록과 회원의 연결이 끊어져요.";
