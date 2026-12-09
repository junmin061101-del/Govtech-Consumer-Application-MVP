"use client";

import { AlertIcon, BellIcon, ChevronRightIcon, CloseIcon, HomeIcon, PhoneIcon, RouteIcon } from "@/components/icons";
import { useState } from "react";
import type { Combo } from "@/lib/combos";
import { KIND_META } from "@/lib/kinds";
import { availability } from "@/lib/status";
import type { Facility, Match } from "@/lib/types";
import Link from "next/link";
import { agentHref } from "@/lib/benefits";
import { badge, cardList, chip, primaryBtn, secondaryBtn, sectLabel } from "@/lib/ui";
import type { WidenStep } from "@/lib/widen";
import Reviews from "./Reviews";
import BlogPosts from "./BlogPosts";
import { reviewLinks } from "@/lib/reviewLinks";

import { facts, features, fmtDist, MAX_COMPARE, weekdayHours } from "@/lib/facilityFacts";

/** 비교 담기 상태 (지도 홈이 갖고 있고 목록·상세가 같이 쓴다) */
export interface CompareState {
  ids: string[];
  toggle: (id: string) => void;
}

function CompareToggle({ id, compare }: { id: string; compare?: CompareState }) {
  if (!compare) return null;
  const on = compare.ids.includes(id);
  const full = !on && compare.ids.length >= MAX_COMPARE;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={full}
      title={full ? `최대 ${MAX_COMPARE}곳까지 비교할 수 있어요` : undefined}
      onClick={(e) => {
        e.stopPropagation();
        compare.toggle(id);
      }}
      className={`h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-[12px] font-semibold transition active:scale-95 disabled:opacity-40 ${
        on ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600"
      }`}
    >
      {on ? "비교 중" : "비교"}
    </button>
  );
}

export function StatusBadge({ facility, compact = false }: { facility: Facility; compact?: boolean }) {
  const a = availability(facility);
  return (
    <span className={badge(a.status === "available" ? "ok" : "warn")}>
      {a.label}
      {a.asOf && !compact && <span className="font-normal text-stone-500"> · {a.asOf} 기준</span>}
    </span>
  );
}

function Row({
  m,
  selected,
  onSelect,
  showBadge,
  compare,
}: {
  m: Match;
  selected: boolean;
  onSelect: (id: string) => void;
  showBadge: boolean;
  compare?: CompareState;
}) {
  const { facility: f, distanceM } = m;
  const cap = f.capacity !== null && f.enrolled !== null ? `정원 ${f.capacity} · 현원 ${f.enrolled}` : f.capacity !== null ? `정원 ${f.capacity}` : null;
  const feats = features(f);
  return (
    <li className="relative border-b border-stone-100 last:border-0">
      {/* 줄(시설 열기)과 비교 버튼은 형제로 둔다: 버튼을 줄 안에 넣으면 누를 때 상세까지 열린다 */}
      <button
        type="button"
        onClick={() => onSelect(f.id)}
        className={`-mx-4 flex w-[calc(100%+2rem)] items-center gap-3 px-4 py-3.5 text-left transition active:bg-stone-50 ${compare ? "pr-[84px]" : ""} ${
          selected ? "bg-emerald-50/60" : ""
        }`}
      >
        <span
          className="num grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-stone-100 text-[15px] font-extrabold"
          style={{ color: KIND_META[f.kind].color }}
          title={f.vacancy !== null ? `빈자리(추정) ${f.vacancy}명` : KIND_META[f.kind].label}
        >
          {f.vacancy ?? KIND_META[f.kind].short}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold text-stone-900">{f.name}</span>
          <span className="block truncate text-[13px] text-stone-500">
            {KIND_META[f.kind].label}
            {f.kind === "daycare" && f.type ? `·${f.type}` : ""}
            {fmtDist(distanceM) ? ` · ${fmtDist(distanceM)}` : ""}
          </span>
          <span className="num block truncate text-[12px] text-stone-400">
            {[cap, `평일 ${weekdayHours(f).replace(" (기본 보육시간)", "")}`].filter(Boolean).join(" · ")}
          </span>
          {(showBadge || feats.length > 0) && (
            <span className="mt-1.5 flex flex-wrap items-center gap-1">
              {showBadge && <StatusBadge facility={f} compact />}
              {feats.map((x) => (
                <span key={x} className={badge()}>
                  {x}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      <span className="absolute right-0 top-1/2 -translate-y-1/2">
        <CompareToggle id={f.id} compare={compare} />
      </span>
    </li>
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
  matches: Match[];
  /** 정원이 찬 시설 (빈자리 알림 대상). 기능이 꺼져 있으면 빈 배열 */
  full: Match[];
  combos: Combo[];
  /** 결과 없음 화면의 '범위 넓혀 다시 찾기' 선택지 */
  widen: WidenStep[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onWiden: (step: WidenStep) => void;
  /** 조건으로 빈자리 알림 받기. null 이면 숨김 */
  onAlert: (() => void) | null;
  showBadge: boolean;
  compare?: CompareState;
}) {
  const [showFull, setShowFull] = useState(false);

  if (matches.length === 0) {
    return (
      <div className="space-y-4 px-4 py-6 text-sm text-stone-600">
        {combos.length > 0 ? (
          <ComboList combos={combos} onSelect={onSelect} />
        ) : (
          <div className="text-center">
            <p className="font-semibold text-stone-800">조건에 맞는 곳이 없어요</p>
            <p className="mt-1">야간·주말은 운영 정보가 확인된 시설만 보여요.</p>
          </div>
        )}
        {widen.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-stone-500">범위 넓혀 다시 찾기</p>
            <div className="flex flex-wrap gap-2">
              {widen.map((w) => (
                <button key={w.dimension} className={chip(false)} onClick={() => onWiden(w)}>
                  {w.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {onAlert && (
          <button onClick={onAlert} className={primaryBtn}>
            <BellIcon className="h-5 w-5" /> 이 조건으로 빈자리 알림 받기
          </button>
        )}
        {full.length > 0 && <FullList full={full} selectedId={selectedId} onSelect={onSelect} compare={compare} />}
      </div>
    );
  }
  return (
    <>
      <div className="px-4 pb-4">
        <p className={sectLabel}>
          조건에 맞는 곳
          <span className="num font-medium text-stone-400">{matches.length}곳 · 가까운 순</span>
        </p>
        <ul className={cardList}>
        {matches.map((m) => (
          <Row key={m.facility.id} m={m} selected={m.facility.id === selectedId} onSelect={onSelect} showBadge={showBadge} compare={compare} />
        ))}
        </ul>
      </div>
      {full.length > 0 && (
        <div className="border-t border-stone-200 px-4 py-3">
          <button className="text-xs font-medium text-stone-600" onClick={() => setShowFull((v) => !v)}>
            정원이 찬 곳 {full.length}곳 {showFull ? "접기 ▴" : "보기 ▾"} · 빈자리 알림을 받을 수 있어요
          </button>
          {showFull && <FullList full={full} selectedId={selectedId} onSelect={onSelect} compare={compare} />}
        </div>
      )}
    </>
  );
}

function FullList({
  full,
  selectedId,
  onSelect,
  compare,
}: {
  full: Match[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  compare?: CompareState;
}) {
  return (
    <ul className={`${cardList} mt-2`}>
      {full.slice(0, 30).map((m) => (
        <Row key={m.facility.id} m={m} selected={m.facility.id === selectedId} onSelect={onSelect} showBadge compare={compare} />
      ))}
    </ul>
  );
}

function ComboList({ combos, onSelect }: { combos: Combo[]; onSelect: (id: string) => void }) {
  return (
    <div className="space-y-2">
      <p className="font-semibold text-stone-800">한 곳으로는 어렵지만, 두 곳을 이어서 맡길 수 있어요</p>
      <ul className="space-y-2">
        {combos.map((c) => (
          <li key={`${c.first.id}-${c.second.id}`} className="rounded-[20px] bg-white p-4 shadow-card">
            <button className="block w-full text-left" onClick={() => onSelect(c.first.id)}>
              <span className="text-xs text-stone-500">~{c.handoff}</span>{" "}
              <span className="font-semibold text-stone-900">{c.first.name}</span>
            </button>
            <p className="my-1 pl-3 text-xs text-stone-500">↓ 도보 약 {c.transferMin}분 ({fmtDist(c.transferM)}, 직선거리 기준)</p>
            <button className="block w-full text-left" onClick={() => onSelect(c.second.id)}>
              <span className="text-xs text-stone-500">{c.handoff}~</span>{" "}
              <span className="font-semibold text-stone-900">{c.second.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-stone-500">이동은 보호자가 맡는다고 가정했어요. 두 시설 모두 운영 시간을 꼭 확인해 주세요.</p>
    </div>
  );
}

/** 시설 종류별 신청 단계와 준비 서류 (상세의 단계 가이드) */
function applySteps(f: Facility): { steps: string[]; docs: string[] } {
  if (f.kind === "daycare") {
    return {
      steps: [
        "아이사랑에 로그인해요 (간편인증·인증서·아이디)",
        "등록대기 아동등록으로 아이를 먼저 등록해요",
        `등록대기 신청에서 '${f.name}'을(를) 검색해 신청해요`,
        "우선순위(맞벌이·다자녀 등)를 고르고 증빙을 확인해요",
        "신청현황에서 대기 순번을 확인하고, 자리가 나면 연락을 받아요",
      ],
      docs: ["보호자 본인 인증", "맞벌이: 부모 각각 재직·사업 증빙", "다자녀·형제 재원: 가족관계 서류", "수급·차상위·한부모·장애: 해당 증명"],
    };
  }
  if (f.kind === "kindergarten") {
    return {
      steps: ["처음학교로에 로그인해요", `'${f.name}' 모집 요강과 일정을 확인해요`, "기간 안에 일반·우선모집을 신청해요", "선발 결과를 확인하고 등록해요"],
      docs: ["보호자 본인 인증", "우선모집 대상이면 해당 증빙"],
    };
  }
  return {
    steps: ["시설에 전화로 이용 대상·자리 여부를 물어요", "방문 상담 일정을 잡아요", "시설 안내에 따라 이용 신청서를 내요"],
    docs: ["시설에서 안내하는 서류 (대상 확인용 증빙 등)"],
  };
}

export function FacilityDetail({
  match,
  age,
  onClose,
  onAlert,
  compare,
}: {
  match: Match;
  age: number | null;
  onClose: () => void;
  /** 이 시설 빈자리 알림 받기. null 이면 숨김 */
  onAlert: (() => void) | null;
  compare?: CompareState;
}) {
  const [more, setMore] = useState(false);
  const { facility: f, hours } = match;
  const meta = KIND_META[f.kind];
  const dial = f.phone.replace(/[^0-9+]/g, "");
  const guide = applySteps(f);

  return (
    <div className="space-y-3 p-4">
      {/* 요약 헤더 카드 */}
      <section className="animate-pop-in rounded-[22px] bg-white p-5 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: meta.color }}>
                {meta.label}
              </span>
              {f.kind === "daycare" && f.type && <span className={badge()}>{f.type}</span>}
              <StatusBadge facility={f} />
            </div>
            <h2 className="mt-2 text-[22px] font-extrabold leading-tight text-stone-900">{f.name}</h2>
            <p className="mt-1 select-text text-[14px] text-stone-500">{f.address.replace("서울특별시 ", "")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <CompareToggle id={f.id} compare={compare} />
            <button onClick={onClose} aria-label="닫기" className="-mr-2 grid h-10 w-10 place-items-center rounded-[12px] text-stone-500 hover:bg-stone-100">
              <CloseIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-[14px] bg-stone-100 p-3.5">
            <dt className="text-[12px] text-stone-500">빈자리{f.vacancy !== null && "(추정)"}</dt>
            {f.vacancy !== null ? (
              <>
                <dd className="num text-[28px] font-extrabold leading-tight text-emerald-700">
                  {f.vacancy}
                  <span className="text-[15px] font-bold">명</span>
                </dd>
                <dd className="num text-[12px] text-stone-500">
                  정원 {f.capacity} · 현원 {f.enrolled}
                </dd>
              </>
            ) : (
              <>
                <dd className="text-[17px] font-bold text-stone-700">정보 없음</dd>
                <dd className="text-[12px] text-stone-500">시설에 직접 문의</dd>
              </>
            )}
          </div>
          <div className="rounded-[14px] bg-stone-100 p-3.5">
            <dt className="text-[12px] text-stone-500">요청 시간대</dt>
            <dd className={`text-[15px] font-bold leading-snug ${hours.confidence === "needs-check" ? "text-amber-700" : "text-stone-900"}`}>
              {hours.confidence === "needs-check" && <AlertIcon className="mb-0.5 mr-1 inline h-4 w-4" />}
              {hours.label}
            </dd>
            <dd className="text-[12px] text-stone-500">{age !== null ? `만 ${age}세 이용 가능` : `대상 만 ${meta.ages[0]}~${meta.ages[1]}세`}</dd>
          </div>
        </dl>

        {onAlert && (
          <button onClick={onAlert} className={`${secondaryBtn} mt-3 w-full`}>
            <BellIcon className="h-5 w-5" /> 이 시설 빈자리 알림 받기
          </button>
        )}
      </section>

      {/* 정보·운영시간 표 */}
      <section className="rounded-[20px] bg-white p-5 shadow-card">
        <h3 className="mb-3 text-[15px] font-bold">시설 정보</h3>
        <dl className="divide-y divide-white overflow-hidden rounded-[14px] bg-stone-100">
          {facts(match)
            .filter((x) => more || ["kind", "features", "capacity", "hours", "ages"].includes(x.key))
            .map((x) => (
              <div key={x.key} className="grid grid-cols-[6.5rem_1fr] gap-2 px-4 py-2.5">
                <dt className="text-[13px] text-stone-500">{x.label}</dt>
                <dd className="num select-text text-[13px] font-semibold text-stone-800">{x.value}</dd>
              </div>
            ))}
        </dl>
        <button type="button" onClick={() => setMore((v) => !v)} className="mt-2 w-full py-1.5 text-center text-[13px] font-semibold text-stone-500">
          {more ? "정보 접기 ▴" : "정보 더보기 ▾"}
        </button>
        <p className="text-[12px] leading-relaxed text-stone-400">
          {f.vacancy !== null
            ? `빈자리는 정원과 현원 차이로 계산한 추정치예요(기준일 ${f.asOf || "-"}). 연령별 정원·대기 순번에 따라 실제 입소는 다를 수 있으니 신청 전 시설에 확인해 주세요.`
            : "이 시설은 정원·빈자리 공개 정보가 없어요. 이용 가능 여부와 운영 시간은 시설에 확인해 주세요."}
          {f.kind === "localcenter" && " 지역아동센터는 이용 대상 기준이 있을 수 있어 시설에 먼저 문의해 주세요."}
          {f.source === "childcare-sheet" && " 이 시설은 월 1회 공개 자료라 현원이 최근과 다를 수 있고, 연령별 반·입소대기 정보는 아직 없어요."}
        </p>
      </section>

      {/* 단계별 신청 가이드 */}
      <section className="rounded-[20px] bg-white p-5 shadow-card">
        <h3 className="mb-4 text-[15px] font-bold">이렇게 신청해요</h3>
        <ol className="relative space-y-4">
          {guide.steps.map((step, i) => (
            <li key={step} className="relative flex gap-3">
              {i < guide.steps.length - 1 && <span aria-hidden className="absolute left-[13px] top-7 h-[calc(100%-4px)] w-[2px] bg-stone-100" />}
              <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-stone-900 text-[13px] font-bold text-white">{i + 1}</span>
              <p className="pt-1 text-[14px] leading-snug text-stone-800">{step}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 rounded-[14px] bg-stone-100 p-4">
          <p className="mb-2 text-[13px] font-bold text-stone-700">준비 서류</p>
          <ul className="space-y-1 text-[13px] text-stone-600">
            {guide.docs.map((d) => (
              <li key={d}>· {d}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* AI 와 함께 신청 + 공식 링크 */}
      <section className="space-y-2">
        <Link href={agentHref({ targetType: "facility", targetId: f.id, name: f.name, action: "apply" })} className={primaryBtn}>
          AI와 함께 신청하기
        </Link>
        {meta.apply && (
          <a href={meta.apply.url} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} w-full`}>
            {meta.apply.label}
          </a>
        )}
        <ul className={cardList}>
          {[
            ...(dial ? [{ href: `tel:${dial}`, icon: <PhoneIcon className="h-5 w-5" />, label: "전화 문의", sub: f.phone, ext: false }] : []),
            ...(f.homepage ? [{ href: f.homepage, icon: <HomeIcon className="h-5 w-5" />, label: "시설 홈페이지", sub: null, ext: true }] : []),
            {
              href: `https://map.kakao.com/link/to/${encodeURIComponent(f.name)},${f.lat},${f.lng}`,
              icon: <RouteIcon className="h-5 w-5" />,
              label: "길찾기",
              sub: "카카오맵",
              ext: true,
            },
          ].map((l) => (
            <li key={l.label} className="border-b border-stone-100 last:border-0">
              <a
                href={l.href}
                {...(l.ext ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="-mx-4 flex items-center gap-3 px-4 py-3.5 transition active:bg-stone-50"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-stone-100 text-stone-600">{l.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-stone-900">{l.label}</span>
                  {l.sub && <span className="num block text-[12px] text-stone-400">{l.sub}</span>}
                </span>
                <ChevronRightIcon className="h-4 w-4 text-stone-300" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* 후기·평판 */}
      <section className="space-y-2.5 rounded-[20px] bg-white p-5 shadow-card">
        <h3 className="text-[15px] font-bold">후기·평판</h3>
        <div className="flex gap-2">
          {reviewLinks(f).map((l) => (
            <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className={`${chip(false, "sm")} flex-1 border border-stone-200`}>
              {l.label}
            </a>
          ))}
        </div>
        <BlogPosts key={f.id} name={f.name} address={f.address} />
        <p className="text-[11px] leading-snug text-stone-400">외부 사이트로 이동해요. 블로그 후기는 개인 의견이며 협찬 글이 섞여 있을 수 있어요.</p>
      </section>

      <Reviews facilityId={f.id} />
    </div>
  );
}
