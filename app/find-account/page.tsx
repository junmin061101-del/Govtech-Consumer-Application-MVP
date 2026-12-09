"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import PageShell from "@/components/PageShell";
import { FindIdFlow, PasswordResetFlow } from "@/components/account/flows";
import { card } from "@/lib/ui";

const TABS = [
  ["pw", "비밀번호 재설정"],
  ["id", "아이디(이메일) 찾기"],
] as const;

export default function FindAccount() {
  const router = useRouter();
  const [tab, setTab] = useState<"pw" | "id">("pw");
  const [done, setDone] = useState(false);
  return (
    <PageShell title="계정 찾기" back="/login">
      <section className={`${card} space-y-4 p-5`}>
        <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-stone-100 p-1" role="tablist">
          {TABS.map(([t, label]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`h-10 whitespace-nowrap rounded-[11px] text-[14px] font-semibold transition ${tab === t ? "bg-white text-stone-900 shadow-card" : "text-stone-500"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "pw" ? (
          done ? (
            <div className="space-y-3">
              <p className="rounded-[12px] bg-emerald-50 px-3 py-2.5 text-[14px] text-emerald-800">비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.</p>
              <button className="h-[50px] w-full rounded-[14px] bg-emerald-600 text-[15px] font-bold text-white" onClick={() => router.replace("/login")}>
                로그인하러 가기
              </button>
            </div>
          ) : (
            <PasswordResetFlow onDone={() => setDone(true)} />
          )
        ) : (
          <FindIdFlow />
        )}
      </section>
      <p className="px-2 pt-3 text-[12px] leading-relaxed text-stone-400">
        인증번호는 10분 동안 쓸 수 있고 5번 틀리면 새로 받아야 해요. 인증번호와 비밀번호는 저장하지 않아요.
      </p>
    </PageShell>
  );
}
