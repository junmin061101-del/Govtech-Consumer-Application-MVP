// 지도 홈 목록 위 한 줄: 우리 가족 맞춤 혜택 요약 — 웹 components/HomeBenefits 와 같은 /api/benefits·문구. 누르면 혜택 탭, 혜택 이름은 AI 상담으로.
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { useOnceAnswers } from "../lib/onceAnswers";
import { color, shadow } from "../lib/theme";
import { benefits as BN } from "../shared";

export const toAgent = (t: BN.AgentTopic) => router.push({ pathname: "/agent", params: Object.fromEntries(new URLSearchParams(BN.agentHref(t).split("?")[1])) });

export function HomeBenefits() {
  const answers = useOnceAnswers();
  const [data, setData] = useState<BN.BenefitsResponse | null>(null);
  useEffect(() => {
    api<BN.BenefitsResponse>("/api/benefits", { headers: BN.onceAnswersHeaders(answers) })
      .then(setData)
      .catch(() => setData(null)); // 홈에서는 조용히 숨긴다 (혜택 탭에서 오류 안내)
  }, [answers]);
  if (!data || data.items.length === 0) return null;
  const top = data.items.filter((i) => i.status === "ELIGIBLE").slice(0, 2);
  const asks = (data.familyQuestions ?? []).reduce((n, q) => n + q.count, 0);
  return (
    <View accessibilityLabel="우리 가족 맞춤 혜택" style={st.box}>
      <Pressable accessibilityRole="link" onPress={() => router.push("/benefits")} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={st.h}>우리 가족 맞춤 혜택</Text>
        <Text style={st.count}>
          신청 가능 {data.counts.eligible} · 확인 필요 {data.counts.check}
        </Text>
      </Pressable>
      {top.map((b) => (
        <Text key={b.id} accessibilityRole="link" numberOfLines={1} onPress={() => toAgent({ targetType: "benefit", targetId: b.id, name: b.name, action: "apply" })} style={st.item}>
          {b.name}
        </Text>
      ))}
      {asks > 0 && (
        <Text accessibilityRole="link" onPress={() => router.push("/benefits")} style={st.asks}>
          가족 정보 몇 가지를 알려 주면 &apos;확인 필요&apos;가 줄어요 →
        </Text>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  box: { marginHorizontal: 12, marginTop: 8, borderRadius: 18, backgroundColor: "#fff", padding: 14, ...shadow.card },
  h: { flex: 1, fontSize: 14, fontWeight: "700", color: color.ink },
  count: { fontSize: 12, fontWeight: "600", color: color.primaryDark },
  item: { marginTop: 6, fontSize: 13, color: color.text },
  asks: { marginTop: 6, fontSize: 12, color: color.muted },
});
