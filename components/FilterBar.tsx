"use client";

import { useEffect, useRef, useState } from "react";
import { searchPlaces, type PlaceHit } from "@/lib/kakao";
import { walkMinToM } from "@/lib/filter";
import { useAuth } from "./AuthProvider";
import { KIND_META, KIND_ORDER } from "@/lib/kinds";
import { chip, input, primaryBtn, select, TIMES } from "@/lib/ui";
import { LocateIcon, MapPinIcon } from "./icons";
import { WALK_STEPS } from "@/lib/widen";
import { AGES, type Day, type FacilityKind, type Filters } from "@/lib/types";

export interface QuickPlace {
  label: string;
  lat: number;
  lng: number;
}

type Section = "age" | "kind" | "time" | "place";

interface Props {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
  pickMode: boolean;
  onPickMode: (on: boolean) => void;
  resultCount: number;
  /** 지도에 데이터가 있는 시설 종류 (없는 종류는 선택지에서 숨긴다) */
  availableKinds: FacilityKind[];
  /** 조건을 바꿨지만 아직 검색을 누르지 않은 상태 */
  dirty: boolean;
  /** patch 를 주면 그 값까지 반영해 바로 검색한다 (입력한 장소 이름 등) */
  onSearch: (patch?: Partial<Filters>) => void;
  /** 관심 지역(행정동) 빠른 선택 */
  quickPlaces: QuickPlace[];
  /** 장소 검색 기준점 (지도 중심) */
  searchCenter: { lat: number; lng: number };
  /** 조건 패널이 열리고 닫힐 때 (떠 있는 AI 버튼을 숨기는 데 쓴다) */
  onPanelChange?: (open: boolean) => void;
}

const DAYS: { id: Day; label: string }[] = [
  { id: "weekday", label: "평일" },
  { id: "sat", label: "토요일" },
  { id: "sun", label: "일요일" },
];

const dayLabel = (d: Day) => DAYS.find((x) => x.id === d)!.label;

export default function FilterBar({
  filters,
  onChange,
  pickMode,
  onPickMode,
  resultCount,
  availableKinds,
  dirty,
  onSearch,
  quickPlaces,
  searchCenter,
  onPanelChange,
}: Props) {
  const [open, setOpen] = useState<Section | null>(null);
  useEffect(() => onPanelChange?.(open !== null), [open, onPanelChange]);
  // '지도에서 찍기'를 켜면 패널을 접어 지도를 보이게 한다
  useEffect(() => {
    if (pickMode) setOpen(null);
  }, [pickMode]);
  // 장소 입력칸 (패널의 '이 조건으로 검색'도 입력한 글을 반영하도록 여기서 들고 있다)
  const [placeQ, setPlaceQ] = useState("");
  const [placeMsg, setPlaceMsg] = useState<string | null>(null);

  const toggle = (s: Section) => {
    setOpen((cur) => (cur === s ? null : s));
    if (s !== "place") onPickMode(false);
  };

  const search = async () => {
    // 장소 이름만 쳐 놓고 목록에서 고르지 않았으면 첫 결과로 정한다
    let patch: Partial<Filters> | undefined;
    if (open === "place" && placeQ.trim().length >= 2) {
      const hit = (await searchPlaces(placeQ.trim(), searchCenter).catch(() => []))[0];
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
    <div className="bg-stone-100 pt-[env(safe-area-inset-top)]">
      <div className="flex h-12 items-center justify-between gap-2 px-4">
        <h1 className="shrink-0 text-[22px] font-extrabold tracking-[-0.035em] text-stone-900">돌봄지도</h1>
        <span className="min-w-0 truncate text-[13px] text-stone-500" aria-live="polite">
          {dirty ? (
            <span className="font-semibold text-amber-700">조건이 바뀌었어요 · 검색을 눌러 주세요</span>
          ) : (
            <>
              이용 가능 <b className="num text-[17px] font-extrabold text-emerald-700">{resultCount}</b>곳
            </>
          )}
        </span>
      </div>

      <div className="flex items-center gap-1.5 pb-2.5 pl-4 pr-4">
        <div className="-ml-4 flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-0.5 pl-4 scrollbar-none">
          <SummaryChip active={open === "age"} filled={filters.age !== null} onClick={() => toggle("age")}>
            {filters.age === null ? "아이 나이" : `만 ${filters.age}세`}
          </SummaryChip>
          <SummaryChip active={open === "kind"} filled={filters.kinds.length > 0} onClick={() => toggle("kind")}>
            {filters.kinds.length === 0 ? "시설 종류" : filters.kinds.map((k) => KIND_META[k].label).join("·")}
          </SummaryChip>
          <SummaryChip active={open === "time"} filled onClick={() => toggle("time")}>
            {dayLabel(filters.day)} {filters.start}–{filters.end}
          </SummaryChip>
          <SummaryChip active={open === "place"} filled={!!filters.center} onClick={() => toggle("place")}>
            {filters.center ? `${filters.center.label} · 도보 ${walkMin}분` : "선호 위치"}
          </SummaryChip>
        </div>
        <button
          onClick={search}
          className={`h-8 shrink-0 whitespace-nowrap rounded-full bg-emerald-600 px-3.5 text-[13px] font-bold text-white transition hover:bg-emerald-700 active:scale-[0.97] ${
            dirty ? "ring-3 ring-emerald-100" : ""
          }`}
        >
          검색
        </button>
      </div>

      {open && (
        <div className="mx-4 mb-3 animate-pop-in rounded-[20px] bg-white p-4 shadow-card">
          {open === "age" && (
            <div>
              <p className="mb-3 text-[13px] text-stone-500">만 나이 기준으로 이용할 수 있는 시설만 보여줘요. (만 0~8세)</p>
              <div className="flex flex-wrap gap-2">
                <button className={chip(filters.age === null)} onClick={() => onChange({ age: null })}>
                  전체
                </button>
                {AGES.map((a) => (
                  <button key={a} className={chip(filters.age === a)} onClick={() => onChange({ age: a })}>
                    만 {a}세
                  </button>
                ))}
              </div>
            </div>
          )}

          {open === "kind" && (
            <KindSection filters={filters} onChange={onChange} availableKinds={availableKinds} />
          )}

          {open === "time" && <TimeSection filters={filters} onChange={onChange} />}

          {open === "place" && (
            <PlaceSection
              filters={filters}
              onChange={onChange}
              pickMode={pickMode}
              onPickMode={onPickMode}
              quickPlaces={quickPlaces}
              searchCenter={searchCenter}
              q={placeQ}
              setQ={setPlaceQ}
              notFound={placeMsg}
              onEnter={search}
            />
          )}

          <button onClick={search} className={`${primaryBtn} mt-4`}>
            이 조건으로 검색
          </button>
          {/* 접기 손잡이: 어디를 눌러야 닫히는지 보이게 */}
          <button type="button" onClick={() => setOpen(null)} aria-label="조건 창 접기" className="mt-2 flex w-full flex-col items-center gap-1 pt-1 text-[12px] font-semibold text-stone-400 transition hover:text-stone-600">
            <span aria-hidden className="h-1 w-10 rounded-full bg-stone-300" />
            접기
          </button>
        </div>
      )}
    </div>
  );
}

function SummaryChip({
  children,
  active,
  filled,
  onClick,
}: {
  children: React.ReactNode;
  active: boolean;
  filled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-expanded={active}
      className={`inline-flex h-8 max-w-[60vw] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition active:scale-[0.97] ${
        active ? "bg-stone-900 text-white ring-3 ring-stone-200" : filled ? "bg-stone-900 text-white" : "bg-white text-stone-600 shadow-card"
      }`}
    >
      <span className="truncate">{children}</span>
      <svg aria-hidden viewBox="0 0 12 12" className={`h-2.5 w-2.5 shrink-0 transition ${active ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="m3 4.5 3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function KindSection({
  filters,
  onChange,
  availableKinds,
}: Pick<Props, "filters" | "onChange" | "availableKinds">) {
  const toggleKind = (k: FacilityKind) =>
    onChange({ kinds: filters.kinds.includes(k) ? filters.kinds.filter((x) => x !== k) : [...filters.kinds, k] });

  return (
    <div>
      <p className="mb-3 text-[13px] text-stone-500">여러 개를 고를 수 있어요. 고르지 않으면 모든 종류를 보여줘요.</p>
      <div className="flex flex-wrap gap-2">
        <button className={chip(filters.kinds.length === 0)} onClick={() => onChange({ kinds: [] })}>
          전체
        </button>
        {KIND_ORDER.filter((k) => availableKinds.includes(k)).map((k) => (
          <button key={k} className={chip(filters.kinds.includes(k))} onClick={() => toggleKind(k)}>
            <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: KIND_META[k].color }} />
            {KIND_META[k].label}
          </button>
        ))}
      </div>
    </div>
  );
}

function TimeSection({ filters, onChange }: Pick<Props, "filters" | "onChange">) {
  const setStart = (start: string) => {
    const idx = TIMES.indexOf(start);
    onChange({ start, ...(TIMES.indexOf(filters.end) <= idx ? { end: TIMES[Math.min(idx + 2, TIMES.length - 1)] } : {}) });
  };
  const setEnd = (end: string) => {
    const idx = TIMES.indexOf(end);
    onChange({ end, ...(TIMES.indexOf(filters.start) >= idx ? { start: TIMES[Math.max(idx - 2, 0)] } : {}) });
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {DAYS.map((d) => (
          <button key={d.id} className={chip(filters.day === d.id)} onClick={() => onChange({ day: d.id })}>
            {d.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <select aria-label="시작 시간" className={select} value={filters.start} onChange={(e) => setStart(e.target.value)}>
          {TIMES.slice(0, -1).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <span className="text-stone-400">~</span>
        <select aria-label="종료 시간" className={select} value={filters.end} onChange={(e) => setEnd(e.target.value)}>
          {TIMES.slice(1).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      <p className="rounded-[14px] bg-stone-100 p-3 text-[12px] leading-relaxed text-stone-500">
        그 시간에 운영하는 시설만 보여요. 평일 19:30 이후·주말은 야간연장형·휴일보육 어린이집만 표시돼요. 정확한 운영
        시간은 시설에 확인해 주세요.
      </p>
    </div>
  );
}

function PlaceSection({
  filters,
  onChange,
  pickMode,
  onPickMode,
  quickPlaces,
  searchCenter,
  q,
  setQ,
  notFound,
  onEnter,
}: Pick<Props, "filters" | "onChange" | "pickMode" | "onPickMode" | "quickPlaces" | "searchCenter"> & {
  q: string;
  setQ: (v: string) => void;
  notFound: string | null;
  onEnter: () => void;
}) {
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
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
  }, [q, searchCenter]);

  const useHere = () => {
    setMsg(null);
    if (!navigator.geolocation) return setMsg("이 브라우저에서는 위치를 가져올 수 없어요");
    navigator.geolocation.getCurrentPosition(
      (p) => onChange({ center: { lat: p.coords.latitude, lng: p.coords.longitude, label: "내 위치" } }),
      () => setMsg("위치 권한이 필요해요"),
      { timeout: 8000 },
    );
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onEnter();
            }
          }}
          enterKeyHint="search"
          placeholder="집·직장·역 이름 검색 (예: 시청역)"
          className={input}
        />
        {/* 목록은 패널 안에 펼친다 (패널 밖으로 넘치면 잘려 안 보이던 문제) */}
        {hits.length > 0 && (
          <ul className="mt-1.5 max-h-56 w-full animate-pop-in overflow-auto rounded-[16px] border border-stone-100 bg-white py-1">
            {hits.map((h) => (
              <li key={`${h.label}${h.lat}`}>
                <button
                  className="block w-full px-4 py-2.5 text-left hover:bg-stone-50"
                  onClick={() => {
                    onChange({ center: { lat: h.lat, lng: h.lng, label: h.label } });
                    setQ("");
                    setHits([]);
                  }}
                >
                  <span className="block text-sm font-medium text-stone-900">{h.label}</span>
                  <span className="block text-xs text-stone-500">{h.sub}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {quickPlaces.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-semibold text-stone-500">관심 지역</p>
          <div className="flex flex-wrap gap-2">
            {quickPlaces.map((p) => (
          <button
            key={p.label}
            className={chip(filters.center?.label === p.label)}
            onClick={() => onChange({ center: { lat: p.lat, lng: p.lng, label: p.label } })}
          >
            {p.label}
          </button>
        ))}
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-[13px] font-semibold text-stone-500">다른 위치</p>
        <div className="flex flex-wrap gap-2">
        <button className={chip(false)} onClick={useHere}>
          <LocateIcon className="h-4 w-4" /> 내 위치
        </button>
        <button className={chip(pickMode)} onClick={() => onPickMode(!pickMode)}>
          <MapPinIcon className="h-4 w-4" /> 지도에서 찍기
        </button>
        {filters.center && (
          <button className={chip(false)} onClick={() => onChange({ center: null })}>
            위치 해제
          </button>
        )}
        </div>
      </div>
      {pickMode && <p className="text-xs text-emerald-700">지도를 탭하면 그 위치가 선택돼요.</p>}
      {(msg || notFound) && <p className="text-xs text-red-600">{notFound ?? msg}</p>}

      <div>
        <p className="mb-2 text-[13px] font-semibold text-stone-500">이동 범위</p>
        <div className="flex flex-wrap gap-2">
          {WALK_STEPS.map((m) => (
            <button
              key={m}
              className={chip(Math.round(filters.radiusM / 67) === m)}
              onClick={() => onChange({ radiusM: walkMinToM(m) })}
            >
              도보 {m}분
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
