// 지도 홈 조건 바 — 웹 components/FilterBar 와 같은 요약 칩 4개(나이·종류·요일 시간·위치)·검색 버튼·펼치는 조건 창·문구.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { locateOnce } from "../lib/useCurrentLocation";
import { color, font, radius, shadow } from "../lib/theme";
import { Chip, Input, PrimaryButton } from "../ui";
import { Select } from "../ui/Select";
import { filter as FL, kakaoPlaces as KP, kinds as K, types as TY, uiClasses as UI, widen as WD, type types as T } from "../shared";

export interface QuickPlace {
  label: string;
  lat: number;
  lng: number;
}
type Section = "age" | "kind" | "time" | "place";

interface Props {
  filters: T.Filters;
  onChange: (patch: Partial<T.Filters>) => void;
  pickMode: boolean;
  onPickMode: (on: boolean) => void;
  resultCount: number;
  availableKinds: T.FacilityKind[];
  dirty: boolean;
  onSearch: (patch?: Partial<T.Filters>) => void;
  quickPlaces: QuickPlace[];
  searchCenter: { lat: number; lng: number };
  /** 장소 검색 (지도 WebView 의 카카오 검색) */
  searchPlaces: (q: string, center: { lat: number; lng: number }) => Promise<KP.PlaceHit[]>;
  onPanelChange?: (open: boolean) => void;
}

const DAYS: { id: T.Day; label: string }[] = [
  { id: "weekday", label: "평일" },
  { id: "sat", label: "토요일" },
  { id: "sun", label: "일요일" },
];
const dayLabel = (d: T.Day) => DAYS.find((x) => x.id === d)!.label;

export function FilterBar(p: Props) {
  const { filters, onChange, pickMode, onPickMode, onSearch, searchCenter, onPanelChange } = p;
  const [open, setOpen] = useState<Section | null>(null);
  useEffect(() => onPanelChange?.(open !== null), [open, onPanelChange]);
  // '지도에서 찍기'를 켜면 창을 접어 지도를 보이게 한다
  useEffect(() => {
    if (pickMode) setOpen(null);
  }, [pickMode]);
  const [placeQ, setPlaceQ] = useState("");
  const [placeMsg, setPlaceMsg] = useState<string | null>(null);

  const toggle = (s: Section) => {
    setOpen((cur) => (cur === s ? null : s));
    if (s !== "place") onPickMode(false);
  };

  const search = async () => {
    // 장소 이름만 쳐 놓고 목록에서 고르지 않았으면 첫 결과로 정한다
    let patch: Partial<T.Filters> | undefined;
    if (open === "place" && placeQ.trim().length >= 2) {
      const hit = (await p.searchPlaces(placeQ.trim(), searchCenter).catch(() => []))[0];
      if (!hit) {
        setPlaceMsg(`'${placeQ.trim()}' 검색 결과가 없어요. 다른 이름으로 찾아 주세요`);
        return;
      }
      patch = { center: { lat: hit.lat, lng: hit.lng, label: hit.label } };
      setPlaceQ("");
    }
    setPlaceMsg(null);
    onSearch(patch);
    onPickMode(false);
    setOpen(null);
  };

  const walkMin = Math.round(filters.radiusM / 67);

  return (
    <View style={{ backgroundColor: color.surface }}>
      <View style={st.head}>
        <Text style={st.title}>돌봄지도</Text>
        <Text style={st.count} numberOfLines={1} accessibilityLiveRegion="polite">
          {p.dirty ? (
            <Text style={st.dirty}>조건이 바뀌었어요 · 검색을 눌러 주세요</Text>
          ) : (
            <>
              이용 가능 <Text style={st.countNum}>{p.resultCount}</Text>곳
            </>
          )}
        </Text>
      </View>

      <View style={st.chipsRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 6, paddingLeft: 16, paddingRight: 4 }}>
          <SummaryChip active={open === "age"} filled={filters.age !== null} onPress={() => toggle("age")}>
            {filters.age === null ? "아이 나이" : `만 ${filters.age}세`}
          </SummaryChip>
          <SummaryChip active={open === "kind"} filled={filters.kinds.length > 0} onPress={() => toggle("kind")}>
            {filters.kinds.length === 0 ? "시설 종류" : filters.kinds.map((k) => K.KIND_META[k].label).join("·")}
          </SummaryChip>
          <SummaryChip active={open === "time"} filled onPress={() => toggle("time")}>
            {dayLabel(filters.day)} {filters.start}–{filters.end}
          </SummaryChip>
          <SummaryChip active={open === "place"} filled={!!filters.center} onPress={() => toggle("place")}>
            {filters.center ? `${filters.center.label} · 도보 ${walkMin}분` : "선호 위치"}
          </SummaryChip>
        </ScrollView>
        <Pressable accessibilityRole="button" onPress={search} style={[st.searchBtn, p.dirty && st.searchRing]}>
          <Text style={st.searchText}>검색</Text>
        </Pressable>
      </View>

      {open && (
        <View style={st.panel}>
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            {open === "age" && (
              <View>
                <Text style={st.help}>만 나이 기준으로 이용할 수 있는 시설만 보여줘요. (만 0~8세)</Text>
                <View style={st.wrap}>
                  <Chip label="전체" on={filters.age === null} onPress={() => onChange({ age: null })} />
                  {TY.AGES.map((a) => (
                    <Chip key={a} label={`만 ${a}세`} on={filters.age === a} onPress={() => onChange({ age: a })} />
                  ))}
                </View>
              </View>
            )}
            {open === "kind" && <KindSection filters={filters} onChange={onChange} availableKinds={p.availableKinds} />}
            {open === "time" && <TimeSection filters={filters} onChange={onChange} />}
            {open === "place" && (
              <PlaceSection
                {...p}
                q={placeQ}
                setQ={setPlaceQ}
                notFound={placeMsg}
                onEnter={search}
              />
            )}
          </ScrollView>
          <View style={{ marginTop: 16 }}>
            <PrimaryButton label="이 조건으로 검색" onPress={search} />
          </View>
          {/* 접기 손잡이: 어디를 눌러야 닫히는지 보이게 */}
          <Pressable accessibilityRole="button" accessibilityLabel="조건 창 접기" onPress={() => setOpen(null)} style={st.fold}>
            <View style={st.foldBar} />
            <Text style={st.foldText}>접기</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function SummaryChip({ children, active, filled, onPress }: { children: ReactNode; active: boolean; filled: boolean; onPress: () => void }) {
  const dark = active || filled;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: active }} onPress={onPress} style={[st.sChip, dark ? st.sChipDark : st.sChipLight, active && st.sChipActive]}>
      <Text numberOfLines={1} style={[st.sChipText, { color: dark ? "#fff" : color.sub }]}>
        {children}
      </Text>
      <Text style={[st.caret, { color: dark ? "#fff" : color.sub, transform: [{ rotate: active ? "180deg" : "0deg" }] }]}>▾</Text>
    </Pressable>
  );
}

function KindSection({ filters, onChange, availableKinds }: Pick<Props, "filters" | "onChange" | "availableKinds">) {
  const toggleKind = (k: T.FacilityKind) => onChange({ kinds: filters.kinds.includes(k) ? filters.kinds.filter((x) => x !== k) : [...filters.kinds, k] });
  return (
    <View>
      <Text style={st.help}>여러 개를 고를 수 있어요. 고르지 않으면 모든 종류를 보여줘요.</Text>
      <View style={st.wrap}>
        <Chip label="전체" on={filters.kinds.length === 0} onPress={() => onChange({ kinds: [] })} />
        {K.KIND_ORDER.filter((k) => availableKinds.includes(k)).map((k) => (
          <Chip key={k} label={K.KIND_META[k].label} dot={K.KIND_META[k].color} on={filters.kinds.includes(k)} onPress={() => toggleKind(k)} />
        ))}
      </View>
    </View>
  );
}

function TimeSection({ filters, onChange }: Pick<Props, "filters" | "onChange">) {
  const TIMES = UI.TIMES;
  const setStart = (start: string) => {
    const idx = TIMES.indexOf(start);
    onChange({ start, ...(TIMES.indexOf(filters.end) <= idx ? { end: TIMES[Math.min(idx + 2, TIMES.length - 1)] } : {}) });
  };
  const setEnd = (end: string) => {
    const idx = TIMES.indexOf(end);
    onChange({ end, ...(TIMES.indexOf(filters.start) >= idx ? { start: TIMES[Math.max(idx - 2, 0)] } : {}) });
  };
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {DAYS.map((d) => (
          <Chip key={d.id} label={d.label} on={filters.day === d.id} onPress={() => onChange({ day: d.id })} />
        ))}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Select label="시작 시간" value={filters.start} options={TIMES.slice(0, -1).map((t) => ({ value: t, label: t }))} onChange={setStart} style={{ flex: 1 }} />
        <Text style={{ color: color.faint }}>~</Text>
        <Select label="종료 시간" value={filters.end} options={TIMES.slice(1).map((t) => ({ value: t, label: t }))} onChange={setEnd} style={{ flex: 1 }} />
      </View>
      <Text style={st.insetNote}>
        그 시간에 운영하는 시설만 보여요. 평일 19:30 이후·주말은 야간연장형·휴일보육 어린이집만 표시돼요. 정확한 운영 시간은 시설에 확인해 주세요.
      </Text>
    </View>
  );
}

function PlaceSection({
  filters,
  onChange,
  pickMode,
  onPickMode,
  quickPlaces,
  searchCenter,
  searchPlaces,
  q,
  setQ,
  notFound,
  onEnter,
}: Props & { q: string; setQ: (v: string) => void; notFound: string | null; onEnter: () => void }) {
  const [hits, setHits] = useState<KP.PlaceHit[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const id = ++seq.current;
    const t = setTimeout(() => {
      searchPlaces(q, searchCenter)
        .then((r) => id === seq.current && setHits(r))
        .catch(() => id === seq.current && setMsg("장소 검색을 사용할 수 없어요 (카카오맵 키 확인)"));
    }, 300);
    return () => clearTimeout(t);
  }, [q, searchCenter, searchPlaces]);

  const useHere = async () => {
    setMsg(null);
    setBusy(true);
    try {
      const h = await locateOnce();
      onChange({ center: { lat: h.lat, lng: h.lng, label: "내 위치" } });
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View>
        <Input value={q} onChangeText={setQ} onSubmitEditing={onEnter} returnKeyType="search" placeholder="집·직장·역 이름 검색 (예: 시청역)" accessibilityLabel="장소 검색" />
        {hits.length > 0 && (
          <View style={st.hits}>
            {hits.map((h) => (
              <Pressable
                key={`${h.label}${h.lat}`}
                accessibilityRole="button"
                onPress={() => {
                  onChange({ center: { lat: h.lat, lng: h.lng, label: h.label } });
                  setQ("");
                  setHits([]);
                }}
                style={st.hit}
              >
                <Text style={st.hitLabel}>{h.label}</Text>
                <Text style={st.hitSub}>{h.sub}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {quickPlaces.length > 0 && (
        <View>
          <Text style={st.group}>관심 지역</Text>
          <View style={st.wrap}>
            {quickPlaces.map((pl) => (
              <Chip key={pl.label} label={pl.label} on={filters.center?.label === pl.label} onPress={() => onChange({ center: { lat: pl.lat, lng: pl.lng, label: pl.label } })} />
            ))}
          </View>
        </View>
      )}

      <View>
        <Text style={st.group}>다른 위치</Text>
        <View style={st.wrap}>
          <Chip icon="locate" label={busy ? "위치 확인 중…" : "내 위치"} on={false} onPress={useHere} />
          <Chip icon="pin" label="지도에서 찍기" on={pickMode} onPress={() => onPickMode(!pickMode)} />
          {filters.center && <Chip label="위치 해제" on={false} onPress={() => onChange({ center: null })} />}
        </View>
      </View>
      {pickMode && <Text style={{ fontSize: font.small, color: color.primaryDark }}>지도를 탭하면 그 위치가 선택돼요.</Text>}
      {(msg || notFound) && <Text style={{ fontSize: font.small, color: color.danger }}>{notFound ?? msg}</Text>}

      <View>
        <Text style={st.group}>이동 범위</Text>
        <View style={st.wrap}>
          {WD.WALK_STEPS.map((m) => (
            <Chip key={m} label={`도보 ${m}분`} on={Math.round(filters.radiusM / 67) === m} onPress={() => onChange({ radiusM: FL.walkMinToM(m) })} />
          ))}
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  head: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 16 },
  title: { fontSize: 22, fontWeight: "800", letterSpacing: -0.7, color: color.ink },
  count: { flexShrink: 1, fontSize: font.sub, color: color.muted },
  countNum: { fontSize: 17, fontWeight: "800", color: color.primaryDark },
  dirty: { fontWeight: "600", color: color.warn },
  chipsRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 10, paddingRight: 16 },
  sChip: { height: 32, maxWidth: 240, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 12 },
  sChipDark: { backgroundColor: color.ink },
  sChipLight: { backgroundColor: "#fff", ...shadow.card },
  sChipActive: { borderWidth: 3, borderColor: color.line, paddingHorizontal: 9 },
  sChipText: { fontSize: font.sub, fontWeight: "600", flexShrink: 1 },
  caret: { fontSize: 10 },
  searchBtn: { height: 32, borderRadius: 999, backgroundColor: color.primary, paddingHorizontal: 14, justifyContent: "center" },
  searchRing: { borderWidth: 3, borderColor: "#d1fae5", paddingHorizontal: 11 },
  searchText: { color: "#fff", fontSize: font.sub, fontWeight: "700" },
  panel: { marginHorizontal: 16, marginBottom: 12, backgroundColor: color.card, borderRadius: radius.card, padding: 16, ...shadow.card },
  help: { marginBottom: 12, fontSize: font.sub, color: color.muted },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  insetNote: { backgroundColor: color.inset, borderRadius: radius.inset, padding: 12, fontSize: font.small, lineHeight: 19, color: color.muted },
  group: { marginBottom: 8, fontSize: font.sub, fontWeight: "600", color: color.muted },
  hits: { marginTop: 6, borderRadius: 16, borderWidth: 1, borderColor: color.inset, backgroundColor: "#fff", paddingVertical: 4 },
  hit: { paddingHorizontal: 16, paddingVertical: 10 },
  hitLabel: { fontSize: font.body, fontWeight: "500", color: color.ink },
  hitSub: { fontSize: font.small, color: color.muted },
  fold: { marginTop: 8, alignItems: "center", gap: 4, paddingTop: 4 },
  foldBar: { width: 40, height: 4, borderRadius: 999, backgroundColor: "#d6d3d1" },
  foldText: { fontSize: font.small, fontWeight: "600", color: color.faint },
});
