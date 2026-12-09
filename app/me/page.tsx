"use client";

import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import PageShell from "@/components/PageShell";
import { ChatIcon, ChevronRightIcon } from "@/components/icons";
import ProfileCard from "@/components/me/ProfileCard";
import { Withdraw } from "@/components/me/sections";
import { secondaryBtn } from "@/lib/ui";

// 내 정보: 요약 카드 + 메뉴. 메뉴는 같은 페이지 아래로 내려가지 않고 각자의 작은 페이지로 연다
export default function Me() {
  const { user, profile, flags, signOut, loading } = useAuth();
  if (loading || !profile) return <PageShell title="내 정보" back={null}>불러오는 중…</PageShell>;

  const menu = [
    { href: "/me/profile", label: "아이·관심 지역·알림 설정" },
    ...(flags.vacancy ? [{ href: "/me/alerts", label: "빈자리 알림" }] : []),
    { href: "/me/inbox", label: "알림함" },
    { href: "/me/account", label: "계정·비밀번호" },
    { href: "/extension", label: "PC 신청 도우미 (확장 프로그램)" },
    { href: "/me/consents", label: "약관·동의" },
  ];

  return (
    <PageShell title="내 정보" back={null}>
      <ProfileCard />

      {flags.agent && (
        <Link href="/agent" className="flex items-center gap-3 rounded-[20px] bg-white px-4 py-3.5 shadow-card transition active:bg-stone-50">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-emerald-50 text-emerald-700" aria-hidden>
            <ChatIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold leading-snug text-stone-900">신청이 막히면 AI 상담</span>
            <span className="mt-0.5 block truncate text-[13px] leading-snug text-stone-500">혜택 찾기 · 신청 준비 · 어린이집 메일</span>
          </span>
          <ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-300" />
        </Link>
      )}

      <nav aria-label="내 정보 메뉴" className="overflow-hidden rounded-[20px] bg-white px-5 shadow-card">
        {menu.map((m) => (
          <Link key={m.href} href={m.href} className="flex items-center justify-between border-b border-stone-100 py-3.5 text-[15px] font-semibold text-stone-800 last:border-0">
            {m.label}
            <ChevronRightIcon className="h-4 w-4 text-stone-300" />
          </Link>
        ))}
      </nav>

      <div className="flex gap-2">
        <button className={`${secondaryBtn} flex-1`} onClick={signOut}>
          로그아웃
        </button>
        {user?.isAdmin && (
          <Link href="/admin/community" className={`${secondaryBtn} flex-1`}>
            게시판 관리
          </Link>
        )}
      </div>
      <Withdraw />
    </PageShell>
  );
}
