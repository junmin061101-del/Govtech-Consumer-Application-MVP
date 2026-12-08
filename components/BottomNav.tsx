"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Flags } from "@/lib/flags";

// 하단 탭바. 가입을 마친 회원 화면에만 보인다 (AuthProvider 가 그린다).
// 높이는 globals.css 의 --tabbar-h 와 맞춘다. 데스크톱(md 이상)은 왼쪽 레일(--rail-w)로 바뀐다.

const Icon = {
  map: (
    <path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5m6-11v13.5" strokeLinejoin="round" />
  ),
  // 혜택: 선물 상자 (모노 라인)
  gift: (
    <path d="M4 10h16v10H4V10Zm-1-3.5h18V10H3V6.5ZM12 6.5V20M12 6.5c-1.2-2.6-4.6-3.4-5.3-1.6-.6 1.5 2 1.6 5.3 1.6Zm0 0c1.2-2.6 4.6-3.4 5.3-1.6.6 1.5-2 1.6-5.3 1.6Z" strokeLinejoin="round" strokeLinecap="round" />
  ),
  chat: (
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5v-9ZM8 9h8M8 12h5" strokeLinejoin="round" strokeLinecap="round" />
  ),
  community: (
    <path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5.5 8a5.5 5.5 0 0 1 11 0M16 5.2a3 3 0 0 1 0 5.6M17.5 13.5A5.5 5.5 0 0 1 20.5 19" strokeLinecap="round" />
  ),
  me: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" strokeLinecap="round" />,
};

type Tab = { href: string; label: string; icon: keyof typeof Icon; flag?: keyof Flags };

const TABS: Tab[] = [
  { href: "/", label: "지도", icon: "map" },
  { href: "/benefits", label: "혜택", icon: "gift" },
  { href: "/agent", label: "AI 상담", icon: "chat", flag: "agent" },
  { href: "/community", label: "커뮤니티", icon: "community", flag: "community" },
  { href: "/me", label: "내 정보", icon: "me" },
];

/** 탭바를 보여 줄 화면 */
export const TABBED_PATHS = ["/", "/benefits", "/agent", "/community", "/me"];

export default function BottomNav({ flags }: { flags: Flags }) {
  const path = usePathname().replace(/\/$/, "") || "/";
  const tabs = TABS.filter((t) => !t.flag || flags[t.flag]);
  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed inset-x-0 bottom-0 z-40 select-none bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_rgba(28,25,23,0.06)] backdrop-blur md:inset-x-auto md:inset-y-0 md:left-0 md:w-[var(--rail-w)] md:pb-0 md:shadow-[1px_0_0_rgba(28,25,23,0.06)]"
    >
      <ul className="mx-auto flex h-16 max-w-2xl md:h-full md:flex-col md:items-stretch md:justify-start md:gap-1 md:px-2 md:pt-[calc(env(safe-area-inset-top)+16px)]">
        <li className="hidden md:mb-3 md:flex md:justify-center" aria-hidden>
          <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-emerald-600 text-[15px] font-extrabold text-white">C</span>
        </li>
        {tabs.map((t) => {
          const on = path === t.href;
          return (
            <li key={t.href} className="flex-1 md:flex-none">
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={`flex h-full flex-col items-center justify-center gap-1 whitespace-nowrap text-[11px] font-semibold transition active:scale-95 md:h-[68px] md:rounded-[14px] ${
                  on ? "text-stone-900 md:bg-stone-100" : "text-stone-400 hover:text-stone-600"
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={on ? 2.2 : 1.8} aria-hidden>
                  {Icon[t.icon]}
                </svg>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
