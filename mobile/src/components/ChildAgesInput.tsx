// 아이 연령만 받는다 (이름·생년월일·사진은 받지 않는다). 여러 명 — 웹 components/ChildAgesInput 과 같은 규칙·문구.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "../ui/icons";
import { color } from "../lib/theme";
import { childAges as CA, profile as P } from "../shared";
import { SecondaryButton } from "../ui";
import { Select } from "../ui/Select";

export function ChildAgesInput({ value, onChange }: { value: CA.ChildDraft[]; onChange: (v: CA.ChildDraft[]) => void }) {
  const set = (i: number, patch: Partial<CA.ChildDraft>) => onChange(value.map((c, j) => (j === i ? { ...c, ...patch, ...(patch.unit ? { value: 0 } : {}) } : c)));
  return (
    <View style={{ gap: 8 }}>
      {value.map((c, i) => (
        <View key={i} style={st.row}>
          <Text style={st.n}>{i + 1}번째</Text>
          <Select
            label="단위"
            value={c.unit}
            options={[
              { value: "months", label: "개월" },
              { value: "years", label: "만 나이" },
            ]}
            onChange={(u) => set(i, { unit: u as CA.ChildDraft["unit"] })}
            style={{ width: 104 }}
          />
          <Select label="연령" value={c.value} options={CA.childAgeOptions(c.unit).map((n) => ({ value: n, label: CA.childAgeLabel(c.unit, n) }))} onChange={(n) => set(i, { value: Number(n) })} style={{ flex: 1 }} />
          {value.length > 1 && (
            <Pressable accessibilityRole="button" accessibilityLabel="삭제" onPress={() => onChange(value.filter((_, j) => j !== i))} style={st.del}>
              <Icon name="close" size={18} tint={color.faint} />
            </Pressable>
          )}
        </View>
      ))}
      {value.length < P.MAX_CHILDREN && <SecondaryButton label="+ 아이 추가" onPress={() => onChange([...value, { unit: "years", value: 0 }])} />}
    </View>
  );
}
const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  n: { width: 48, fontSize: 14, color: color.sub },
  del: { padding: 8 },
});
