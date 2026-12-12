// 내 정보 — F0 에서는 로그인·/api/me 연결 확인용 프로필 요약 + 로그아웃 + (개발 빌드) 개발 메뉴. 전체 화면은 F5.
import { Link } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../auth/AuthProvider";
import { color, font } from "../../lib/theme";
import { profile as P } from "../../shared";
import { Card, SecondaryButton } from "../../ui";

export default function MeTab() {
  const { user, profile, signOut } = useAuth();
  const months = (profile?.children ?? []).map((c) => P.currentMonths(c));
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text style={st.h}>내 정보</Text>
        <Card style={{ padding: 16, gap: 6 }}>
          <Text style={st.name}>{user?.nickname ?? "…"}</Text>
          <Text style={st.sub}>아이 {months.length ? months.map(P.ageText).join(", ") : "정보 없음"}</Text>
          <Text style={st.sub}>관심 지역 {profile?.interestDongs.length ?? 0}곳</Text>
        </Card>
        <Card style={{ padding: 16, gap: 6 }}>
          <Text style={st.stage}>모바일 구현 예정 · F5</Text>
          <Text style={st.sub}>프로필 사진·닉네임·아이·관심 지역 · 빈자리 알림 · 알림함 · 약관·동의 · 계정·비밀번호 · 탈퇴</Text>
        </Card>
        <SecondaryButton label="로그아웃" onPress={() => void signOut()} />
        {__DEV__ && (
          <Link href="/dev" asChild>
            <Pressable style={st.dev}>
              <Text style={st.sub}>개발 메뉴 (자체 점검 · Agent Browser 합성 시험 · S1 스파이크)</Text>
            </Pressable>
          </Link>
        )}
        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}
const st = StyleSheet.create({
  h: { fontSize: font.heading, fontWeight: "800", color: color.ink, paddingHorizontal: 4, paddingTop: 8 },
  name: { fontSize: 18, fontWeight: "800", color: color.ink },
  sub: { fontSize: font.sub, color: color.sub },
  stage: { fontSize: font.sub, fontWeight: "700", color: color.primaryDark },
  dev: { padding: 12, alignItems: "center" },
});
