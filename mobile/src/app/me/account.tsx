// 내 정보 > 계정·비밀번호 (웹 app/me/account): 로그인 아이디 · 비밀번호 바꾸기(재설정 메일) · 로그인 이메일 바꾸기(재확인 + 확인 메일)
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ChangeEmailFlow, PasswordResetFlow } from "../../components/account/flows";
import { firebaseAuth } from "../../lib/firebase";
import { color, radius, shadow } from "../../lib/theme";
import { PageShell } from "../../ui/PageShell";

export default function MeAccount() {
  const email = firebaseAuth().currentUser?.email ?? null;
  const [open, setOpen] = useState<"pw" | "email" | null>(null);
  const toggle = (k: "pw" | "email") => setOpen((o) => (o === k ? null : k));
  return (
    <PageShell title="계정·비밀번호" back>
      <Text style={st.sect}>로그인 아이디</Text>
      <View style={[st.card, { padding: 20 }]}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: color.ink }}>{email ?? "이메일 정보를 불러오는 중"}</Text>
      </View>
      <Text style={st.sect}>변경</Text>
      <View style={st.card}>
        {(
          [
            ["pw", "비밀번호 바꾸기"],
            ["email", "로그인 이메일 바꾸기"],
          ] as const
        ).map(([k, label], i) => (
          <View key={k} style={[{ padding: 20 }, i > 0 && { borderTopWidth: 1, borderTopColor: color.inset }]}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === k }} onPress={() => toggle(k)} style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 15, fontWeight: "600", color: color.ink }}>{label}</Text>
              <Text style={{ color: color.faint }}>{open === k ? "−" : "+"}</Text>
            </Pressable>
            {open === k && <View style={{ paddingTop: 16 }}>{k === "pw" ? <PasswordResetFlow email={email} /> : <ChangeEmailFlow current={email} />}</View>}
          </View>
        ))}
      </View>
      <Text style={{ paddingHorizontal: 8, paddingTop: 12, fontSize: 12, lineHeight: 18, color: color.faint }}>
        확인 메일의 링크를 눌러야만 바뀌어요. 바꾸면 다른 기기의 로그인은 끊겨요. 비밀번호는 저장하지 않아요.
      </Text>
    </PageShell>
  );
}

const st = StyleSheet.create({
  sect: { paddingHorizontal: 4, paddingTop: 20, paddingBottom: 0, fontSize: 13, fontWeight: "700", color: color.muted },
  card: { backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
});
