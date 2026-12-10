"use client";

// 혜택 탭: 회원이 알려 준 가족 정보(아이 나이·동네 + 선택 정보)로 받을 수 있는 공공 혜택 1차 후보를 보여 준다.
// 버튼은 AI 상담(/agent?targetType=benefit&targetId=…&action=…)으로 넘긴다. 최종 자격은 담당 기관 판정.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import PageShell from "@/components/PageShell";
import Sheet from "@/components/Sheet";
import { ChevronRightIcon, CloseIcon, LinkIcon } from "@/components/icons";
import SIGUNGU from "@/data/regions/sigungu-kr.json";
import {
  agentHref,
  CHECK_CAUSE_LABEL,
  FAMILY_FIELD_LABEL,
  HOUSEHOLD_OPTIONS,
  INCOME_OPTIONS,
  SCOPE_LABEL,
  ONCE_FIELDS,
  onceAnswersHeaders,
  readOnceAnswers,
  SOURCE_LABEL,
  type BenefitDetail,
  type BenefitFilter,
  type BenefitItem,
  type BenefitProfile,
  type BenefitsResponse,
  type HouseholdId,
  type OnceAnswers,
  writeOnceAnswers,
} from "@/lib/benefits";
import { ageText } from "@/lib/profile";
import { api, badge, card, cardList, chip, inset, primaryBtn, sectLabel, select } from "@/lib/ui";

const PAGE = 30;
const NAME_OF = new Map(Object.entries(SIGUNGU as Record<string, string>).map(([name, code]) => [code, name]));
const regionName = (code: string) => (NAME_OF.get(code) ?? code).split(" ").slice(-1)[0];

/** 시도별 시군구 목록 (선택 상자용) */
const SIDO_GROUPS = (() => {
  const g = new Map<string, { code: string; name: string }[]>();
  for (const [name, code] of Object.entries(SIGUNGU as Record<string, string>)) {
    const [sido, ...rest] = name.split(" ");
    if (!rest.length) continue;
    g.set(sido, [...(g.get(sido) ?? []), { code, name: rest.join(" ") }]);
  }
  return [...g].map(([sido, list]) => ({ sido, list: list.sort((a, b) => a.name.localeCompare(b.name, "ko")) }));
})();

const FILTERS: { id: BenefitFilter; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "ELIGIBLE", label: "신청 가능" },
  { id: "CHECK", label: "확인 필요" },
  { id: "NEW", label: "신규" },
  { id: "NOT_MATCHED", label: "맞지 않음" },
];

const ONCE_QUESTION: Record<(typeof ONCE_FIELDS)[number], string> = {
  childcare: "아이가 어린이집·유치원에 다니나요?",
  insured: "부모님 중 고용보험에 가입된 분이 있나요?",
  citizen: "아이가 대한민국 국적인가요?",
};

export default function BenefitsPage() {
  const { profile: member, loading } = useAuth();
  const [data, setData] = useState<BenefitsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<BenefitFilter>("ALL");
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<OnceAnswers>({});
  useEffect(() => setAnswers(readOnceAnswers()), []);
  const answerKey = JSON.stringify(answers);

  const load = useCallback(() => {
    setError(null);
    api<BenefitsResponse>("/api/benefits", { headers: onceAnswersHeaders(JSON.parse(answerKey)) })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [answerKey]);
  const answer = (k: keyof OnceAnswers, v: boolean | undefined) => {
    const next = { ...answers, [k]: v };
    if (v === undefined) delete next[k];
    setAnswers(next);
    writeOnceAnswers(next);
  };
  useEffect(() => {
    if (member) load();
  }, [member, load]);

  const list = useMemo(() => {
    const items = data?.items ?? [];
    if (filter === "ELIGIBLE") return items.filter((i) => i.status === "ELIGIBLE");
    if (filter === "CHECK") return items.filter((i) => i.status === "CHECK");
    if (filter === "NEW") return items.filter((i) => i.isNew);
    if (filter === "NOT_MATCHED") return data?.notMatched ?? [];
    return items;
  }, [data, filter]);

  if (loading || !member) return <PageShell title="혜택" back={null}>불러오는 중…</PageShell>;

  const pick = (f: BenefitFilter) => {
    setFilter(f);
    setShown(PAGE);
  };
  const p = data?.profile;
  const missing = p ? [p.household === null && "가구 상황", p.income === "UNKNOWN" && "소득 구간", p.pregnant === null && "임신 여부"].filter(Boolean) : [];

  return (
    <PageShell title="혜택" back={null}>
      <p className="px-1 text-[14px] text-stone-500">우리 가족 정보로 고른 공공 혜택이에요. 최종 자격은 담당 기관이 정해요.</p>

      {/* 상단 요약: 신청 가능 · 확인 필요 · 신규 */}
      <section className={`${card} grid grid-cols-3 divide-x divide-stone-100 py-4`} aria-label="혜택 요약">
        {(
          [
            ["ELIGIBLE", "신청 가능", data?.counts.eligible, "text-emerald-700"],
            ["CHECK", "확인 필요", data?.counts.check, "text-stone-900"],
            ["NEW", "신규 혜택", data?.counts.new, "text-stone-900"],
          ] as const
        ).map(([id, label, n, tone]) => (
          <button key={id} type="button" onClick={() => pick(id)} aria-pressed={filter === id} className="flex flex-col items-center gap-0.5 px-2 transition active:scale-[0.97]">
            <span className={`num text-[24px] font-extrabold tracking-[-0.03em] ${tone}`}>{n ?? "–"}</span>
            <span className={`text-[12px] font-semibold ${filter === id ? "text-stone-900" : "text-stone-500"}`}>{label}</span>
          </button>
        ))}
      </section>

      {/* 판정에 쓴 정보 + 선택 정보 입력 */}
      <button type="button" onClick={() => setEditing(true)} className={`${card} flex w-full items-center gap-3 p-4 text-left transition active:bg-stone-50`}>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-stone-900">
            {data ? data.used.regionCodes.map(regionName).join("·") || "지역 미설정" : "…"}
            <span className="font-semibold text-stone-400"> · </span>
            {member.children.length ? data?.used.childMonths.map(ageText).join(", ") : "아이 정보 없음"}
          </p>
          <p className="mt-0.5 truncate text-[13px] text-stone-500">
            {missing.length ? `${missing.join("·")}을 알려 주면 '확인 필요'가 줄어요` : "선택 정보까지 반영했어요 · 눌러서 수정"}
          </p>
        </div>
        <span className="shrink-0 text-[13px] font-semibold text-emerald-700">{missing.length ? "정보 입력" : "수정"}</span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-300" />
      </button>

      <OnceQuestions data={data} answers={answers} onAnswer={answer} />

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pt-1 [scrollbar-width:none]" role="tablist" aria-label="혜택 필터">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => pick(f.id)} className={chip(filter === f.id, "sm")}>
            {f.label}
          </button>
        ))}
      </div>

      {error && (
        <div className={`${card} p-4 text-[14px] text-stone-600`}>
          {error}{" "}
          <button type="button" onClick={load} className="font-semibold text-emerald-700">
            다시 시도
          </button>
        </div>
      )}

      {data && list.length === 0 && (
        <div className={`${card} p-6 text-center text-[14px] text-stone-500`}>
          {data.items.length === 0 ? "아직 불러온 혜택이 없어요. 공공 혜택은 매일 새벽에 새로 모아요." : "이 조건에 맞는 혜택이 없어요."}
        </div>
      )}

      {list.length > 0 && (
        <>
          <div className={sectLabel}>
            <span>{FILTERS.find((f) => f.id === filter)?.label} {list.length}건</span>
            {data?.asOf && <span className="font-medium">{data.asOf.slice(5, 10).replace("-", ".")} 기준</span>}
          </div>
          <ul className={cardList}>
            {list.slice(0, shown).map((b, i) => (
              <BenefitRow key={b.id} b={b} first={i === 0} onOpen={() => setOpenId(b.id)} />
            ))}
          </ul>
          {shown < list.length && (
            <button type="button" onClick={() => setShown((n) => n + PAGE)} className="h-12 w-full rounded-[16px] text-[14px] font-semibold text-stone-600 transition hover:bg-white">
              더 보기 ({list.length - shown}건)
            </button>
          )}
        </>
      )}

      {editing && p && (
        <ProfileSheet
          initial={p}
          defaultRegion={data?.used.regionCodes ?? []}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            load();
          }}
        />
      )}
      {openId && <DetailSheet id={openId} answers={answers} onClose={() => setOpenId(null)} />}
    </PageShell>
  );
}

/** 여러 혜택이 같이 기다리는 가족 사실은 한 번만 묻는다 (정책마다 같은 질문 반복 X) */
function OnceQuestions({ data, answers, onAnswer }: { data: BenefitsResponse | null; answers: OnceAnswers; onAnswer: (k: keyof OnceAnswers, v: boolean | undefined) => void }) {
  const waiting = new Map((data?.familyQuestions ?? []).map((q) => [q.field, q.count]));
  const fields = ONCE_FIELDS.filter((k) => waiting.has(k) || typeof answers[k] === "boolean");
  const profileAsks = (data?.familyQuestions ?? []).filter((q) => !(ONCE_FIELDS as readonly string[]).includes(q.field));
  if (!fields.length && !profileAsks.length) return null;
  return (
    <section className={`${card} p-4`} aria-label="한 번에 답하기">
      <p className="text-[14px] font-bold text-stone-900">한 번 답하면 여러 혜택이 함께 판정돼요</p>
      <p className="mt-0.5 text-[12px] text-stone-500">답은 이 화면에서만 쓰고 저장하지 않아요. 창을 닫으면 지워져요.</p>
      {fields.map((k) => (
        <div key={k} className="mt-3">
          <p className="text-[13px] font-semibold text-stone-800">
            {ONCE_QUESTION[k]}
            {waiting.get(k) ? <span className="font-medium text-stone-400"> · 혜택 {waiting.get(k)}개</span> : null}
          </p>
          <div className="mt-1.5 flex gap-2">
            {(
              [
                [true, "예"],
                [false, "아니오"],
                [undefined, "모름"],
              ] as const
            ).map(([v, label]) => (
              <button key={label} type="button" aria-pressed={answers[k] === v} onClick={() => onAnswer(k, v)} className={chip(answers[k] === v, "sm")}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {profileAsks.length > 0 && (
        <p className="mt-3 text-[12px] text-stone-500">
          위 &apos;정보 입력&apos;에서 {profileAsks.map((q) => `${FAMILY_FIELD_LABEL[q.field]}(${q.count})`).join(" · ")}를 알려 주면 더 판정돼요.
        </p>
      )}
    </section>
  );
}

function StatusBadges({ b }: { b: BenefitItem }) {
  return (
    <span className="flex shrink-0 gap-1">
      {b.isNew && <span className={badge("plain")}>신규</span>}
      <span className={badge(b.status === "ELIGIBLE" ? "ok" : "warn")}>{b.status === "ELIGIBLE" ? "신청 가능" : b.status === "INELIGIBLE" ? "맞지 않음" : "확인 필요"}</span>
    </span>
  );
}

function BenefitRow({ b, first, onOpen }: { b: BenefitItem; first: boolean; onOpen: () => void }) {
  return (
    <li className={`py-4 ${first ? "" : "border-t border-stone-100"}`}>
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-[15px] font-bold leading-snug text-stone-900">{b.name}</p>
          <StatusBadges b={b} />
        </div>
        <p className="mt-1 text-[12px] text-stone-500">
          {b.agency} · {SCOPE_LABEL[b.scope]} · {SOURCE_LABEL[b.source]}
        </p>
        <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-stone-600">{b.summary}</p>
        {b.status === "INELIGIBLE" && b.notMet?.length ? (
          <p className="mt-1.5 text-[12px] font-semibold text-stone-500">원문 조건과 맞지 않아요: {b.notMet.join(" · ")}</p>
        ) : (
          b.checks.length > 0 && <p className="mt-1.5 text-[12px] font-semibold text-amber-700">확인할 것: {b.checks.join(" · ")}</p>
        )}
        {b.status === "CHECK" && b.checkCause && <p className="mt-1 text-[12px] text-stone-500">{CHECK_CAUSE_LABEL[b.checkCause]}</p>}
      </button>
      <div className="mt-3 flex gap-2">
        <Link
          href={agentHref({ targetType: "benefit", targetId: b.id, name: b.name, action: b.status === "ELIGIBLE" ? "apply" : "check" })}
          className={`inline-flex h-9 items-center rounded-[12px] px-3.5 text-[13px] font-bold transition active:scale-[0.97] ${
            b.status === "ELIGIBLE" ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-stone-900 text-white hover:bg-stone-800"
          }`}
        >
          {b.status === "ELIGIBLE" ? "AI로 신청하기" : "AI로 자격 확인하기"}
        </Link>
        <button type="button" onClick={onOpen} className="inline-flex h-9 items-center rounded-[12px] bg-stone-100 px-3.5 text-[13px] font-semibold text-stone-700 transition hover:bg-stone-200">
          자세히
        </button>
      </div>
    </li>
  );
}

function DetailSheet({ id, answers, onClose }: { id: string; answers: OnceAnswers; onClose: () => void }) {
  const answerKey = JSON.stringify(answers);
  const [d, setD] = useState<BenefitDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ benefit: BenefitDetail }>(`/api/benefits/${encodeURIComponent(id)}`, { headers: onceAnswersHeaders(JSON.parse(answerKey)) })
      .then((r) => setD(r.benefit))
      .catch((e: Error) => setError(e.message));
  }, [id, answerKey]);
  const ymd = d?.asOf && /^\d{8}$/.test(d.asOf) ? `${d.asOf.slice(0, 4)}.${d.asOf.slice(4, 6)}.${d.asOf.slice(6)}` : "";

  return (
    <Sheet onClose={onClose} label="혜택 자세히" height="85dvh">
      <div className="flex items-start gap-2 px-5 pb-3 pt-5">
        <h2 className="min-w-0 flex-1 text-[19px] font-extrabold leading-snug tracking-[-0.02em]">{d?.name ?? "불러오는 중…"}</h2>
        <button type="button" onClick={onClose} aria-label="닫기" className="-mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-500 hover:bg-stone-100">
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-5 pb-5">
        {error && <p className="text-[14px] text-stone-600">{error}</p>}
        {d && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadges b={d} />
              <span className="text-[12px] text-stone-500">
                {d.agency} · {SCOPE_LABEL[d.scope]}
              </span>
            </div>
            {d.eligibility && !d.eligibility.noRules ? (
              <EligibilityCard e={d.eligibility} />
            ) : (
              d.checks.length > 0 && <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-800">확인할 것: {d.checks.join(" · ")}</p>
            )}
            {(
              [
                ["지원 대상", d.target],
                ["선정 기준", d.criteria],
                ["지원 내용", d.content],
                ["신청 방법", d.howToApply],
              ] as const
            )
              .filter(([, v]) => v?.trim())
              .map(([k, v]) => (
                <section key={k}>
                  <h3 className="px-1 pb-1.5 text-[13px] font-bold text-stone-500">{k}</h3>
                  <p className={`${inset} whitespace-pre-line px-4 py-3 text-[14px] leading-relaxed text-stone-800`}>{v}</p>
                </section>
              ))}
            <div className="flex flex-wrap gap-2 pt-1">
              {d.sourceUrl && (
                <a href={d.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-[12px] bg-stone-100 px-3.5 text-[13px] font-semibold text-stone-700 hover:bg-stone-200">
                  <LinkIcon className="h-4 w-4" /> {SOURCE_LABEL[d.source]} 원문
                </a>
              )}
              {d.onlineUrl && d.onlineUrl !== d.sourceUrl && (
                <a href={d.onlineUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-[12px] bg-stone-100 px-3.5 text-[13px] font-semibold text-stone-700 hover:bg-stone-200">
                  <LinkIcon className="h-4 w-4" /> 온라인 신청 페이지
                </a>
              )}
            </div>
            <p className="px-1 text-[12px] text-stone-400">
              {ymd && `원문 ${ymd} 기준 · `}
              {d.notice}
            </p>
          </>
        )}
      </div>
      {d && (
        <div className="border-t border-stone-100 px-5 pb-4 pt-3">
          <Link href={agentHref({ targetType: "benefit", targetId: d.id, name: d.name, action: d.status === "ELIGIBLE" ? "apply" : "check" })} className={primaryBtn}>
            {d.status === "ELIGIBLE" ? "AI로 신청하기" : "AI로 자격 확인하기"}
          </Link>
        </div>
      )}
    </Sheet>
  );
}

const COND_MARK = { MET: ["✓", "text-emerald-700"], NOT_MET: ["✕", "text-red-600"], UNKNOWN: ["?", "text-amber-700"] } as const;
const VERDICT_TEXT = {
  ELIGIBLE: ["원문 조건에 맞아 보여요", "bg-emerald-50 text-emerald-800"],
  INELIGIBLE: ["원문 조건에 맞지 않는 항목이 있어요", "bg-red-50 text-red-700"],
  NEEDS_CONFIRMATION: ["확인이 더 필요해요", "bg-amber-50 text-amber-800"],
} as const;

/** 자격 판별 2단계(원문 조건별) — 1차 판단일 뿐, 최종 자격은 기관 */
function EligibilityCard({ e }: { e: NonNullable<BenefitDetail["eligibility"]> }) {
  const [text, tone] = VERDICT_TEXT[e.verdict];
  return (
    <section className={`${inset} space-y-2 px-4 py-3`} aria-label="자격 조건 확인">
      <p className={`-mx-1 rounded-[10px] px-2.5 py-1.5 text-[13px] font-bold ${tone}`}>{text}</p>
      <ul className="space-y-1.5">
        {e.conditions.map((c, i) => {
          const [mark, color] = COND_MARK[c.status];
          return (
            <li key={i} className="text-[13px] leading-snug">
              <span className={`mr-1.5 inline-block w-3 text-center font-bold ${color}`}>{mark}</span>
              <span className="font-semibold text-stone-800">{c.label}</span>
              <span className="block pl-[18px] text-[12px] text-stone-500">원문: {c.evidence}</span>
            </li>
          );
        })}
      </ul>
      {e.questions.length > 0 && (
        <p className="text-[12px] leading-relaxed text-stone-600">
          확인할 것: {e.questions.join(" / ")}
        </p>
      )}
      {e.requiredDocs.length > 0 && (
        <p className="text-[12px] leading-relaxed text-stone-600">
          <b className="font-semibold text-stone-700">준비 서류</b> {e.requiredDocs.join(" · ")}
        </p>
      )}
      <p className="text-[12px] text-stone-600">
        <b className="font-semibold text-stone-700">신청</b> {e.channel.note}
      </p>
    </section>
  );
}

function ProfileSheet({ initial, defaultRegion, onClose, onSaved }: { initial: BenefitProfile; defaultRegion: string[]; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<BenefitProfile>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<BenefitProfile>) => setDraft((d) => ({ ...d, ...patch }));
  const toggleHousehold = (id: HouseholdId) => {
    const cur = draft.household ?? [];
    set({ household: cur.includes(id) ? cur.filter((h) => h !== id) : [...cur, id] });
  };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const interestLabel = defaultRegion.length && !initial.regionCode ? defaultRegion.map(regionName).join("·") : "관심 동네";

  return (
    <Sheet onClose={onClose} label="혜택 판별 정보" height="88dvh">
      <div className="flex items-start gap-2 px-5 pb-1 pt-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">우리 가족 상황</h2>
          <p className="mt-1 text-[13px] text-stone-500">모두 선택 사항이에요. 알려 준 만큼 더 정확하게 골라 드려요.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="닫기" className="-mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-500 hover:bg-stone-100">
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-4 pt-3">
        <section>
          <h3 className="pb-2 text-[14px] font-bold">사는 곳</h3>
          <select className={`${select} w-full`} value={draft.regionCode ?? ""} onChange={(e) => set({ regionCode: e.target.value || null })} aria-label="사는 시군구">
            <option value="">{interestLabel} 기준 (관심 동네)</option>
            {SIDO_GROUPS.map((g) => (
              <optgroup key={g.sido} label={g.sido}>
                {g.list.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="mt-1.5 text-[12px] text-stone-400">지자체 혜택은 주민등록 주소 기준이에요.</p>
        </section>

        <section>
          <h3 className="pb-2 text-[14px] font-bold">임신 중이신가요?</h3>
          <div className="flex gap-2">
            {(
              [
                [true, "네"],
                [false, "아니요"],
              ] as const
            ).map(([v, label]) => (
              <button key={label} type="button" onClick={() => set({ pregnant: draft.pregnant === v ? null : v })} aria-pressed={draft.pregnant === v} className={chip(draft.pregnant === v, "sm")}>
                {label}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="pb-2 text-[14px] font-bold">해당하는 가구 상황 (여러 개)</h3>
          <div className="flex flex-wrap gap-2">
            {HOUSEHOLD_OPTIONS.map((h) => (
              <button key={h.id} type="button" onClick={() => toggleHousehold(h.id)} aria-pressed={!!draft.household?.includes(h.id)} className={chip(!!draft.household?.includes(h.id), "sm")}>
                {h.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => set({ household: draft.household?.length === 0 ? null : [] })}
              aria-pressed={draft.household?.length === 0}
              className={chip(draft.household?.length === 0, "sm")}
            >
              해당 없음
            </button>
          </div>
        </section>

        <section>
          <h3 className="pb-2 text-[14px] font-bold">가구 소득 (기준 중위소득 대비)</h3>
          <select className={`${select} w-full`} value={draft.income} onChange={(e) => set({ income: e.target.value as BenefitProfile["income"] })} aria-label="소득 구간">
            {INCOME_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </section>

        <p className={`${inset} px-4 py-3 text-[12px] leading-relaxed text-stone-500`}>
          이 정보는 암호화해 저장하고 혜택을 고르는 데만 써요. 다른 회원이나 구청에는 보이지 않아요. 아이 나이는 내 정보에서 바꿀 수 있어요.
        </p>
        {error && <p className="text-[13px] text-red-600">{error}</p>}
      </div>

      <div className="space-y-2 border-t border-stone-100 px-5 pb-4 pt-3">
        <button type="button" disabled={busy} onClick={() => run(() => api("/api/me/benefit-profile", { method: "PUT", json: draft }))} className={primaryBtn}>
          저장하고 다시 고르기
        </button>
        {initial.updatedAt && (
          <button type="button" disabled={busy} onClick={() => run(() => api("/api/me/benefit-profile", { method: "DELETE" }))} className="h-10 w-full text-[13px] font-semibold text-stone-500 hover:text-stone-800">
            입력한 정보 지우기
          </button>
        )}
      </div>
    </Sheet>
  );
}
