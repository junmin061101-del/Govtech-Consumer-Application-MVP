// AI 답변 표시 — 웹 AgentChat 의 Rich·Inline·SourceChips 와 같은 해석(lib/agentChat richLines·inlineTokens·sourceLinks).
import { Pressable, StyleSheet, Text, View } from "react-native";
import { IconText } from "../../ui/icons";
import { openWeb } from "../../lib/openWeb";
import { color } from "../../lib/theme";
import { agentChat as AC } from "../../shared";

function Inline({ text }: { text: string }) {
  return (
    <>
      {AC.inlineTokens(text).map((t, i) =>
        t.kind === "bold" ? (
          <Text key={i} style={{ fontWeight: "700" }}>
            {t.text}
          </Text>
        ) : t.kind === "link" ? (
          <Text key={i} accessibilityRole="link" onPress={() => openWeb(t.url)} style={{ color: color.primaryDark, textDecorationLine: "underline" }}>
            {t.text}
          </Text>
        ) : (
          <Text key={i}>{t.text}</Text>
        ),
      )}
    </>
  );
}

export function Rich({ text }: { text: string }) {
  return (
    <View style={{ gap: 4 }}>
      {AC.richLines(text).map((l, i) =>
        l.kind === "blank" ? (
          <View key={i} style={{ height: 4 }} />
        ) : l.kind === "rule" ? (
          <View key={i} style={{ height: 1, backgroundColor: color.line, marginVertical: 8 }} />
        ) : (
          <Text key={i} selectable style={[st.p, l.kind === "heading" && { fontWeight: "700", paddingTop: 4 }, l.kind === "bullet" && { paddingLeft: l.indent ? 24 : 12 }, l.kind === "para" && l.indent && { paddingLeft: 24 }]}>
            {l.kind === "bullet" ? "· " : ""}
            <Inline text={l.text} />
          </Text>
        ),
      )}
    </View>
  );
}

/** 답변 속 출처 링크를 아래에 칩으로 */
export function SourceChips({ text }: { text: string }) {
  const links = AC.sourceLinks(text);
  if (!links.length) return null;
  return (
    <View style={st.chips}>
      {links.map(([url, label]) => (
        <Pressable key={url} accessibilityRole="link" onPress={() => openWeb(url)} style={st.chip}>
          <IconText icon="link" size={12} gap={4} tint={color.text} numberOfLines={1} textStyle={st.chipText}>
            {label}
          </IconText>
        </Pressable>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  p: { fontSize: 15, lineHeight: 23, color: color.ink },
  chips: { marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 6, borderTopWidth: 1, borderTopColor: color.inset, paddingTop: 10 },
  chip: { height: 28, maxWidth: "100%", borderRadius: 999, backgroundColor: color.inset, paddingHorizontal: 10, justifyContent: "center" },
  chipText: { fontSize: 12, fontWeight: "600", color: color.text },
});
