"use client";

import { useEffect, useState } from "react";
import PageShell from "@/components/PageShell";
import { ChangeEmailFlow, PasswordResetFlow } from "@/components/account/flows";
import { auth } from "@/lib/firebase";
import { card, sectLabel } from "@/lib/ui";

export default function MeAccount() {
  const [email, setEmail] = useState<string | null>(null);
  const [open, setOpen] = useState<"pw" | "email" | null>(null);

  useEffect(() => {
    setEmail(auth().currentUser?.email ?? null);
  }, []);

  const toggle = (k: "pw" | "email") => {
    setOpen((o) => (o === k ? null : k));
  };

  return (
    <PageShell title="계정·비밀번호" back="/me">
      <p className={sectLabel}>로그인 아이디</p>
      <section className={`${card} p-5`}>
        <p className="text-[16px] font-semibold">{email ?? "이메일 정보를 불러오는 중"}</p>
      </section>

      <p className={sectLabel}>변경</p>
      <section className={`${card} divide-y divide-stone-100`}>
        <div className="p-5">
          <button type="button" className="flex w-full items-center justify-between text-left text-[15px] font-semibold" aria-expanded={open === "pw"} onClick={() => toggle("pw")}>
            비밀번호 바꾸기 <span className="text-stone-400">{open === "pw" ? "−" : "+"}</span>
          </button>
          {open === "pw" && (
            <div className="pt-4">
              <PasswordResetFlow email={email} />
            </div>
          )}
        </div>
        <div className="p-5">
          <button type="button" className="flex w-full items-center justify-between text-left text-[15px] font-semibold" aria-expanded={open === "email"} onClick={() => toggle("email")}>
            로그인 이메일 바꾸기 <span className="text-stone-400">{open === "email" ? "−" : "+"}</span>
          </button>
          {open === "email" && (
            <div className="pt-4">
              <ChangeEmailFlow current={email} />
            </div>
          )}
        </div>
      </section>
      <p className="px-2 pt-3 text-[12px] leading-relaxed text-stone-400">
        확인 메일의 링크를 눌러야만 바뀌어요. 바꾸면 다른 기기의 로그인은 끊겨요. 비밀번호는 저장하지 않아요.
      </p>
    </PageShell>
  );
}
