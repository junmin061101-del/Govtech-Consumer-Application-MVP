// 돌봄지도 (지도 홈) — 웹 app/page.tsx 와 같은 규칙: 화면 영역 시설 조회(lib/mapView), 프로필로 채운 기본 조건,
// 조건 일치(lib/filter)·정원 찬 곳·두 시설 조합·넓혀 다시 찾기, 핀 선택 ↔ 목록, 끌어 올리는 바텀시트(22·45·77·92%).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { IconText } from "../../ui/icons";
import { useAuth } from "../../auth/AuthProvider";
import { KakaoMapView, pinOf, type KakaoMapHandle } from "../../components/KakaoMapView";
import { AlertSheet, type AlertDraft } from "../../components/AlertSheet";
import { CompareSheet } from "../../components/CompareSheet";
import { FacilityDetail } from "../../components/FacilityDetail";
import { FilterBar, type QuickPlace } from "../../components/FilterBar";
import { HomeBenefits } from "../../components/HomeBenefits";
import { ResultList } from "../../components/ResultList";
import { API_BASE } from "../../lib/config";
import { logEvent } from "../../lib/logEvent";
import { useRegionsLoad } from "../../lib/regions";
import { useCurrentLocation, type Here } from "../../lib/useCurrentLocation";
import { color, font, shadow } from "../../lib/theme";
import { apiCore as AC, combos as CB, events as EV, facilityFacts as FF, filter as FL, kakaoPlaces as KP, kinds as K, mapView as MV, profile as PR, widen as WD, type flags as F, type regions as R, type types as T } from "../../shared";

export default function MapTab() {
  const { profile, flags, loading } = useAuth();
  const { regions, error: regionsError, retry } = useRegionsLoad();
  if (loading || !regions) {
    return (
      <View style={st.center}>
        <Text style={st.muted}>{regionsError ?? "불러오는 중…"}</Text>
        {regionsError && (
          <Pressable accessibilityRole="button" onPress={retry} style={{ marginTop: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: color.primaryDark }}>다시 시도</Text>
          </Pressable>
        )}
      </View>
    );
  }
  return <MapApp profile={profile} regions={regions} flags={flags} />;
}

const SNAPS = [22, 45, 77, 92];

function MapApp({ profile, regions, flags }: { profile: PR.ProfileView | null; regions: R.RegionsPayload; flags: F.Flags }) {
  // 관심 지역(행정동) → 지도 기본 위치
  const quickPlaces: QuickPlace[] = useMemo(
    () =>
      (profile?.interestDongs ?? []).flatMap((code) => {
        const d = regions.dongs.find((x) => x.code === code);
        return d ? [{ label: d.name, ...d.center }] : [];
      }),
    [profile, regions],
  );
  const initialCenter = quickPlaces[0] ?? regions.sido[0].center;

  // 가입한 프로필로 검색 조건(연령, 지역)을 자동 채운다 (처음 한 번)
  const defaults: T.Filters = useMemo(
    () => ({
      age: PR.defaultAge(profile),
      kinds: [],
      day: "weekday",
      start: "09:00",
      end: "18:00",
      center: quickPlaces[0] ? { lat: quickPlaces[0].lat, lng: quickPlaces[0].lng, label: quickPlaces[0].label } : null,
      radiusM: FL.walkMinToM(10),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [loaded, setLoaded] = useState<Map<string, T.Facility>>(new Map());
  const [meta, setMeta] = useState<Omit<T.FacilitiesPayload, "facilities"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<{ bounds: T.Bounds; level: number }>({ bounds: MV.boxAround(initialCenter), level: 6 });
  // draft: 입력 중인 조건 / filters: 검색 버튼으로 적용된 조건 (지도·목록은 이것만 본다)
  const [draft, setDraft] = useState<T.Filters>(defaults);
  const [filters, setFilters] = useState<T.Filters>(defaults);
  const [searchSeq, setSearchSeq] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState(false);
  const mapRef = useRef<KakaoMapHandle>(null);
  const merge = useCallback((list: T.Facility[], extras = false) => {
    setLoaded((cur) => {
      const next = new Map(cur);
      // 카카오 장소 검색 결과는 공공데이터 시설과 겹치는 것을 빼고 더한다
      for (const f of extras ? KP.dropDuplicates(list, cur.values()) : list) next.set(f.id, f);
      return next;
    });
  }, []);

  // 화면 영역이 바뀌면 그 영역 시설만 받는다 (공개 정보라 토큰 없이 → CDN 캐시 공유)
  useEffect(() => {
    if (view.level > MV.MAX_LEVEL_FOR_FETCH) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`${API_BASE}${MV.facilitiesQuery(view.bounds)}`, { signal: ctrl.signal })
        .then(async (r) => {
          const j = await r.json();
          if (!r.ok) throw new Error(j.error ?? "불러오기 실패");
          const { facilities, ...rest } = j as T.FacilitiesPayload;
          merge(facilities);
          setMeta(rest);
          setError(null);
        })
        // 화면을 옮겨 취소한 요청은 오류가 아니다 (RN fetch 는 취소를 'fetch failed' 로 알린다)
        .catch((e: Error) => !ctrl.signal.aborted && setError(AC.isNetworkError(e) ? AC.OFFLINE_MESSAGE : e.message));
      // 다함께돌봄센터 등은 카카오 장소 검색으로 따로 (가까이 볼 때만). 실패해도 어린이집 지도는 그대로
      if (view.level <= MV.MAX_LEVEL_FOR_EXTRAS) mapRef.current?.loadExtras(view.bounds).then((l) => !ctrl.signal.aborted && merge(l, true)).catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [view, merge]);

  const onBounds = useCallback((bounds: T.Bounds, level: number) => setView({ bounds, level }), []);

  // 위치를 정하지 않았으면 지금 보이는 영역 안 시설만, 정했으면 반경으로 찾는다 (웹과 같음)
  const all = useMemo(() => {
    const list = [...loaded.values()];
    return filters.center ? list : list.filter((f) => MV.inBounds(f, view.bounds));
  }, [loaded, filters.center, view.bounds]);
  const availableKinds = useMemo(() => K.KIND_ORDER.filter((k) => loaded.size === 0 || [...loaded.values()].some((f) => f.kind === k)), [loaded]);
  const matches = useMemo(() => FL.matchFacilities(all, filters), [all, filters]);
  const full = useMemo(() => (flags.vacancy ? FL.matchFacilities(all, filters, { full: true }) : []), [all, filters, flags.vacancy]);
  const combos = useMemo(() => (flags.matching && matches.length === 0 ? CB.findCombos(all, filters) : []), [all, filters, matches.length, flags.matching]);
  const widen = useMemo(() => (flags.matching ? EV.WIDEN_DIMENSIONS.flatMap((d) => WD.widenStep(filters, d) ?? []) : []), [filters, flags.matching]);

  // 지도 핀: 결과가 있으면 결과, 없으면 조합 시설
  const pins: T.Match[] = useMemo(() => {
    if (matches.length > 0 || combos.length === 0) return matches;
    const seen = new Map<string, T.Match>();
    for (const c of combos) for (const f of [c.first, c.second]) seen.set(f.id, { facility: f, distanceM: null, hours: { label: "조합 이용", confidence: "needs-check" } });
    return [...seen.values()];
  }, [matches, combos]);
  const mapPins = useMemo(() => pins.map((m) => pinOf(m.facility)), [pins]);
  // 비교 담기 (최대 3곳). 담은 시점의 정보를 들고 있어 지도를 옮겨도 남는다
  const [compareItems, setCompareItems] = useState<T.Match[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [alertDraft, setAlertDraft] = useState<AlertDraft | null>(null);
  const selected =
    pins.find((m) => m.facility.id === selectedId) ??
    full.find((m) => m.facility.id === selectedId) ??
    compareItems.find((m) => m.facility.id === selectedId) ??
    null;
  const compare = useMemo(
    () => ({
      ids: compareItems.map((m) => m.facility.id),
      toggle: (id: string) =>
        setCompareItems((cur) => {
          if (cur.some((m) => m.facility.id === id)) return cur.filter((m) => m.facility.id !== id);
          const m = pins.find((x) => x.facility.id === id) ?? full.find((x) => x.facility.id === id);
          return m && cur.length < FF.MAX_COMPARE ? [...cur, m] : cur;
        }),
    }),
    [compareItems, pins, full],
  );

  // 검색 결과 이벤트: 시설이 다 들어올 때까지 잠깐 기다렸다가 한 번 (웹과 같은 항목, 개인 식별 정보 없음)
  const latest = useRef({ matches: 0, combos: 0, filters });
  latest.current = { matches: matches.length, combos: combos.length, filters };
  useEffect(() => {
    if (searchSeq === 0) return;
    const t = setTimeout(() => {
      const { matches: n, combos: c, filters: f } = latest.current;
      const walkMin = Math.round(f.radiusM / 67);
      logEvent({
        event_type: n > 0 ? "search_result" : "search_no_result",
        center: f.center,
        day: f.day,
        start: f.start,
        end: f.end,
        age: f.age,
        facility_types: f.kinds,
        meta: n > 0 ? { result_count: n, combo_count: c, walk_min: walkMin } : { walk_min: walkMin, combo_count: c },
      });
    }, 1500);
    return () => clearTimeout(t);
  }, [searchSeq]);

  const onWiden = useCallback(
    (step: WD.WidenStep) => {
      logEvent({
        event_type: "search_widened",
        center: filters.center,
        day: filters.day,
        start: filters.start,
        end: filters.end,
        age: filters.age,
        facility_types: filters.kinds,
        meta: { dimension: step.dimension, from: step.from, to: step.to },
      });
      const next = { ...filters, ...step.patch };
      setDraft(next);
      setFilters(next);
      setSearchSeq((n) => n + 1);
    },
    [filters],
  );

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(filters), [draft, filters]);
  const onChange = useCallback((patch: Partial<T.Filters>) => setDraft((f) => ({ ...f, ...patch })), []);
  const onSearch = useCallback(
    (patch?: Partial<T.Filters>) => {
      const next = { ...draft, ...patch };
      if (patch) setDraft(next);
      setFilters(next);
      setSelectedId(null);
      setSearchSeq((n) => n + 1);
    },
    [draft],
  );

  // 현재 위치: 지도 위 '내 위치' 버튼, 또는 '현재 위치 사용'이 켜져 있으면 처음부터 현재 위치로 찾는다 (웹과 같음)
  const loc = useCurrentLocation();
  const hereCenter = (h: Here) => ({ lat: h.lat, lng: h.lng, label: `내 위치 · ${h.label.split(" ").pop()}` });
  const usingHere = Boolean(filters.center?.label.startsWith("내 위치"));
  const autoApplied = useRef(false);
  useEffect(() => {
    if (!loc.here || autoApplied.current || searchSeq > 0) return;
    autoApplied.current = true;
    const c = hereCenter(loc.here);
    setDraft((f) => ({ ...f, center: c }));
    setFilters((f) => ({ ...f, center: c }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.here]);
  const onHere = useCallback(async () => {
    if (usingHere) {
      // 끄면 관심 지역으로 돌아간다
      loc.disable();
      const c = defaults.center;
      setDraft((f) => ({ ...f, center: c }));
      setFilters((f) => ({ ...f, center: c }));
      return;
    }
    const h = await loc.enable();
    if (!h) return;
    const c = hereCenter(h);
    setDraft((f) => ({ ...f, center: c }));
    setFilters((f) => ({ ...f, center: c }));
    setSelectedId(null);
    setSearchSeq((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usingHere, loc.enable, loc.disable, defaults.center]);

  // 지도에서 찍으면 그 위치로 바로 검색한다
  const onPick = useCallback((pos: { lat: number; lng: number }) => {
    const center = { ...pos, label: "선택한 위치" };
    setDraft((f) => ({ ...f, center }));
    setFilters((f) => ({ ...f, center }));
    setSelectedId(null);
    setSearchSeq((n) => n + 1);
    setPickMode(false);
  }, []);

  // 바텀시트: 높이 = 탭바 위 영역의 %. 상세를 열면 77%, 닫으면 38%. 손잡이를 끌면 가까운 높이에 붙고, 살짝 누르면 반/크게 전환
  const [areaH, setAreaH] = useState(0);
  const pct = useRef(new Animated.Value(38)).current;
  const pctNow = useRef(38);
  const snapTo = useCallback(
    (p: number) => {
      pctNow.current = p;
      Animated.spring(pct, { toValue: p, useNativeDriver: false, bounciness: 0, speed: 20 }).start(() => mapRef.current?.relayout());
    },
    [pct],
  );
  useEffect(() => snapTo(selectedId ? 77 : 38), [selectedId, snapTo]);
  const areaHRef = useRef(0);
  areaHRef.current = areaH;
  const grab = useMemo(() => {
    let start = 38;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderGrant: () => {
        start = pctNow.current;
      },
      onPanResponderMove: (_, g) => {
        const h = areaHRef.current || 1;
        const p = Math.min(92, Math.max(15, start - (g.dy / h) * 100));
        pctNow.current = p;
        pct.setValue(p);
      },
      onPanResponderRelease: (_, g) => {
        const p = pctNow.current;
        if (Math.abs(g.dy) <= 4) snapTo(start >= 60 ? 45 : 77);
        else snapTo(SNAPS.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a)));
      },
    });
  }, [pct, snapTo]);
  const listRef = useRef<ScrollViewInstance>(null);
  useEffect(() => listRef.current?.scrollTo({ y: 0, animated: false }), [selectedId]);

  const conditionAlert = flags.vacancy
    ? () =>
        setAlertDraft({
          type: "condition",
          center: filters.center,
          day: filters.day,
          start: filters.start,
          end: filters.end,
          age: filters.age,
          kinds: filters.kinds,
          fallbackDong: profile?.interestDongs[0] ?? null,
        })
    : null;

  // 장소 검색은 지도 WebView 안 카카오 검색으로 (지도가 아직 없으면 빈 목록)
  const searchPlaces = useCallback((q: string, c: { lat: number; lng: number }) => mapRef.current?.searchPlaces(q, c) ?? Promise.resolve([]), []);
  const zoomedOut = view.level > MV.MAX_LEVEL_FOR_FETCH;
  const sheetHeight = pct.interpolate({ inputRange: [0, 100], outputRange: [0, areaH || 1] });
  // 시트 둥근 모서리 아래까지는 지도가 이어지게 20 겹친다
  const mapBottom = pct.interpolate({ inputRange: [0, 100], outputRange: [-20, (areaH || 1) - 20] });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={["top"]}>
      <FilterBar
        filters={draft}
        onChange={onChange}
        pickMode={pickMode}
        onPickMode={setPickMode}
        resultCount={matches.length}
        availableKinds={availableKinds}
        dirty={dirty}
        onSearch={onSearch}
        quickPlaces={quickPlaces}
        searchCenter={filters.center ?? initialCenter}
        searchPlaces={searchPlaces}
      />
      {meta?.source === "sample" && <Text style={st.warn}>샘플 데이터(일부 시설)로 동작 중이에요. 정식 데이터 연결 후 수집된 구의 시설이 모두 표시돼요.</Text>}
      {meta?.source === "empty" && <Text style={st.warn}>아직 수집된 시설 데이터가 없어요. 매일 새벽 수집 작업이 돌면 표시돼요.</Text>}
      {(zoomedOut || meta?.truncated) && <Text style={st.info}>{zoomedOut ? "지도를 조금 더 확대하면 시설이 보여요." : "시설이 많아 가까운 곳부터 보여요. 확대하면 더 보여요."}</Text>}

      <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setAreaH(e.nativeEvent.layout.height)}>
        {/* 지도는 시트 위쪽만 차지한다 (웹 휴대폰 화면과 같음) → 선택한 시설이 시트에 가리지 않고 보이는 영역 가운데로 온다 */}
        <Animated.View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: mapBottom }}>
          <KakaoMapView
            ref={mapRef}
            pins={mapPins}
            selectedId={selectedId}
            onSelect={setSelectedId}
            center={filters.center}
            radiusM={filters.radiusM}
            pickMode={pickMode}
            onPick={onPick}
            initialCenter={initialCenter}
            onBounds={onBounds}
          />
          <View pointerEvents="box-none" style={st.hereBox}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: usingHere }} disabled={loc.busy} onPress={onHere} style={[st.here, usingHere && { backgroundColor: color.ink }]}>
              <IconText icon="locate" filled={usingHere} tint={usingHere ? "#fff" : color.ink} textStyle={[st.hereText, usingHere && { color: "#fff" }]}>
                {loc.busy ? "위치 확인 중…" : usingHere ? `${filters.center?.label.replace("내 위치 · ", "")} · 끄기` : "내 위치"}
              </IconText>
            </Pressable>
            {loc.error && <Text style={st.hereErr}>{loc.error}</Text>}
          </View>
          {pickMode && (
            <View pointerEvents="box-none" style={st.pickBar}>
              <View style={st.pickPill}>
                <Text style={st.pickPillText}>지도를 탭해서 위치를 고르세요</Text>
                <Pressable accessibilityRole="button" onPress={() => setPickMode(false)} style={st.pickCancel}>
                  <Text style={st.pickPillText}>취소</Text>
                </Pressable>
              </View>
            </View>
          )}
        </Animated.View>

        <Animated.View style={[st.sheet, { height: sheetHeight }]}>
          <View {...grab.panHandlers} accessibilityRole="adjustable" accessibilityLabel="목록 높이" style={st.grab}>
            <View style={st.grabBar} />
          </View>
          <ScrollView ref={listRef} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: compareItems.length > 0 ? 80 : 24 }}>
            {error ? (
              <Text style={[st.msg, { color: color.danger }]}>{error}</Text>
            ) : !meta ? (
              <Text style={st.msg}>돌봄 시설을 불러오는 중…</Text>
            ) : selected ? (
              <FacilityDetail
                match={selected}
                age={filters.age}
                onClose={() => setSelectedId(null)}
                onAlert={
                  flags.vacancy && selected.facility.vacancy !== null
                    ? () => setAlertDraft({ type: "facility", facilityId: selected.facility.id, facilityName: selected.facility.name })
                    : null
                }
                compare={compare}
              />
            ) : (
              <>
              {profile && <HomeBenefits />}
              <ResultList
                matches={matches}
                full={full}
                combos={combos}
                widen={widen}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onWiden={onWiden}
                onAlert={conditionAlert}
                showBadge={flags.matching}
                compare={compare}
              />
              </>
            )}
          </ScrollView>
          {compareItems.length > 0 && (
            <View style={st.cmpBar}>
              <Text numberOfLines={1} style={st.cmpText}>
                비교 {compareItems.length}/{FF.MAX_COMPARE} · {compareItems.map((m) => m.facility.name).join(", ")}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setCompareItems([])}>
                <Text style={st.cmpClear}>비우기</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={compareItems.length < 2} onPress={() => setCompareOpen(true)} style={[st.cmpGo, compareItems.length < 2 && { opacity: 0.4 }]}>
                <Text style={st.cmpGoText}>{compareItems.length < 2 ? "1곳 더 담기" : "비교하기"}</Text>
              </Pressable>
            </View>
          )}
        </Animated.View>
      </View>
      {compareOpen && compareItems.length > 0 && (
        <CompareSheet
          items={compareItems}
          onRemove={(id) => setCompareItems((cur) => cur.filter((m) => m.facility.id !== id))}
          onOpen={(id) => {
            setSelectedId(id);
            setCompareOpen(false);
          }}
          onClose={() => setCompareOpen(false)}
        />
      )}
      {alertDraft && <AlertSheet draft={alertDraft} onClose={() => setAlertDraft(null)} />}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  muted: { fontSize: font.body, color: color.muted },
  hereBox: { position: "absolute", right: 12, top: 12, alignItems: "flex-end", gap: 4 },
  here: { height: 36, paddingHorizontal: 14, borderRadius: 999, backgroundColor: "#fff", justifyContent: "center", ...shadow.float },
  hereText: { fontSize: font.sub, fontWeight: "600", color: "#292524" },
  hereErr: { maxWidth: 224, backgroundColor: "#fff", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontSize: font.small, color: color.danger, overflow: "hidden", ...shadow.float },
  warn: { backgroundColor: color.warnSoft, color: "#92400e", fontSize: font.small, paddingHorizontal: 16, paddingVertical: 6 },
  info: { backgroundColor: color.surface, color: color.sub, fontSize: font.small, paddingHorizontal: 16, paddingVertical: 6 },
  pickBar: { position: "absolute", left: 0, right: 0, top: 12, alignItems: "center", paddingHorizontal: 12 },
  pickPill: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: color.ink, borderRadius: 999, paddingVertical: 8, paddingLeft: 16, paddingRight: 8, ...shadow.float },
  pickPillText: { color: "#fff", fontSize: font.sub, fontWeight: "600" },
  pickCancel: { height: 28, paddingHorizontal: 12, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.15)", justifyContent: "center" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: color.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, ...shadow.float },
  grab: { height: 24, alignItems: "center", justifyContent: "center" },
  grabBar: { width: 40, height: 5, borderRadius: 999, backgroundColor: "#d6d3d1" },
  cmpBar: { position: "absolute", left: 12, right: 12, bottom: 8, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 18, backgroundColor: color.ink, paddingHorizontal: 16, paddingVertical: 10, ...shadow.float },
  cmpText: { flex: 1, fontSize: 13, color: "#e7e5e4" },
  cmpClear: { fontSize: 12, color: color.faint, textDecorationLine: "underline" },
  cmpGo: { height: 36, borderRadius: 999, backgroundColor: color.primary, paddingHorizontal: 16, justifyContent: "center" },
  cmpGoText: { color: "#fff", fontSize: 13, fontWeight: "700" },
  msg: { padding: 24, textAlign: "center", fontSize: font.body, color: color.muted },
});
