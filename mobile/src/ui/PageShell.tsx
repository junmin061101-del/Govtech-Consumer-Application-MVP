// 탭 화면 틀 — 웹 components/PageShell 과 같은 모양: 위쪽 제목(탭이면 24 굵게, 하위 화면이면 ← + 17), 바탕 stone-100, 내용 간격 12.
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color } from "../lib/theme";

export function PageShell({ title, back = false, action, children, onRefresh, refreshing = false }: { title: string; back?: boolean; action?: ReactNode; children: ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={["top"]}>
      <View style={st.bar}>
        {back ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} style={st.back}>
              <Text style={{ fontSize: 20, color: color.text }}>←</Text>
            </Pressable>
            <Text numberOfLines={1} style={st.sub}>
              {title}
            </Text>
          </>
        ) : (
          <Text numberOfLines={1} style={st.title}>
            {title}
          </Text>
        )}
        {action}
      </View>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, paddingTop: 8, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  bar: { height: 52, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 16 },
  back: { marginLeft: -8, width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 24, fontWeight: "800", letterSpacing: -0.8, color: color.ink },
  sub: { flex: 1, fontSize: 17, fontWeight: "700", color: color.ink },
});
