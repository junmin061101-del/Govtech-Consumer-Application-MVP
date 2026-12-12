"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Flags } from "@/lib/flags";
import { TAB_ICON_PATHS, visibleTabs, type TabIcon } from "@/lib/navTabs";

// 하단 탭바. 가입을 마친 회원 화면에만 보인다 (AuthProvider 가 그린다).
// 높이는 globals.css 의 --tabbar-h 와 맞춘다. 데스크톱(md 이상)은 왼쪽 레일(--rail-w)로 바뀐다.

// 탭 목록·아이콘 모양은 모바일 앱과 공유 (lib/navTabs)
const Icon = Object.fromEntries(
  Object.entries(TAB_ICON_PATHS).map(([k, p]) => [k, <path key={k} d={p.d} strokeLinecap={p.cap} strokeLinejoin={p.join} />]),
) as Record<TabIcon, React.ReactNode>;

/** 탭바를 보여 줄 화면 */
export const TABBED_PATHS = ["/", "/benefits", "/agent", "/community", "/me"];

export default function BottomNav({ flags }: { flags: Flags }) {
  const path = usePathname().replace(/\/$/, "") || "/";
  const tabs = visibleTabs(flags);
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
