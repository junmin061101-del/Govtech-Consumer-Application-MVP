// 지도 홈 결과 목록 — 웹 components/ResultPanel 의 ResultList·Row·StatusBadge·정원 찬 곳·두 시설 조합과 같은 내용·순서·문구.
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { color, font, radius, shadow, size } from "../lib/theme";
import { Chip, PrimaryButton } from "../ui";
import { combos as CB, facilityFacts as FF, kinds as K, status as S, type types as T, type widen as W } from "../shared";

/** 비교 담기 상태 (지도 홈이 갖고 있고 목록·상세가 같이 쓴다) */
export interface CompareState {
  ids: string[];
  toggle: (id: string) => void;
}

export function Badge({ tone = "plain", children }: { tone?: "ok" | "warn" | "plain"; children: ReactNode }) {
  const bg = tone === "ok" ? color.primarySoft : tone === "warn" ? color.warnSoft : color.inset;
  const fg = tone === "ok" ? color.primaryDark : tone === "warn" ? color.warn : color.sub;
  return (
    <View style={[st.badge, { backgroundColor: bg }]}>
      <Text style={[st.badgeText, { color: fg }]}>{children}</Text>
    </View>
  );
}

export function StatusBadge({ facility, compact = false }: { facility: T.Facility; compact?: boolean }) {
  const a = S.availability(facility);
  return (
    <Badge tone={a.status === "available" ? "ok" : "warn"}>
      {a.label}
      {a.asOf && !compact ? <Text style={{ fontWeight: "400", color: color.muted }}> · {a.asOf} 기준</Text> : null}
    </Badge>
  );
}

export function CompareToggle({ id, compare }: { id: string; compare?: CompareState }) {
  if (!compare) return null;
  const on = compare.ids.includes(id);
  const full = !on && compare.ids.length >= FF.MAX_COMPARE;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled: full }}
      disabled={full}
      onPress={() => compare.toggle(id)}
      style={[st.cmp, on && st.cmpOn, full && { opacity: 0.4 }]}
    >
      <Text style={[st.cmpText, on && { color: "#fff" }]}>{on ? "비교 중" : "비교"}</Text>
    </Pressable>
  );
}

function Row({ m, selected, onSelect, showBadge, compare, last }: { m: T.Match; selected: boolean; onSelect: (id: string) => void; showBadge: boolean; compare?: CompareState; last: boolean }) {
  const { facility: f, distanceM } = m;
  const meta = K.KIND_META[f.kind];
  const cap = f.capacity !== null && f.enrolled !== null ? `정원 ${f.capacity} · 현원 ${f.enrolled}` : f.capacity !== null ? `정원 ${f.capacity}` : null;
  const feats = FF.features(f);
  const dist = FF.fmtDist(distanceM);
  return (
    <View style={[st.row, !last && st.rowLine, selected && { backgroundColor: "rgba(236,253,245,0.6)" }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${f.name} 상세 보기`} onPress={() => onSelect(f.id)} style={st.rowMain}>
        <View style={st.num}>
          <Text style={[st.numText, { color: meta.color }]}>{f.vacancy ?? meta.short}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={st.name}>
            {f.name}
          </Text>
          <Text numberOfLines={1} style={st.sub}>
            {meta.label}
            {f.kind === "daycare" && f.type ? `·${f.type}` : ""}
            {dist ? ` · ${dist}` : ""}
          </Text>
          <Text numberOfLines={1} style={st.small}>
            {[cap, `평일 ${FF.weekdayHours(f).replace(" (기본 보육시간)", "")}`].filter(Boolean).join(" · ")}
          </Text>
          {(showBadge || feats.length > 0) && (
            <View style={st.badges}>
              {showBadge && <StatusBadge facility={f} compact />}
              {feats.map((x) => (
                <Badge key={x}>{x}</Badge>
              ))}
            </View>
          )}
        </View>
      </Pressable>
      <CompareToggle id={f.id} compare={compare} />
    </View>
  );
}

function List({ items, selectedId, onSelect, showBadge, compare }: { items: T.Match[]; selectedId: string | null; onSelect: (id: string) => void; showBadge: boolean; compare?: CompareState }) {
  return (
    <View style={st.cardList}>
      {items.map((m, i) => (
        <Row key={m.facility.id} m={m} selected={m.facility.id === selectedId} onSelect={onSelect} showBadge={showBadge} compare={compare} last={i === items.length - 1} />
      ))}
    </View>
  );
}

function ComboList({ combos, onSelect }: { combos: CB.Combo[]; onSelect: (id: string) => void }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={st.strong}>한 곳으로는 어렵지만, 두 곳을 이어서 맡길 수 있어요</Text>
      {combos.map((c) => (
        <View key={`${c.first.id}-${c.second.id}`} style={st.combo}>
          <Pressable accessibilityRole="button" onPress={() => onSelect(c.first.id)}>
            <Text>
              <Text style={st.comboTime}>~{c.handoff} </Text>
              <Text style={st.comboName}>{c.first.name}</Text>
            </Text>
          </Pressable>
          <Text style={st.comboMove}>↓ 도보 약 {c.transferMin}분 ({FF.fmtDist(c.transferM)}, 직선거리 기준)</Text>
          <Pressable accessibilityRole="button" onPress={() => onSelect(c.second.id)}>
            <Text>
              <Text style={st.comboTime}>{c.handoff}~ </Text>
              <Text style={st.comboName}>{c.second.name}</Text>
            </Text>
          </Pressable>
        </View>
      ))}
      <Text style={st.note}>이동은 보호자가 맡는다고 가정했어요. 두 시설 모두 운영 시간을 꼭 확인해 주세요.</Text>
    </View>
  );
}

export function ResultList({
  matches,
  full,
  combos,
  widen,
  selectedId,
  onSelect,
  onWiden,
  onAlert,
  showBadge,
  compare,
}: {
  matches: T.Match[];
  /** 정원이 찬 시설 (빈자리 알림 대상). 기능이 꺼져 있으면 빈 배열 */
  full: T.Match[];
  combos: CB.Combo[];
  /** 결과 없음 화면의 '범위 넓혀 다시 찾기' 선택지 */
  widen: W.WidenStep[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onWiden: (step: W.WidenStep) => void;
  /** 조건으로 빈자리 알림 받기. null 이면 숨김 */
  onAlert: (() => void) | null;
  showBadge: boolean;
  compare?: CompareState;
}) {
  const [showFull, setShowFull] = useState(false);

  if (matches.length === 0) {
    return (
      <View style={{ paddingHorizontal: 16, paddingVertical: 24, gap: 16 }}>
        {combos.length > 0 ? (
          <ComboList combos={combos} onSelect={onSelect} />
        ) : (
          <View style={{ alignItems: "center" }}>
            <Text style={st.strong}>조건에 맞는 곳이 없어요</Text>
            <Text style={[st.body, { marginTop: 4 }]}>야간·주말은 운영 정보가 확인된 시설만 보여요.</Text>
          </View>
        )}
        {widen.length > 0 && (
          <View style={{ gap: 8 }}>
            <Text style={st.label}>범위 넓혀 다시 찾기</Text>
            <View style={st.wrap}>
              {widen.map((w) => (
                <Chip key={w.dimension} label={w.label} on={false} onPress={() => onWiden(w)} />
              ))}
            </View>
          </View>
        )}
        {onAlert && <PrimaryButton icon="bell" label="이 조건으로 빈자리 알림 받기" onPress={onAlert} />}
        {full.length > 0 && <List items={full.slice(0, 30)} selectedId={selectedId} onSelect={onSelect} showBadge compare={compare} />}
      </View>
    );
  }
  return (
    <>
      <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
        <View style={st.sect}>
          <Text style={st.sectText}>조건에 맞는 곳</Text>
          <Text style={st.sectMeta}>{matches.length}곳 · 가까운 순</Text>
        </View>
        <List items={matches} selectedId={selectedId} onSelect={onSelect} showBadge={showBadge} compare={compare} />
      </View>
      {full.length > 0 && (
        <View style={st.fullBox}>
          <Pressable accessibilityRole="button" onPress={() => setShowFull((v) => !v)}>
            <Text style={st.fullToggle}>
              정원이 찬 곳 {full.length}곳 {showFull ? "접기 ▴" : "보기 ▾"} · 빈자리 알림을 받을 수 있어요
            </Text>
          </Pressable>
          {showFull && (
            <View style={{ marginTop: 8 }}>
              <List items={full.slice(0, 30)} selectedId={selectedId} onSelect={onSelect} showBadge compare={compare} />
            </View>
          )}
        </View>
      )}
    </>
  );
}

const st = StyleSheet.create({
  badge: { height: 22, borderRadius: radius.badge, paddingHorizontal: 8, justifyContent: "center" },
  badgeText: { fontSize: font.badge, fontWeight: "700" },
  cmp: { height: size.chipSm, paddingHorizontal: 12, borderRadius: radius.chip, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", justifyContent: "center" },
  cmpOn: { backgroundColor: color.ink, borderColor: color.ink },
  cmpText: { fontSize: font.small, fontWeight: "600", color: color.sub },
  cardList: { backgroundColor: color.card, borderRadius: radius.card, paddingHorizontal: 16, overflow: "hidden", ...shadow.card },
  row: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: -16, paddingHorizontal: 16 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: "#f5f5f4" },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  num: { width: 40, height: 40, borderRadius: 12, backgroundColor: color.inset, alignItems: "center", justifyContent: "center" },
  numText: { fontSize: 15, fontWeight: "800" },
  name: { fontSize: font.title, fontWeight: "700", color: color.ink },
  sub: { fontSize: font.sub, color: color.muted },
  small: { fontSize: font.small, color: color.faint },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 },
  strong: { fontSize: font.body, fontWeight: "600", color: "#292524" },
  body: { fontSize: font.body, color: color.sub, textAlign: "center" },
  label: { fontSize: font.small, fontWeight: "600", color: color.muted },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  note: { fontSize: font.small, color: color.muted },
  combo: { backgroundColor: color.card, borderRadius: radius.card, padding: 16, ...shadow.card },
  comboTime: { fontSize: font.small, color: color.muted },
  comboName: { fontSize: font.body, fontWeight: "600", color: color.ink },
  comboMove: { fontSize: font.small, color: color.muted, marginVertical: 4, paddingLeft: 12 },
  sect: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 10, paddingTop: 20 },
  sectText: { fontSize: font.sub, fontWeight: "700", color: color.muted },
  sectMeta: { fontSize: font.sub, fontWeight: "500", color: color.faint },
  fullBox: { borderTopWidth: 1, borderTopColor: color.line, paddingHorizontal: 16, paddingVertical: 12 },
  fullToggle: { fontSize: font.small, fontWeight: "500", color: color.sub },
});
