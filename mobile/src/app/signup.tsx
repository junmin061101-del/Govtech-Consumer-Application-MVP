// 회원가입 — 웹 app/signup 과 같은 단계(약관 동의·아이 연령·관심 지역·휴대폰 인증(선택))·문구·검사, 같은 /api/signup.
import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../auth/AuthProvider";
import { ChildAgesInput } from "../components/ChildAgesInput";
import { DongPicker } from "../components/DongPicker";
import { PhoneVerify } from "../components/PhoneVerify";
import { api } from "../lib/api";
import { openWeb } from "../lib/openWeb";
import { color, font } from "../lib/theme";
import { childAges as CA, consents as C, profile as P } from "../shared";
import { Card, CheckRow, PrimaryButton } from "../ui";

export default function Signup() {
  const { refresh } = useAuth();
  const [consents, setConsents] = useState<Record<C.ConsentKey, boolean>>(C.EMPTY_CONSENTS);
  const [children, setChildren] = useState<CA.ChildDraft[]>([{ unit: "years", value: 0 }]);
  const [dongs, setDongs] = useState<string[]>([]);
  const [phoneOk, setPhoneOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const allRequired = consents.terms && consents.privacy && consents.age14;
  const allOn = allRequired && consents.notify && consents.aiLog;
  const done = [allRequired, children.length > 0, dongs.length > 0].filter(Boolean).length;
  const blocker = C.signupBlocker(consents, dongs.length);
  const toggleAll = () => {
    const on = !allOn;
    setConsents({ terms: on, privacy: on, age14: on, notify: on, aiLog: on });
  };

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/signup", { method: "POST", json: { consents, children: children.map((c) => ({ months: CA.toMonths(c) })), interestDongs: dongs, usePhone: phoneOk } });
      // 가입 완료 표시가 담긴 로그인 토큰을 새로 받으면 가입 가드가 지도로 보낸다
      await refresh(true);
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={["top", "bottom"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
          <Text style={st.h}>회원가입</Text>
          {/* 진행률: 필수 단계(약관·아이 연령·관심 지역) */}
          <View style={{ gap: 6, paddingHorizontal: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={st.progLabel}>가입까지</Text>
              <Text style={st.progNum}>{done}/3</Text>
            </View>
            <View style={st.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 3, now: done }}>
              <View style={[st.fill, { width: `${(done / 3) * 100}%` }]} />
            </View>
          </View>

          <Card style={st.card}>
            <Step n={1} ok={allRequired} label="약관 동의" />
            <Pressable accessibilityRole="button" onPress={toggleAll} style={[st.all, allOn && { backgroundColor: color.ink }]}>
              <View style={[st.allDot, allOn && { borderColor: "#fff" }]}>{allOn && <Text style={{ color: "#fff", fontSize: 11 }}>✓</Text>}</View>
              <Text style={[st.allText, allOn && { color: "#fff" }]}>전체 동의 (선택 항목 포함)</Text>
            </Pressable>
            <View style={{ gap: 10, paddingHorizontal: 4 }}>
              {C.SIGNUP_CONSENTS.map((c) => (
                <CheckRow key={c.key} checked={consents[c.key]} onToggle={() => setConsents((s) => ({ ...s, [c.key]: !s[c.key] }))}>
                  <Text style={st.consent}>
                    <Text style={{ color: c.required ? color.primaryDark : color.muted }}>[{c.required ? "필수" : "선택"}]</Text> {c.before}
                    {c.link && (
                      <Text style={{ textDecorationLine: "underline" }} onPress={() => void openWeb(c.link!.href)}>
                        {c.link.text}
                      </Text>
                    )}
                    {c.after}
                  </Text>
                </CheckRow>
              ))}
            </View>
            <Text style={st.notice}>{C.SIGNUP_STATS_NOTICE}</Text>
          </Card>

          <Card style={st.card}>
            <Step n={2} ok={children.length > 0} label="아이 연령" />
            <Text style={st.help}>이름·생년월일·사진은 받지 않아요. 연령으로 이용 가능한 시설을 골라 드려요.</Text>
            <ChildAgesInput value={children} onChange={setChildren} />
          </Card>

          <Card style={st.card}>
            <Step n={3} ok={dongs.length > 0} label={`관심 지역 (행정동 1~${P.MAX_INTEREST_DONGS}개)`} />
            <Text style={st.help}>집·직장 근처 동을 고르면 지도와 게시판이 이 동부터 보여요.</Text>
            <DongPicker value={dongs} onChange={setDongs} max={P.MAX_INTEREST_DONGS} />
          </Card>

          <Card style={st.card}>
            <Step n={4} ok={phoneOk} label="휴대폰 인증 (선택)" />
            <Text style={st.help}>
              빈자리 알림톡을 받을 번호예요. 알림 외 용도로 쓰지 않아요. 인증하지 않아도 가입할 수 있고, 그동안 알림은 앱 알림함으로 받아요. 나중에 내 정보에서 인증할 수 있어요.
            </Text>
            <PhoneVerify onVerified={() => setPhoneOk(true)} />
          </Card>
        </ScrollView>
        <View style={st.foot}>
          {msg && (
            <Text style={{ fontSize: 13, color: color.danger }} accessibilityRole="alert">
              {msg}
            </Text>
          )}
          {blocker && <Text style={{ fontSize: 13, fontWeight: "600", color: color.warn }}>{blocker}</Text>}
          <PrimaryButton label="가입하고 시작하기" disabled={Boolean(blocker)} busy={busy} onPress={submit} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** 단계 제목: 28px 번호(완료면 ✓) + 이름 */
function Step({ n, ok, label }: { n: number; ok: boolean; label: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <View style={[st.stepN, ok && { backgroundColor: color.primary }]}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: ok ? "#fff" : color.muted }}>{ok ? "✓" : n}</Text>
      </View>
      <Text style={{ fontSize: font.title, fontWeight: "700", color: color.ink }}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  h: { fontSize: font.heading, fontWeight: "800", color: color.ink, paddingHorizontal: 4, paddingTop: 8 },
  progLabel: { fontSize: 13, fontWeight: "600", color: color.muted },
  progNum: { fontSize: 13, fontWeight: "600", color: color.primaryDark },
  bar: { height: 8, borderRadius: 99, backgroundColor: color.line, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 99, backgroundColor: color.primary },
  card: { padding: 20, gap: 14 },
  all: { height: 50, borderRadius: 14, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: color.inset },
  allDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: color.ink, alignItems: "center", justifyContent: "center" },
  allText: { fontSize: 15, fontWeight: "700", color: color.ink },
  consent: { fontSize: 14, lineHeight: 20, color: color.ink },
  notice: { backgroundColor: color.inset, borderRadius: 14, padding: 14, fontSize: 12, lineHeight: 18, color: color.sub, overflow: "hidden" },
  help: { fontSize: 13, lineHeight: 19, color: color.muted },
  stepN: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.inset, alignItems: "center", justifyContent: "center" },
  foot: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: color.surface },
});
