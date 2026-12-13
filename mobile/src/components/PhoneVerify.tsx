// 휴대폰 번호 인증 (알림톡용, 선택) — 웹 components/PhoneVerify 와 같은 API·문구. 번호는 서버 인증 기록에만 남는다.
import { useState } from "react";
import { Text, View } from "react-native";
import { api } from "../lib/api";
import { color } from "../lib/theme";
import { Input, SecondaryButton } from "../ui";

export function PhoneVerify({ onVerified }: { onVerified: () => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ devCode?: string }>("/api/phone/send", { method: "POST", json: { phone } });
      setSent(true);
      setMsg(r.devCode ? `개발 환경 인증번호: ${r.devCode}` : "인증번호를 보냈어요");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/phone/verify", { method: "POST", json: { code } });
      setDone(true);
      setMsg("인증됐어요");
      onVerified();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (done) return <Text style={{ fontSize: 14, fontWeight: "600", color: color.primaryDark }}>휴대폰 인증 완료</Text>;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Input style={{ flex: 1 }} keyboardType="phone-pad" autoComplete="tel" placeholder="010-0000-0000" value={phone} onChangeText={setPhone} />
        <SecondaryButton label={sent ? "다시 받기" : "인증번호 받기"} disabled={busy || phone.length < 10} onPress={send} />
      </View>
      {sent && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Input style={{ flex: 1 }} keyboardType="number-pad" autoComplete="one-time-code" placeholder="인증번호 6자리" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} />
          <SecondaryButton label="확인" disabled={busy || code.length !== 6} onPress={verify} />
        </View>
      )}
      {msg && (
        <Text style={{ fontSize: 12, color: color.sub }} accessibilityRole="alert">
          {msg}
        </Text>
      )}
    </View>
  );
}
