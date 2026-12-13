// 시설 상세 (F2-1: 웹 FacilityDetail 의 요약 헤더 + 정보 표). 신청 단계·리뷰·후기·전화/길찾기·비교·알림은 F2-3 에서 같은 화면에 더한다.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { color, font, radius, shadow } from "../lib/theme";
import { facilityFacts as FF, kinds as K, type types as T } from "../shared";
import { Badge, StatusBadge } from "./ResultList";

export function FacilitySummary({ match, onClose }: { match: T.Match; onClose: () => void }) {
  const f = match.facility;
  const meta = K.KIND_META[f.kind];
  return (
    <View style={{ padding: 16, gap: 12 }}>
      <View style={st.card}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={st.badges}>
              <View style={[st.kind, { backgroundColor: meta.color }]}>
                <Text style={st.kindText}>{meta.label}</Text>
              </View>
              {f.kind === "daycare" && f.type ? <Badge>{f.type}</Badge> : null}
              <StatusBadge facility={f} />
            </View>
            <Text style={st.name}>{f.name}</Text>
            <Text selectable style={st.addr}>
              {f.address.replace("서울특별시 ", "")}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} style={st.close}>
            <Text style={st.closeText}>✕</Text>
          </Pressable>
        </View>
        <View style={st.facts}>
          {FF.facts(match).map((x) => (
            <View key={x.key} style={st.fact}>
              <Text style={st.factLabel}>{x.label}</Text>
              <Text style={st.factValue}>{x.value}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: 22, padding: 20, ...shadow.card },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  kind: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  kindText: { color: "#fff", fontSize: font.badge, fontWeight: "600" },
  name: { marginTop: 8, fontSize: 22, fontWeight: "800", color: color.ink },
  addr: { marginTop: 4, fontSize: font.body, color: color.muted },
  close: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", marginRight: -8 },
  closeText: { fontSize: 18, color: color.muted },
  facts: { marginTop: 16, backgroundColor: color.inset, borderRadius: radius.inset, paddingHorizontal: 14 },
  fact: { flexDirection: "row", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.line },
  factLabel: { width: 96, fontSize: font.sub, color: color.muted },
  factValue: { flex: 1, fontSize: font.sub, color: color.ink, fontWeight: "500" },
});
