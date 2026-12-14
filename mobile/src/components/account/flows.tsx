// 본인 확인 → 계정 정보 변경 (웹 components/account/flows 와 같은 동작·문구). 공개 '계정 찾기'와 '내 정보 > 계정·비밀번호'가 같이 쓴다.
// 비밀번호·인증번호는 화면 상태에만 두고 저장하지 않는다.
import { FirebaseError } from "firebase/app";
import { EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, verifyBeforeUpdateEmail } from "firebase/auth";
import { useState } from "react";
import { Text, View } from "react-native";
import { api } from "../../lib/api";
import { WEB_ORIGIN } from "../../lib/config";
import { firebaseAuth } from "../../lib/firebase";
import { color } from "../../lib/theme";
import { authMessages as M } from "../../shared";
import { Input, Note, PrimaryButton, SecondaryButton } from "../../ui";

type N = { text: string; tone: "plain" | "ok" | "err" } | null;
const authMessage = (e: unknown) => M.accountErrorMessage(e instanceof FirebaseError ? e.code : "");

/** 메일을 한국어로, 링크를 누른 뒤 웹 로그인으로 (Firebase 승인 도메인) */
function koAuth() {
  const a = firebaseAuth();
  a.languageCode = "ko";
  return a;
}

export function PasswordResetFlow({ email: fixed }: { email?: string | null }) {
  const [email, setEmail] = useState(fixed ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [note, setNote] = useState<N>(null);
  const to = (fixed ?? email).trim();
  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      await sendPasswordResetEmail(koAuth(), to, { url: `${WEB_ORIGIN}/login` });
      setSent(true);
      setNote({ text: M.resetMailSentNote(to, Boolean(fixed)), tone: "ok" });
    } catch (e) {
      setNote({ text: authMessage(e), tone: "err" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 10 }}>
      {fixed ? (
        <Text style={{ fontSize: 14, color: color.sub, paddingHorizontal: 4 }}>
          <Text style={{ fontWeight: "600", color: color.ink }}>{fixed}</Text>(으)로 확인 메일을 보내요. 메일의 링크를 눌러야만 바뀌어요.
        </Text>
      ) : (
        <Input keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="가입한 이메일" value={email} onChangeText={setEmail} />
      )}
      {sent ? <SecondaryButton label="메일 다시 보내기" disabled={busy || !to} onPress={send} /> : <PrimaryButton label="재설정 메일 받기" disabled={!to} busy={busy} onPress={send} />}
      {note && <Note text={note.text} tone={note.tone} />}
    </View>
  );
}

/** 아이디(이메일) 찾기: 알림용으로 인증해 둔 휴대폰 번호로 6자리 인증번호 확인 */
export function FindIdFlow() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<N>(null);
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
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 14, color: color.sub, paddingHorizontal: 4 }}>이 번호로 가입한 계정이에요.</Text>
        {emails.map((e) => (
          <Text key={e} style={{ backgroundColor: color.inset, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontWeight: "600", color: color.ink, overflow: "hidden" }}>
            {e}
          </Text>
        ))}
      </View>
    ) : (
      <Note text="이 번호로 가입한 계정을 찾지 못했어요." />
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <Input keyboardType="number-pad" autoComplete="tel" placeholder="휴대폰 번호 (- 없이)" value={phone} onChangeText={setPhone} />
      <Text style={{ fontSize: 12, lineHeight: 18, color: color.muted, paddingHorizontal: 4 }}>빈자리 알림용으로 인증해 둔 번호만 찾을 수 있어요.</Text>
      {sentTo ? <SecondaryButton label="인증번호 다시 받기" disabled={busy || digits.length < 10} onPress={send} /> : <PrimaryButton label="인증번호 받기" disabled={digits.length < 10} busy={busy} onPress={send} />}
      {sentTo && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Input style={{ flex: 1 }} keyboardType="number-pad" autoComplete="one-time-code" placeholder="인증번호 6자리" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} />
          <SecondaryButton label="확인" disabled={busy || code.length !== 6} onPress={verify} />
        </View>
      )}
      {note && <Note text={note.text} tone={note.tone} />}
    </View>
  );
}

/**
 * 로그인 이메일(아이디) 변경 (웹과 같음): 지금 비밀번호로 재확인 → 새 이메일로 확인 메일 → 링크를 누르면 바뀐다.
 * 바뀌면 Firebase 가 예전 이메일로도 알림(되돌리기 링크 포함)을 보내고 로그인이 끊긴다.
 */
export function ChangeEmailFlow({ current }: { current: string | null }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<N>(null);
  const next = email.trim();
  const send = async () => {
    const user = firebaseAuth().currentUser;
    if (!user || !current) return;
    if (next.toLowerCase() === current.toLowerCase()) return setNote({ text: "지금 쓰는 이메일과 같아요", tone: "err" });
    setBusy(true);
    setNote(null);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(current, password));
      koAuth();
      await verifyBeforeUpdateEmail(user, next, { url: `${WEB_ORIGIN}/login` });
      setPassword("");
      setNote({ text: `${next}(으)로 확인 메일을 보냈어요. 메일의 링크를 누르면 로그인 이메일이 바뀌고, 새 이메일로 다시 로그인하면 돼요.`, tone: "ok" });
    } catch (e) {
      setNote({ text: authMessage(e), tone: "err" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 10 }}>
      <Input keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="새 이메일" value={email} onChangeText={setEmail} />
      <Input secureTextEntry autoComplete="current-password" placeholder="지금 비밀번호 (본인 확인)" value={password} onChangeText={setPassword} />
      <PrimaryButton label="새 이메일로 확인 메일 받기" disabled={!next || !password} busy={busy} onPress={send} />
      {note && <Note text={note.text} tone={note.tone} />}
    </View>
  );
}
