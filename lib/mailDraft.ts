// AI 가 쓴 메일 초안 다루기 (웹 components/EmailCompose · 모바일 앱 공용, 순수 값).
// [아이 이름] 같은 빈칸은 부모가 기기에서만 채운다 (AI 에게 보내지 않는다). 보내기는 부모가 직접 누른다.

export type MailDraft = { to: string; subject: string; body: string };

const BLANK = /\[(아이 이름|보호자 이름|연락처|반 이름)\]/g;
/** 아직 채우지 않은 빈칸 (중복 없이) */
export const mailBlanks = (text: string) => [...new Set([...text.matchAll(BLANK)].map((m) => m[0]))];
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(s.trim());
/** 보낼 준비가 됐는지: 받는 주소·빈칸 없음·제목·본문 */
export const mailReady = (m: MailDraft) => isEmail(m.to) && mailBlanks(m.subject + m.body).length === 0 && Boolean(m.subject.trim() && m.body.trim());
export const mailtoUrl = (m: MailDraft) => `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
/** 받는 주소를 시설별로 기억하는 키 (기기 저장소) */
export const mailToKey = (facility: string) => `careos:mail-to:${facility}`;
