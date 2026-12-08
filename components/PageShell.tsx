"use client";

import Link from "next/link";
import { card } from "@/lib/ui";

/**
 * 지도 밖 화면의 공통 틀. 바탕(stone-50) 위에 테두리 없는 흰 카드를 띄운다.
 * - 메인 탭(back=null): 큰 제목 바
 * - 서브 화면: ← 버튼 + 17px 제목
 */
export default function PageShell({
  title,
  back = "/",
  children,
  wide = false,
  action,
}: {
  title: string;
  back?: string | null;
  children: React.ReactNode;
  wide?: boolean;
  /** 바 오른쪽 버튼 등 */
  action?: React.ReactNode;
}) {
  const col = wide ? "max-w-2xl" : "max-w-lg";
  return (
    <main className="min-h-dvh bg-stone-100 text-stone-900">
      <header className="sticky top-0 z-20 bg-stone-100/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className={`mx-auto flex h-[52px] items-center gap-1 px-4 ${col}`}>
          {back ? (
            <>
              <Link
                href={back}
                aria-label="뒤로"
                className="-ml-2 grid h-10 w-10 place-items-center rounded-[12px] text-[20px] text-stone-700 transition hover:bg-stone-100 active:scale-95"
              >
                ←
              </Link>
              <h1 className="flex-1 truncate text-[17px] font-bold">{title}</h1>
            </>
          ) : (
            <h1 className="flex-1 truncate text-[24px] font-extrabold tracking-[-0.035em]">{title}</h1>
          )}
          {action}
        </div>
      </header>
      <div className={`mx-auto space-y-3 px-4 pb-8 pt-2 ${col}`}>{children}</div>
    </main>
  );
}

export function Card({ title, children, id, className = "" }: { title?: React.ReactNode; children: React.ReactNode; id?: string; className?: string }) {
  return (
    <section id={id} className={`${card} space-y-3 p-5 ${className}`}>
      {title && <h2 className="text-[15px] font-bold text-stone-900">{title}</h2>}
      {children}
    </section>
  );
}
