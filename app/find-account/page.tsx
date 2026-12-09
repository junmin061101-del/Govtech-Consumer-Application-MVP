"use client";

import { useState } from "react";
import PageShell from "@/components/PageShell";
import { FindIdFlow, PasswordResetFlow } from "@/components/account/flows";
import { card } from "@/lib/ui";

const TABS = [
  ["pw", "비밀번호 재설정"],
  ["id", "아이디(이메일) 찾기"],
] as const;

export default function FindAccount() {
  const [tab, setTab] = useState<"pw" | "id">("pw");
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
        {tab === "pw" ? <PasswordResetFlow /> : <FindIdFlow />}
      </section>
      <p className="px-2 pt-3 text-[12px] leading-relaxed text-stone-400">
        비밀번호 재설정 메일은 noreply 주소에서 보내요. 링크를 눌러야만 바뀌고, 바꾸면 다른 기기의 로그인은 끊겨요. 비밀번호와 인증번호는 저장하지 않아요.
      </p>
    </PageShell>
  );
}
