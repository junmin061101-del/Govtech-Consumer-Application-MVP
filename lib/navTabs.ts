// 하단 5탭 (웹 BottomNav·모바일 앱 탭이 같은 목록·이름·아이콘 모양을 쓴다). 순수 값.
import type { Flags } from "./flags";

export type TabIcon = "map" | "gift" | "chat" | "community" | "me";
export interface NavTab {
  href: "/" | "/benefits" | "/agent" | "/community" | "/me";
  label: string;
  icon: TabIcon;
  /** 이 플래그가 꺼지면 탭을 숨긴다 */
  flag?: keyof Flags;
}

export const NAV_TABS: NavTab[] = [
  { href: "/", label: "지도", icon: "map" },
  { href: "/benefits", label: "혜택", icon: "gift" },
  { href: "/agent", label: "AI 상담", icon: "chat", flag: "agent" },
  { href: "/community", label: "커뮤니티", icon: "community", flag: "community" },
  { href: "/me", label: "내 정보", icon: "me" },
];

/** 24×24 모노 라인 아이콘 (stroke=currentColor, fill 없음). 속성: 아래 path 의 d·linecap·linejoin */
export const TAB_ICON_PATHS: Record<TabIcon, { d: string; cap?: "round"; join?: "round" }> = {
  map: { d: "M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5m6-11v13.5", join: "round" },
  // 혜택: 선물 상자
  gift: {
    d: "M4 10h16v10H4V10Zm-1-3.5h18V10H3V6.5ZM12 6.5V20M12 6.5c-1.2-2.6-4.6-3.4-5.3-1.6-.6 1.5 2 1.6 5.3 1.6Zm0 0c1.2-2.6 4.6-3.4 5.3-1.6.6 1.5-2 1.6-5.3 1.6Z",
    join: "round",
    cap: "round",
  },
  chat: { d: "M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5v-9ZM8 9h8M8 12h5", join: "round", cap: "round" },
  community: { d: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5.5 8a5.5 5.5 0 0 1 11 0M16 5.2a3 3 0 0 1 0 5.6M17.5 13.5A5.5 5.5 0 0 1 20.5 19", cap: "round" },
  me: { d: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0", cap: "round" },
};

export const visibleTabs = (flags: Flags) => NAV_TABS.filter((t) => !t.flag || flags[t.flag]);
