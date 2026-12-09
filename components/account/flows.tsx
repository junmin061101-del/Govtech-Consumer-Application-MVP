"use client";

// 인증번호로 본인 확인 → 계정 정보 변경. 공개 '계정 찾기' 화면과 '내 정보 > 계정·비밀번호' 화면이 같이 쓴다.
// 인증번호·비밀번호는 화면 상태에만 두고 저장하지 않는다.
import { sendPasswordResetEmail } from "firebase/auth";
import { useState } from "react";
import { auth } from "@/lib/firebase";
import { api, input, primaryBtn, secondaryBtn } from "@/lib/ui";

const MIN_PASSWORD = 8;
const NOT_READY = /준비되지 않았/;

type Purpose = "reset" | "find_id" | "change_email";

function Msg({ text, tone = "plain" }: { text: string | null; tone?: "plain" | "ok" | "err" }) {
  if (!text) return null;
  const c = tone === "ok" ? "bg-emerald-50 text-emerald-800" : tone === "err" ? "bg-red-50 text-red-700" : "bg-stone-100 text-stone-700";
  return (
    <p className={`rounded-[12px] px-3 py-2 text-[13px] leading-relaxed ${c}`} role="status">
      {text}
    </p>
  );
}

/** 인증번호 받기 → 입력. 확인되면 onVerified(서버 응답) */
function useCode(purpose: Purpose) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: "plain" | "ok" | "err" } | null>(null);
  const [notReady, setNotReady] = useState(false);

  const send = async (body: Record<string, string>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ to: string; devCode?: string }>("/api/account/code/send", { method: "POST", json: { purpose, ...body } });
      setSentTo(r.to);
      setCode("");
      setMsg({
        text: `${r.to}(으)로 인증번호를 보냈어요. 10분 안에 입력해 주세요.${r.devCode ? ` (개발용: ${r.devCode})` : ""}`,
        tone: "ok",
      });
    } catch (e) {
      const m = (e as Error).message;
      setNotReady(NOT_READY.test(m));
      setMsg({ text: m, tone: "err" });
    } finally {
      setBusy(false);
    }
  };

  const verify = async <T,>(body: Record<string, string>): Promise<T | null> => {
    setBusy(true);
    setMsg(null);
    try {
      return await api<T>("/api/account/code/verify", { method: "POST", json: { purpose, code, ...body } });
    } catch (e) {
      setMsg({ text: (e as Error).message, tone: "err" });
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { sentTo, code, setCode, busy, setBusy, msg, setMsg, notReady, send, verify, reset: () => setSentTo(null) };
}

function CodeInput({ c, onSubmit, label = "확인" }: { c: ReturnType<typeof useCode>; onSubmit: () => void; label?: string }) {
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <input
        className={`${input} tracking-[0.3em]`}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="인증번호 6자리"
        value={c.code}
        onChange={(e) => c.setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
      />
      <button className={`${secondaryBtn} h-[50px] shrink-0`} disabled={c.busy || c.code.length !== 6}>
        {label}
      </button>
    </form>
  );
}

function NewPassword({ onSave, busy }: { onSave: (pw: string) => void; busy: boolean }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const err = pw && pw.length < MIN_PASSWORD ? `${MIN_PASSWORD}자 이상으로 정해 주세요` : pw2 && pw !== pw2 ? "두 비밀번호가 달라요" : null;
  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!err && pw.length >= MIN_PASSWORD && pw === pw2) onSave(pw);
      }}
    >
      <input className={input} type="password" autoComplete="new-password" placeholder={`새 비밀번호 (${MIN_PASSWORD}자 이상)`} value={pw} onChange={(e) => setPw(e.target.value)} />
      <input className={input} type="password" autoComplete="new-password" placeholder="새 비밀번호 확인" value={pw2} onChange={(e) => setPw2(e.target.value)} />
      {err && <p className="px-1 text-[13px] text-red-600">{err}</p>}
      <button className={primaryBtn} disabled={busy || Boolean(err) || pw.length < MIN_PASSWORD || pw !== pw2}>
        비밀번호 바꾸기
      </button>
    </form>
  );
}

/**
 * 비밀번호 재설정/변경.
 * - email 을 주면(로그인 상태) 자기 계정 이메일로 보낸다. 서버도 로그인 상태면 입력값 대신 계정 이메일을 쓴다.
 * - 바꾸면 모든 기기에서 로그아웃되므로 onDone 에서 로그인 화면으로 보낸다.
 */
export function PasswordResetFlow({ email: fixed, onDone }: { email?: string | null; onDone: () => void }) {
  const c = useCode("reset");
  const [email, setEmail] = useState(fixed ?? "");
  const [ticket, setTicket] = useState<string | null>(null);
  const body: Record<string, string> = fixed ? {} : { email: email.trim() };

  const save = async (password: string) => {
    c.setBusy(true);
    try {
      await api("/api/account/password", { method: "POST", json: { ticket, password } });
      onDone();
    } catch (e) {
      c.setMsg({ text: (e as Error).message, tone: "err" });
      setTicket(null);
      c.reset();
    } finally {
      c.setBusy(false);
    }
  };

  const linkFallback = async () => {
    const to = fixed ?? email.trim();
    if (!to) return;
    await sendPasswordResetEmail(auth(), to).catch(() => {});
    c.setMsg({ text: "비밀번호 재설정 링크를 메일로 보냈어요 (가입한 이메일인 경우). 메일의 링크에서 바꿀 수 있어요.", tone: "ok" });
  };

  if (ticket) {
    return (
      <div className="space-y-3">
        <Msg text="본인 확인을 마쳤어요. 새 비밀번호를 정해 주세요." tone="ok" />
        <NewPassword onSave={save} busy={c.busy} />
        <Msg text={c.msg?.tone === "err" ? c.msg.text : null} tone="err" />
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {fixed ? (
        <p className="px-1 text-[14px] text-stone-600">
          <b className="font-semibold text-stone-900">{fixed}</b>(으)로 인증번호를 보내요.
        </p>
      ) : (
        <input className={input} type="email" autoComplete="email" placeholder="가입한 이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
      )}
      <button
        type="button"
        className={c.sentTo ? `${secondaryBtn} w-full` : primaryBtn}
        disabled={c.busy || (!fixed && !email.trim())}
        onClick={() => c.send(body)}
      >
        {c.sentTo ? "인증번호 다시 받기" : "인증번호 받기"}
      </button>
      {c.sentTo && (
        <CodeInput
          c={c}
          onSubmit={async () => {
            const r = await c.verify<{ ticket: string }>(body);
            if (r?.ticket) setTicket(r.ticket);
          }}
        />
      )}
      <Msg text={c.msg?.text ?? null} tone={c.msg?.tone} />
      {c.notReady && (
        <button type="button" className="block w-full py-1 text-center text-[13px] font-semibold text-emerald-700" onClick={linkFallback}>
          대신 메일 링크로 재설정하기
        </button>
      )}
    </div>
  );
}

/** 아이디(이메일) 찾기: 알림용으로 인증해 둔 휴대폰 번호로 확인 */
export function FindIdFlow() {
  const c = useCode("find_id");
  const [phone, setPhone] = useState("");
  const [emails, setEmails] = useState<string[] | null>(null);
  const body = { phone: phone.replace(/\D/g, "") };

  if (emails) {
    return (
      <div className="space-y-2.5">
        {emails.length ? (
          <>
            <p className="px-1 text-[14px] text-stone-600">이 번호로 가입한 계정이에요.</p>
            <ul className="space-y-1.5">
              {emails.map((e) => (
                <li key={e} className="rounded-[12px] bg-stone-100 px-3 py-2.5 text-[15px] font-semibold">
                  {e}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Msg text="이 번호로 가입한 계정을 찾지 못했어요." />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <input className={input} type="tel" inputMode="numeric" autoComplete="tel" placeholder="휴대폰 번호 (- 없이)" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <p className="px-1 text-[12px] leading-relaxed text-stone-500">빈자리 알림용으로 인증해 둔 번호만 찾을 수 있어요.</p>
      <button type="button" className={c.sentTo ? `${secondaryBtn} w-full` : primaryBtn} disabled={c.busy || body.phone.length < 10} onClick={() => c.send(body)}>
        {c.sentTo ? "인증번호 다시 받기" : "인증번호 받기"}
      </button>
      {c.sentTo && (
        <CodeInput
          c={c}
          onSubmit={async () => {
            const r = await c.verify<{ emails: string[] }>(body);
            if (r) setEmails(r.emails);
          }}
        />
      )}
      <Msg text={c.msg?.text ?? null} tone={c.msg?.tone} />
    </div>
  );
}

/** 로그인 이메일(아이디) 변경: 새 이메일로 받은 인증번호로 확인 */
export function ChangeEmailFlow({ onDone }: { onDone: (email: string) => void }) {
  const c = useCode("change_email");
  const [email, setEmail] = useState("");
  const body = { newEmail: email.trim() };
  return (
    <div className="space-y-2.5">
      <input className={input} type="email" autoComplete="email" placeholder="새 이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button type="button" className={c.sentTo ? `${secondaryBtn} w-full` : primaryBtn} disabled={c.busy || !email.trim()} onClick={() => c.send(body)}>
        {c.sentTo ? "인증번호 다시 받기" : "새 이메일로 인증번호 받기"}
      </button>
      {c.sentTo && (
        <CodeInput
          c={c}
          label="변경"
          onSubmit={async () => {
            const r = await c.verify<{ email: string }>(body);
            if (r?.email) onDone(r.email);
          }}
        />
      )}
      <Msg text={c.msg?.text ?? null} tone={c.msg?.tone} />
    </div>
  );
}
