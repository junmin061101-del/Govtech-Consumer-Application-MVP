// 계정 찾기 — 웹 app/find-account 와 같은 두 탭(비밀번호 재설정·아이디 찾기)·문구.
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FindIdFlow, PasswordResetFlow } from "../components/account/flows";
import { color, font, radius, shadow } from "../lib/theme";
import { authMessages as M } from "../shared";
import { Card } from "../ui";

const TABS = [
  ["pw", "비밀번호 재설정"],
  ["id", "아이디(이메일) 찾기"],
] as const;

export default function FindAccount() {
  const [tab, setTab] = useState<"pw" | "id">("pw");
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => (router.canGoBack() ? router.back() : router.replace("/login"))} style={{ padding: 6 }}>
            <Text style={{ fontSize: 22, color: color.ink }}>‹</Text>
          </Pressable>
          <Text style={st.h}>계정 찾기</Text>
        </View>
        <Card style={{ padding: 20, gap: 16 }}>
          <View style={st.seg} accessibilityRole="tablist">
            {TABS.map(([t, label]) => (
              <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => setTab(t)} style={[st.segBtn, tab === t && st.segOn]}>
                <Text style={[st.segText, tab === t && { color: color.ink }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {tab === "pw" ? <PasswordResetFlow /> : <FindIdFlow />}
        </Card>
        <Text style={st.foot}>{M.FIND_ACCOUNT_FOOTNOTE}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
const st = StyleSheet.create({
  h: { fontSize: font.heading, fontWeight: "800", color: color.ink },
  seg: { flexDirection: "row", gap: 4, backgroundColor: color.inset, borderRadius: radius.inset, padding: 4 },
  segBtn: { flex: 1, height: 40, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  segOn: { backgroundColor: "#fff", ...shadow.card },
  segText: { fontSize: 14, fontWeight: "600", color: color.muted },
  foot: { paddingHorizontal: 8, fontSize: 12, lineHeight: 18, color: color.faint },
});
