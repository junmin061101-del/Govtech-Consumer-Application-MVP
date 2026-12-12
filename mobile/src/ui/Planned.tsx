// 아직 모바일로 옮기지 않은 화면 (로드맵 단계 표시). 웹과 같은 제목 아래에 어떤 기능이 들어올지 적는다.
import { ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, font } from "../lib/theme";
import { Card } from ".";

export function Planned({ title, stage, items }: { title: string; stage: string; items: string[] }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={["top"]}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        <Text style={st.h}>{title}</Text>
        <Card style={{ padding: 16, gap: 8 }}>
          <Text style={st.stage}>모바일 구현 예정 · {stage}</Text>
          {items.map((i) => (
            <Text key={i} style={st.item}>
              · {i}
            </Text>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}
const st = StyleSheet.create({
  h: { fontSize: font.heading, fontWeight: "800", color: color.ink, paddingHorizontal: 4, paddingTop: 8 },
  stage: { fontSize: font.sub, fontWeight: "700", color: color.primaryDark },
  item: { fontSize: font.body, color: color.text },
});
