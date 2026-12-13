// 시·도 → 시·군·구 → 행정동 선택. max 개까지 — 웹 components/RegionPicker DongPicker 와 같은 동작·표시.
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useRegions } from "../lib/regions";
import { color } from "../lib/theme";
import { regions as R } from "../shared";
import { Chip } from "../ui";
import { Select } from "../ui/Select";

export function DongPicker({ value, onChange, max = 1 }: { value: string[]; onChange: (codes: string[]) => void; max?: number }) {
  const regions = useRegions();
  const firstGu = regions?.dongs.find((d) => d.code === value[0])?.sigunguCode;
  const [sido, setSido] = useState("");
  const [gu, setGu] = useState("");
  const curGu = gu || firstGu || "";
  const curSido = sido || curGu.slice(0, 2) || "11";
  if (!regions) return <Text style={{ fontSize: 12, color: color.muted }}>지역 목록을 불러오는 중…</Text>;

  const gus = regions.sigungu.filter((g) => g.sidoCode === curSido);
  const dongs = regions.dongs.filter((d) => d.sigunguCode === curGu);
  const toggle = (code: string) => {
    if (value.includes(code)) onChange(value.filter((c) => c !== code));
    else if (max === 1) onChange([code]);
    else if (value.length < max) onChange([...value, code]);
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Select
          label="시·도 선택"
          value={curSido}
          options={regions.sido.map((x) => ({ value: x.code, label: x.name }))}
          onChange={(v) => {
            setSido(String(v));
            setGu("__none");
          }}
          style={{ flex: 2 }}
        />
        <Select label="시·군·구 선택" value={gus.some((g) => g.code === curGu) ? curGu : null} placeholder="시·군·구" options={gus.map((g) => ({ value: g.code, label: g.name }))} onChange={(v) => setGu(String(v))} style={{ flex: 3 }} />
      </View>
      {dongs.length > 0 && (
        <ScrollView style={{ maxHeight: 176 }} nestedScrollEnabled>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {dongs.map((d) => (
              <Chip key={d.code} label={d.name} on={value.includes(d.code)} onPress={() => toggle(d.code)} />
            ))}
          </View>
        </ScrollView>
      )}
      {value.length > 0 && <Text style={{ fontSize: 12, color: color.sub }}>선택: {value.map((c) => R.dongFullLabel(regions, c)).join(", ")}</Text>}
    </View>
  );
}
