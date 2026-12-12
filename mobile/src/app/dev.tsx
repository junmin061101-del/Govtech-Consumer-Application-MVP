import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { selfCheck, type Check } from "../core/selfCheck";
import { SPIKE_SITES, type SpikeSite } from "../spike/externalScheme";
import { AGENT_SITES } from "../agent/sites";

export default function DevMenu() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  useEffect(() => {
    selfCheck().then(setChecks);
  }, []);

  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.label}>공유 보안 코어</Text>
      <View style={s.card}>
        {checks === null ? (
          <Text style={s.muted}>확인 중…</Text>
        ) : (
          checks.map((c, i) => (
            <View key={c.name} style={[s.row, i > 0 && s.divider]}>
              <Text style={[s.dot, { color: c.ok ? "#059669" : "#dc2626" }]}>{c.ok ? "통과" : "실패"}</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{c.name}</Text>
                <Text style={s.muted} numberOfLines={2}>
                  {c.detail}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>

      <Text style={s.label}>M1 앱 내장 Agent Browser · 합성 환경</Text>
      <View style={s.card}>
        {(Object.keys(AGENT_SITES) as (keyof typeof AGENT_SITES)[]).map((k, i) => (
          <Link key={k} href={{ pathname: "/agent-browser", params: { site: k } }} asChild>
            <Pressable style={[s.row, i > 0 && s.divider]}>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{AGENT_SITES[k].name}</Text>
                <Text style={s.muted}>합성 사이트 서버 필요: node scripts/synthetic-sites.mjs</Text>
              </View>
              <Text style={s.chev}>›</Text>
            </Pressable>
          </Link>
        ))}
      </View>

      <Text style={s.label}>S1 스파이크 · WebView 신청 흐름</Text>
      <View style={s.card}>
        {(Object.keys(SPIKE_SITES) as SpikeSite[]).map((k, i) => (
          <Link key={k} href={{ pathname: "/spike/[site]", params: { site: k } }} asChild>
            <Pressable style={[s.row, i > 0 && s.divider]}>
              <View style={{ flex: 1 }}>
                <Text style={s.title}>{SPIKE_SITES[k].name}</Text>
                <Text style={s.muted}>{SPIKE_SITES[k].url.replace(/^https:\/\//, "")}</Text>
              </View>
              <Text style={s.chev}>›</Text>
            </Pressable>
          </Link>
        ))}
      </View>
      <Text style={s.note}>
        로그인·본인인증·최종 제출은 부모님이 직접 해요. 스파이크는 바깥 인증 앱으로 나갔다 돌아왔을 때 세션이 유지되는지만 기록해요.
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 8 },
  label: { fontSize: 13, fontWeight: "600", color: "#78716c", marginTop: 12, marginLeft: 4 },
  card: { backgroundColor: "#fff", borderRadius: 16, paddingHorizontal: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#e7e5e4" },
  dot: { fontSize: 12, fontWeight: "700", width: 32 },
  title: { fontSize: 15, fontWeight: "600", color: "#1c1917" },
  muted: { fontSize: 13, color: "#78716c", marginTop: 2 },
  chev: { fontSize: 22, color: "#a8a29e" },
  note: { fontSize: 12, color: "#a8a29e", marginTop: 8, marginHorizontal: 4, lineHeight: 18 },
});
