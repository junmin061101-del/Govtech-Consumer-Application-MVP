// 디자인 토큰 — 웹(app/globals.css @theme, lib/uiClasses, Tailwind stone·emerald)과 같은 값.
// 웹을 바꾸면 여기도 같이 바꾼다.
export const color = {
  surface: "#f5f5f4", // stone-100 (화면 바탕)
  card: "#ffffff",
  ink: "#1c1917", // stone-900
  text: "#44403c", // stone-700
  sub: "#57534e", // stone-600
  muted: "#78716c", // stone-500
  faint: "#a8a29e", // stone-400
  line: "#e7e5e4", // stone-200
  inset: "#f5f5f4", // stone-100
  primary: "#059669", // emerald-600
  primaryDark: "#047857", // emerald-700
  primarySoft: "#ecfdf5", // emerald-50
  warn: "#b45309", // amber-700
  warnSoft: "#fffbeb", // amber-50
  danger: "#dc2626", // red-600
};
export const radius = { card: 20, inset: 14, input: 14, button: 16, chip: 999, badge: 6 };
/** shadow-card: 0 1px 3px rgba(28,25,23,.04) · shadow-float: 0 8px 28px rgba(28,25,23,.12) */
export const shadow = {
  card: { shadowColor: "#1c1917", shadowOpacity: 0.04, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  float: { shadowColor: "#1c1917", shadowOpacity: 0.12, shadowRadius: 28, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
};
/** 웹 글자 크기(px) — 제목 15·본문 14·보조 13·작은 글 12·배지 11, 주 버튼 16 */
export const font = { title: 15, body: 14, sub: 13, small: 12, badge: 11, button: 16, heading: 20 };
export const size = { button: 54, buttonSecondary: 46, input: 50, chip: 38, chipSm: 32, tabbar: 64 };
