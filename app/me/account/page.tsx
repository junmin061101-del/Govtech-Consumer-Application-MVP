"use client";

import { signOut } from "firebase/auth";
import { useEffect, useState } from "react";
import PageShell from "@/components/PageShell";
import { ChangeEmailFlow, PasswordResetFlow } from "@/components/account/flows";
import { auth } from "@/lib/firebase";
import { card, sectLabel } from "@/lib/ui";

export default function MeAccount() {
  const [email, setEmail] = useState<string | null>(null);
  const [open, setOpen] = useState<"pw" | "email" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    setEmail(auth().currentUser?.email ?? null);
  }, []);

  const toggle = (k: "pw" | "email") => {
    setNote(null);
    setOpen((o) => (o === k ? null : k));
  };

  return (
    <PageShell title="계정·비밀번호" back="/me">
      <p className={sectLabel}>로그인 아이디</p>
      <section className={`${card} p-5`}>
        <p className="text-[16px] font-semibold">{email ?? "이메일 정보를 불러오는 중"}</p>
        {note && <p className="mt-2 rounded-[12px] bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">{note}</p>}
      </section>

      <p className={sectLabel}>변경</p>
      <section className={`${card} divide-y divide-stone-100`}>
        <div className="p-5">
          <button type="button" className="flex w-full items-center justify-between text-left text-[15px] font-semibold" aria-expanded={open === "pw"} onClick={() => toggle("pw")}>
            비밀번호 바꾸기 <span className="text-stone-400">{open === "pw" ? "−" : "+"}</span>
          </button>
          {open === "pw" && (
            <div className="pt-4">
              <PasswordResetFlow
                email={email}
                onDone={async () => {
                  // 서버가 모든 기기 로그인을 끊었으므로 여기서도 로그아웃
                  await signOut(auth()).catch(() => {});
                  window.location.href = "/login";
                }}
              />
            </div>
          )}
        </div>
        <div className="p-5">
          <button type="button" className="flex w-full items-center justify-between text-left text-[15px] font-semibold" aria-expanded={open === "email"} onClick={() => toggle("email")}>
            로그인 이메일 바꾸기 <span className="text-stone-400">{open === "email" ? "−" : "+"}</span>
          </button>
          {open === "email" && (
            <div className="pt-4">
              <ChangeEmailFlow
                onDone={async (e) => {
                  await auth().currentUser?.getIdToken(true).catch(() => {});
                  await auth().currentUser?.reload().catch(() => {});
                  setEmail(e);
                  setOpen(null);
                  setNote("로그인 이메일을 바꿨어요. 다음부터 새 이메일로 로그인해 주세요.");
                }}
              />
            </div>
          )}
        </div>
      </section>
      <p className="px-2 pt-3 text-[12px] leading-relaxed text-stone-400">
        비밀번호를 바꾸면 모든 기기에서 로그아웃돼요. 인증번호와 비밀번호는 저장하지 않아요.
      </p>
    </PageShell>
  );
}
