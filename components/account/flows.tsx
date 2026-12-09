"use client";

// 본인 확인 → 계정 정보 변경. 공개 '계정 찾기' 화면과 '내 정보 > 계정·비밀번호' 화면이 같이 쓴다.
// - 비밀번호 재설정·로그인 이메일 변경: Firebase Auth 기본 메일(noreply@<프로젝트>.firebaseapp.com)로 인증 링크를 보낸다.
//   링크를 눌러야만 바뀌므로 메일함 소유가 곧 본인 확인이다. 별도 발송 사업자·비용이 없다.
// - 아이디 찾기: 알림용으로 인증해 둔 휴대폰으로 6자리 인증번호 (문자 사업자 연결 전에는 에뮬레이터 전용).
// 비밀번호·인증번호는 화면 상태에만 두고 저장하지 않는다.
import { FirebaseError } from "firebase/app";
import { EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, verifyBeforeUpdateEmail } from "firebase/auth";
import { useState } from "react";
import { auth } from "@/lib/firebase";
import { api, input, primaryBtn, secondaryBtn } from "@/lib/ui";

type Tone = "plain" | "ok" | "err";
type Note = { text: string; tone: Tone } | null;

function Msg({ note }: { note: Note }) {
  if (!note) return null;
  const c = note.tone === "ok" ? "bg-emerald-50 text-emerald-800" : note.tone === "err" ? "bg-red-50 text-red-700" : "bg-stone-100 text-stone-700";
  return (
    <p className={`rounded-[12px] px-3 py-2.5 text-[13px] leading-relaxed ${c}`} role="status">
      {note.text}
    </p>
  );
}

function authMessage(e: unknown): string {
  switch (e instanceof FirebaseError ? e.code : "") {
    case "auth/invalid-email":
    case "auth/missing-email":
      return "이메일 주소를 확인해 주세요";
    case "auth/invalid-credential":
    case "auth/wrong-password":
      return "지금 비밀번호가 맞지 않아요";
    case "auth/email-already-in-use":
      return "이미 가입한 이메일이에요";
    case "auth/requires-recent-login":
      return "보안을 위해 지금 비밀번호를 다시 입력해 주세요";
    case "auth/too-many-requests":
      return "시도가 너무 많았어요. 잠시 후 다시 시도해 주세요";
    case "auth/network-request-failed":
      return "네트워크 연결을 확인해 주세요";
    default:
      return "잠시 후 다시 시도해 주세요";
  }
}

/** 메일 링크를 누른 뒤 돌아올 주소 (Firebase 승인 도메인이어야 한다) */
const continueTo = () => ({ url: `${window.location.origin}/login` });

/** 메일을 한국어 템플릿으로 보낸다 */
function koAuth() {
  const a = auth();
  a.languageCode = "ko";
  return a;
}

/**
 * 비밀번호 재설정 메일 보내기.
 * email 을 주면(로그인 상태) 그 주소로 고정한다. 링크에서 새 비밀번호를 정하면 다른 기기 로그인은 끊긴다.
 */
export function PasswordResetFlow({ email: fixed }: { email?: string | null }) {
  const [email, setEmail] = useState(fixed ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const to = (fixed ?? email).trim();

  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      await sendPasswordResetEmail(koAuth(), to, continueTo());
      setSent(true);
      setNote({
        text: `${to}(으)로 비밀번호 재설정 메일을 보냈어요${fixed ? "" : " (가입한 이메일인 경우)"}. 메일의 링크에서 새 비밀번호를 정해 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.`,
        tone: "ok",
      });
    } catch (e) {
      setNote({ text: authMessage(e), tone: "err" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2.5">
      {fixed ? (
        <p className="px-1 text-[14px] text-stone-600">
          <b className="font-semibold text-stone-900">{fixed}</b>(으)로 확인 메일을 보내요. 메일의 링크를 눌러야만 바뀌어요.
        </p>
      ) : (
        <input className={input} type="email" autoComplete="email" placeholder="가입한 이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
      )}
      <button type="button" className={sent ? `${secondaryBtn} w-full` : primaryBtn} disabled={busy || !to} onClick={send}>
        {sent ? "메일 다시 보내기" : "재설정 메일 받기"}
      </button>
      <Msg note={note} />
    </div>
  );
}

/** 아이디(이메일) 찾기: 알림용으로 인증해 둔 휴대폰 번호로 6자리 인증번호 확인 */
export function FindIdFlow() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [emails, setEmails] = useState<string[] | null>(null);
  const digits = phone.replace(/\D/g, "");

  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ to: string; devCode?: string }>("/api/account/find-id/send", { method: "POST", json: { phone: digits } });
      setSentTo(r.to);
      setCode("");
      setNote({ text: `${r.to}(으)로 인증번호를 보냈어요. 10분 안에 입력해 주세요.${r.devCode ? ` (개발용: ${r.devCode})` : ""}`, tone: "ok" });
    } catch (e) {
      setNote({ text: (e as Error).message, tone: "err" });
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setNote(null);
    try {
      setEmails((await api<{ emails: string[] }>("/api/account/find-id/verify", { method: "POST", json: { phone: digits, code } })).emails);
    } catch (e) {
      setNote({ text: (e as Error).message, tone: "err" });
    } finally {
      setBusy(false);
    }
  };

  if (emails) {
    return emails.length ? (
      <div className="space-y-2">
        <p className="px-1 text-[14px] text-stone-600">이 번호로 가입한 계정이에요.</p>
        <ul className="space-y-1.5">
          {emails.map((e) => (
            <li key={e} className="rounded-[12px] bg-stone-100 px-3 py-2.5 text-[15px] font-semibold">
              {e}
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <Msg note={{ text: "이 번호로 가입한 계정을 찾지 못했어요.", tone: "plain" }} />
    );
  }

  return (
    <div className="space-y-2.5">
      <input className={input} type="tel" inputMode="numeric" autoComplete="tel" placeholder="휴대폰 번호 (- 없이)" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <p className="px-1 text-[12px] leading-relaxed text-stone-500">빈자리 알림용으로 인증해 둔 번호만 찾을 수 있어요.</p>
      <button type="button" className={sentTo ? `${secondaryBtn} w-full` : primaryBtn} disabled={busy || digits.length < 10} onClick={send}>
        {sentTo ? "인증번호 다시 받기" : "인증번호 받기"}
      </button>
      {sentTo && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <input
            className={`${input} tracking-[0.3em]`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="인증번호 6자리"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          <button className={`${secondaryBtn} h-[50px] shrink-0`} disabled={busy || code.length !== 6}>
            확인
          </button>
        </form>
      )}
      <Msg note={note} />
    </div>
  );
}

/**
 * 로그인 이메일(아이디) 변경: 지금 비밀번호로 재확인 → 새 이메일로 확인 메일 → 링크를 누르면 바뀐다.
 * 바뀌면 Firebase 가 예전 이메일로도 알림(되돌리기 링크 포함)을 보내고 로그인이 끊긴다.
 */
export function ChangeEmailFlow({ current }: { current: string | null }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const next = email.trim();

  const send = async () => {
    const user = auth().currentUser;
    if (!user || !current) return;
    if (next.toLowerCase() === current.toLowerCase()) return setNote({ text: "지금 쓰는 이메일과 같아요", tone: "err" });
    setBusy(true);
    setNote(null);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(current, password));
      koAuth();
      await verifyBeforeUpdateEmail(user, next, continueTo());
      setPassword("");
      setNote({
        text: `${next}(으)로 확인 메일을 보냈어요. 메일의 링크를 누르면 로그인 이메일이 바뀌고, 새 이메일로 다시 로그인하면 돼요.`,
        tone: "ok",
      });
    } catch (e) {
      setNote({ text: authMessage(e), tone: "err" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <input className={input} type="email" autoComplete="email" placeholder="새 이메일" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input
        className={input}
        type="password"
        autoComplete="current-password"
        placeholder="지금 비밀번호 (본인 확인)"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <button className={primaryBtn} disabled={busy || !next || !password}>
        새 이메일로 확인 메일 받기
      </button>
      <Msg note={note} />
    </form>
  );
}
