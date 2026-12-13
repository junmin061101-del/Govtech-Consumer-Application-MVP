// 선택 상자 — 웹 <select>(lib/uiClasses select: 높이 46·모서리 14·stone-200 테두리)를 눌러 목록에서 고르는 방식으로.
import { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, radius } from "../lib/theme";

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  placeholder,
  label,
  style,
}: {
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  placeholder?: string;
  /** 접근성 이름 (웹 aria-label 과 같게) */
  label: string;
  style?: ViewStyle;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)} style={[st.box, style]}>
        <Text style={[st.text, !current && { color: color.faint }]} numberOfLines={1}>
          {current?.label ?? placeholder ?? "선택"}
        </Text>
        <Text style={st.caret}>▾</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={st.backdrop} onPress={() => setOpen(false)} />
        <SafeAreaView edges={["bottom"]} style={st.sheet}>
          <Text style={st.title}>{label}</Text>
          <FlatList
            data={options}
            keyExtractor={(o) => String(o.value)}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  onChange(item.value);
                  setOpen(false);
                }}
                style={[st.item, item.value === value && st.itemOn]}
              >
                <Text style={[st.itemText, item.value === value && { fontWeight: "700", color: color.ink }]}>{item.label}</Text>
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

const st = StyleSheet.create({
  box: { height: 46, borderRadius: radius.inset, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  text: { flex: 1, fontSize: 15, color: color.ink },
  caret: { fontSize: 12, color: color.muted },
  backdrop: { flex: 1, backgroundColor: "rgba(28,25,23,0.35)" },
  sheet: { maxHeight: "60%", backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12 },
  title: { fontSize: 15, fontWeight: "700", color: color.ink, paddingHorizontal: 20, paddingBottom: 8 },
  item: { paddingHorizontal: 20, paddingVertical: 14 },
  itemOn: { backgroundColor: color.inset },
  itemText: { fontSize: 15, color: color.text },
});
