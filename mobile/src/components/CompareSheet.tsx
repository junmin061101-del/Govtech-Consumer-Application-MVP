// 시설 비교 (최대 3곳) — 웹 components/CompareSheet 와 같은 표: 항목별로 나란히, 가장 나은 값(빈자리 최다·가장 가까움·대기 최소)에 ★.
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Icon } from "../ui/icons";
import { color, font } from "../lib/theme";
import { Sheet } from "../ui/Sheet";
import { facilityFacts as FF, kinds as K, type types as T } from "../shared";

const LABEL_W = 96;
const COL_W = 150;

export function CompareSheet({ items, onRemove, onOpen, onClose }: { items: T.Match[]; onRemove: (id: string) => void; onOpen: (id: string) => void; onClose: () => void }) {
  const rows = items.map(FF.facts);
  const best = FF.bestIds(items);
  const keys = rows[0]?.map((r) => ({ key: r.key, label: r.label })) ?? [];
  return (
    <Sheet onClose={onClose} label="시설 비교">
      <View style={st.head}>
        <Text style={st.h}>
          시설 비교 <Text style={{ color: color.primaryDark }}>{items.length}</Text>
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} style={st.close}>
          <Icon name="close" tint={color.muted} />
        </Pressable>
      </View>
      <ScrollView horizontal>
        <View>
          <View style={[st.row, { borderBottomWidth: 1, borderBottomColor: color.line }]}>
            <Text style={[st.labelCell, st.th]}>항목</Text>
            {items.map((m) => (
              <View key={m.facility.id} style={st.col}>
                <Text style={[st.kind, { backgroundColor: K.KIND_META[m.facility.kind].color }]}>{K.KIND_META[m.facility.kind].label}</Text>
                <Text accessibilityRole="button" onPress={() => onOpen(m.facility.id)} style={st.name}>
                  {m.facility.name}
                </Text>
                <Text accessibilityRole="button" onPress={() => onRemove(m.facility.id)} style={st.remove}>
                  빼기
                </Text>
              </View>
            ))}
          </View>
          {keys.map((k, i) => (
            <View key={k.key} style={[st.row, i % 2 ? { backgroundColor: "rgba(250,250,249,0.6)" } : null]}>
              <Text style={[st.labelCell, st.th]}>{k.label}</Text>
              {items.map((m, j) => {
                const isBest = best[k.key] === m.facility.id;
                return (
                  <Text key={m.facility.id} style={[st.cell, isBest && st.best]}>
                    {rows[j][i].value}
                    {isBest ? " ★" : ""}
                  </Text>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <Text style={st.foot}>
        ★ 빈자리 가장 많음·가장 가까움·대기 가장 적음. 빈자리는 공개자료의 정원−현원 추정치라 연령별 정원·대기 순번에 따라 실제와 다를 수 있어요. 신청 전 시설에 꼭 확인해 주세요.
      </Text>
    </Sheet>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 8, paddingTop: 4 },
  h: { fontSize: font.heading, fontWeight: "700", color: color.ink },
  close: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row" },
  labelCell: { width: LABEL_W, padding: 8, backgroundColor: "#fafaf9", borderBottomWidth: 1, borderBottomColor: color.inset },
  th: { fontSize: 12, fontWeight: "500", color: color.muted },
  col: { width: COL_W, padding: 8, borderLeftWidth: 1, borderLeftColor: color.line },
  kind: { alignSelf: "flex-start", borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, fontSize: 10, fontWeight: "500", color: "#fff", overflow: "hidden" },
  name: { marginTop: 4, fontSize: 14, fontWeight: "700", color: color.ink },
  remove: { marginTop: 4, fontSize: 11, color: color.faint, textDecorationLine: "underline" },
  cell: { width: COL_W, padding: 8, fontSize: 12, lineHeight: 17, color: "#292524", borderLeftWidth: 1, borderLeftColor: color.inset, borderBottomWidth: 1, borderBottomColor: color.inset },
  best: { backgroundColor: color.primarySoft, fontWeight: "600", color: "#065f46" },
  foot: { paddingHorizontal: 16, paddingVertical: 12, fontSize: 11, lineHeight: 16, color: color.faint },
});
