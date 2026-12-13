"use client";

import { useState } from "react";
import PageShell from "@/components/PageShell";
import { FindIdFlow, PasswordResetFlow } from "@/components/account/flows";
import { FIND_ACCOUNT_FOOTNOTE } from "@/lib/authMessages";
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
        {FIND_ACCOUNT_FOOTNOTE}
      </p>
    </PageShell>
  );
}
