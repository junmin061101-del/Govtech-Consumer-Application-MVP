// 내 정보 — 웹 app/me 와 같은 구성: 프로필 카드 → (AI 상담 바로가기) → 메뉴(각자 작은 화면) → 로그아웃·게시판 관리 → 탈퇴.
// PC 확장 프로그램 안내는 PC 전용이라 앱에서는 숨긴다.
import { router, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "../../ui/icons";
import { useAuth } from "../../auth/AuthProvider";
import { ProfileCard } from "../../components/me/ProfileCard";
import { Withdraw } from "../../components/me/sections";
import { APP_VERSION, useAppUpdate } from "../../lib/appUpdate";
import { openWeb } from "../../lib/openWeb";
import { color, radius, shadow } from "../../lib/theme";
import { SecondaryButton } from "../../ui";
import { PageShell } from "../../ui/PageShell";

export default function MeTab() {
  const { user, profile, flags, signOut, loading } = useAuth();
  const update = useAppUpdate();
  if (loading || !profile) {
    return (
      <PageShell title="내 정보">
        <Text style={{ color: color.muted }}>불러오는 중…</Text>
      </PageShell>
    );
  }
  const menu: { href: Href; label: string }[] = [
    { href: "/me/profile", label: "아이·관심 지역·알림 설정" },
    ...(flags.vacancy ? [{ href: "/me/alerts" as Href, label: "빈자리 알림" }] : []),
    { href: "/me/inbox", label: "알림함" },
    // 앱에만 있는 설정 (푸시)
    { href: "/me/push", label: "앱 알림" },
    { href: "/me/account", label: "계정·비밀번호" },
    { href: "/me/consents", label: "약관·동의" },
  ];
  return (
    <PageShell title="내 정보">
      <ProfileCard />
      {flags.agent && (
        <Pressable accessibilityRole="link" onPress={() => router.push("/agent")} style={st.agent}>
          <View style={st.agentIcon}>
            <Icon name="chat" tint={color.primaryDark} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: color.ink }}>신청이 막히면 AI 상담</Text>
            <Text numberOfLines={1} style={{ marginTop: 2, fontSize: 13, color: color.muted }}>
              혜택 찾기 · 신청 준비 · 어린이집 메일
            </Text>
          </View>
          <Text style={{ color: "#d6d3d1" }}>›</Text>
        </Pressable>
      )}
      <View accessibilityLabel="내 정보 메뉴" style={st.menu}>
        {menu.map((m, i) => (
          <Pressable key={m.label} accessibilityRole="link" onPress={() => router.push(m.href)} style={[st.row, i > 0 && { borderTopWidth: 1, borderTopColor: color.inset }]}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: "#292524" }}>{m.label}</Text>
            <Text style={{ color: "#d6d3d1" }}>›</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <SecondaryButton label="로그아웃" onPress={() => void signOut()} />
        </View>
        {user?.isAdmin && (
          <View style={{ flex: 1 }}>
            {/* 게시판 관리는 관리자 웹 화면 (B) */}
            <SecondaryButton label="게시판 관리" onPress={() => void openWeb("/admin/community")} />
          </View>
        )}
      </View>
      <Withdraw />
      <Text style={{ textAlign: "center", fontSize: 12, color: color.faint }}>
        CareOS 앱 {APP_VERSION}
        {update === "available" ? " · 새 버전이 있어요. 스토어에서 업데이트해 주세요" : ""}
      </Text>
      {__DEV__ && (
        <Pressable style={{ padding: 12, alignItems: "center" }} onPress={() => router.push("/dev")}>
          <Text style={{ fontSize: 13, color: color.sub }}>개발 메뉴 (자체 점검 · Agent Browser 합성 시험 · S1 스파이크)</Text>
        </Pressable>
      )}
    </PageShell>
  );
}

const st = StyleSheet.create({
  agent: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.card, backgroundColor: "#fff", paddingHorizontal: 16, paddingVertical: 14, ...shadow.card },
  agentIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: color.primarySoft, alignItems: "center", justifyContent: "center" },
  menu: { borderRadius: radius.card, backgroundColor: "#fff", paddingHorizontal: 20, ...shadow.card },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 14 },
});
