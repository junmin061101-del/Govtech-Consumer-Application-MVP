"use client";

import { useEffect, useState } from "react";
import { loadRegions, type RegionsPayload } from "@/lib/regions";
import { chip, select } from "@/lib/ui";

export function useRegions() {
  const [regions, setRegions] = useState<RegionsPayload | null>(null);
  useEffect(() => {
    loadRegions()
      .then(setRegions)
      .catch(() => setRegions(null));
  }, []);
  return regions;
}

/** 시·도 → 시·군·구 → 행정동 선택. max 개까지 고를 수 있다. */
export function DongPicker({
  value,
  onChange,
  max = 1,
}: {
  value: string[];
  onChange: (codes: string[]) => void;
  max?: number;
}) {
  const regions = useRegions();
  const firstGu = regions?.dongs.find((d) => d.code === value[0])?.sigunguCode;
  const [sido, setSido] = useState<string>("");
  const [gu, setGu] = useState<string>("");
  const curGu = gu || firstGu || "";
  const curSido = sido || curGu.slice(0, 2) || "11";

  if (!regions) return <p className="text-xs text-stone-500">지역 목록을 불러오는 중…</p>;

  const gus = regions.sigungu.filter((g) => g.sidoCode === curSido);
  const dongs = regions.dongs.filter((d) => d.sigunguCode === curGu);
  const toggle = (code: string) => {
    if (value.includes(code)) onChange(value.filter((c) => c !== code));
    else if (max === 1) onChange([code]);
    else if (value.length < max) onChange([...value, code]);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
        <select
          aria-label="시·도 선택"
          className={`${select} w-full`}
          value={curSido}
          onChange={(e) => {
            setSido(e.target.value);
            setGu("__none");
          }}
        >
          {regions.sido.map((x) => (
            <option key={x.code} value={x.code}>
              {x.name}
            </option>
          ))}
        </select>
        <select aria-label="시·군·구 선택" className={`${select} w-full`} value={gus.some((g) => g.code === curGu) ? curGu : ""} onChange={(e) => setGu(e.target.value)}>
          <option value="">시·군·구</option>
          {gus.map((g) => (
            <option key={g.code} value={g.code}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      {dongs.length > 0 && (
        <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
          {dongs.map((d) => (
            <button key={d.code} type="button" className={chip(value.includes(d.code))} onClick={() => toggle(d.code)}>
              {d.name}
            </button>
          ))}
        </div>
      )}
      {value.length > 0 && (
        <p className="text-xs text-stone-600">
          선택:{" "}
          {value
            .map((c) => {
              const d = regions.dongs.find((x) => x.code === c);
              const g = regions.sigungu.find((x) => x.code === d?.sigunguCode);
              const sd = d && !d.code.startsWith("11") ? regions.sido.find((x) => x.code === d.code.slice(0, 2))?.name.replace(/(특별자치시|특별자치도|통합특별시|특별시|광역시|도)$/, "") : "";
              return d ? `${sd ? `${sd} ` : ""}${g?.name ?? ""} ${d.name}` : c;
            })
            .join(", ")}
        </p>
      )}
    </div>
  );
}
