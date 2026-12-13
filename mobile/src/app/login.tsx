// 로그인·회원가입 (웹 app/login 과 같은 화면 구성·문구, 같은 Firebase 계정).
// 로그인되면 이동은 AuthProvider 의 가입 가드가 맡는다 (가입 전이면 /signup).
import { FirebaseError } from "firebase/app";
import { createUserWithEmailAndPassword, sendEmailVerification, signInWithCustomToken, signInWithEmailAndPassword } from "firebase/auth";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { api } from "../lib/api";
import { openWeb } from "../lib/openWeb";
import { USE_EMULATORS } from "../lib/config";
import { firebaseAuth } from "../lib/firebase";
import { color, radius, shadow } from "../lib/theme";
import { authMessages } from "../shared";
import { Card, Input, PrimaryButton } from "../ui";

const authMessage = (e: unknown) => authMessages.authErrorMessage(e instanceof FirebaseError ? e.code : "");

export default function Login() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const submit = async () => {
    setMsg(null);
    if (mode === "signup" && password.length < authMessages.MIN_PASSWORD) return setMsg(`비밀번호는 ${authMessages.MIN_PASSWORD}자 이상으로 정해 주세요`);
    setBusy(true);
    try {
      if (mode === "signin") await signInWithEmailAndPassword(firebaseAuth(), email.trim(), password);
      else {
        const cred = await createUserWithEmailAndPassword(firebaseAuth(), email.trim(), password);
        await sendEmailVerification(cred.user).catch(() => {}); // 이메일 확인은 권장 (가입을 막지 않는다)
      }
    } catch (err) {
      setMsg(authMessage(err));
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 12 }}>
            <View style={st.logo}>
              <Text style={st.logoText}>C</Text>
            </View>
            <Text style={st.h1}>{"우리 아이 맡길 곳,\nCareOS 돌봄지도"}</Text>
            <Text style={st.lead}>아이 나이와 필요한 시간에 실제로 갈 수 있는 시설을 찾고, 자리가 나면 알려 드려요.</Text>
          </View>

          <Card style={{ padding: 20, gap: 16, borderRadius: 22 }}>
            <View style={st.seg} accessibilityRole="tablist">
              {(
                [
                  ["signin", "로그인"],
                  ["signup", "처음이에요 (회원가입)"],
                ] as const
              ).map(([m, label]) => (
                <Pressable key={m} accessibilityRole="tab" accessibilityState={{ selected: mode === m }} onPress={() => setMode(m)} style={[st.segBtn, mode === m && st.segOn]}>
                  <Text style={[st.segText, mode === m && { color: color.ink }]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ gap: 10 }}>
              <Input placeholder="이메일" autoCapitalize="none" autoComplete="email" keyboardType="email-address" value={email} onChangeText={setEmail} />
              <Input
                placeholder={mode === "signin" ? "비밀번호" : `비밀번호 (${authMessages.MIN_PASSWORD}자 이상)`}
                secureTextEntry
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChangeText={setPassword}
              />
              {msg && (
                <Text style={st.msg} accessibilityRole="alert">
                  {msg}
                </Text>
              )}
              <PrimaryButton label={mode === "signin" ? "로그인" : "이메일로 가입하기"} onPress={submit} busy={busy} disabled={!email || !password} />
            </View>
            {mode === "signin" && (
              <Pressable accessibilityRole="link" onPress={() => router.push("/find-account")}>
                <Text style={st.forgot}>아이디·비밀번호를 잊었어요</Text>
              </Pressable>
            )}
          </Card>

          <Text style={st.foot}>
            만 14세 이상 보호자를 위한 서비스예요. 가입하면{" "}
            <Text style={{ textDecorationLine: "underline" }} onPress={() => void openWeb("/terms")}>
              이용약관
            </Text>
            과{" "}
            <Text style={{ textDecorationLine: "underline" }} onPress={() => void openWeb("/privacy")}>
              개인정보 처리방침
            </Text>
            을 확인하고 동의하는 단계로 이어져요.
          </Text>
          {USE_EMULATORS && <DevLogin />}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** 개발용 로그인 (에뮬레이터 전용 — 서버도 에뮬레이터에서만 받아 준다) */
function DevLogin() {
  const [name, setName] = useState("parent1");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <View style={st.dev}>
      <Text style={st.devTitle}>개발용 로그인 (에뮬레이터 전용)</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Input style={{ flex: 1 }} value={name} onChangeText={setName} placeholder="아이디 (예: parent1, admin)" autoCapitalize="none" />
        <Pressable
          style={st.devBtn}
          onPress={async () => {
            try {
              const r = await api<{ token: string }>("/api/auth/dev", { method: "POST", json: { name } });
              await signInWithCustomToken(firebaseAuth(), r.token);
            } catch (e) {
              setMsg((e as Error).message);
            }
          }}
        >
          <Text style={{ fontWeight: "700", color: color.ink }}>로그인</Text>
        </Pressable>
      </View>
      {msg && <Text style={st.msg}>{msg}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: "center", padding: 20, gap: 24 },
  logo: { width: 56, height: 56, borderRadius: 18, backgroundColor: color.primary, alignItems: "center", justifyContent: "center", ...shadow.card },
  logoText: { color: "#fff", fontSize: 24, fontWeight: "800" },
  h1: { fontSize: 28, fontWeight: "800", color: color.ink, letterSpacing: -1, lineHeight: 34 },
  lead: { fontSize: 15, lineHeight: 22, color: color.muted },
  seg: { flexDirection: "row", gap: 4, backgroundColor: color.inset, borderRadius: radius.inset, padding: 4 },
  segBtn: { flex: 1, height: 40, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: "#fff", ...shadow.card },
  segText: { fontSize: 14, fontWeight: "600", color: color.muted },
  msg: { borderRadius: 12, backgroundColor: color.inset, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13, color: color.text },
  foot: { textAlign: "center", fontSize: 12, lineHeight: 18, color: color.faint },
  forgot: { textAlign: "center", fontSize: 13, fontWeight: "600", color: color.muted },
  dev: { gap: 8, borderRadius: 16, borderWidth: 1, borderStyle: "dashed", borderColor: "#d6d3d1", padding: 16 },
  devTitle: { fontSize: 12, fontWeight: "600", color: color.sub },
  devBtn: { height: 50, paddingHorizontal: 16, borderRadius: radius.inset, backgroundColor: color.inset, alignItems: "center", justifyContent: "center" },
});
