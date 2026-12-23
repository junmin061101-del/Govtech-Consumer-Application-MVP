"use client";

// Agent 2.0 코파일럿 카드 (웹) — 서버 도구 결과(show_apply_link·record_application)로만 그린다. docs/agent/AGENT_2_0_COPILOT_SPEC.md
// PC 는 공식 사이트를 새 창으로 열고(대부분 다른 사이트 안에 넣어 보여 주기를 막는다), 상담은 이 화면·작은 상담 창으로 이어 간다.
import { useEffect, useState } from "react";
import { addDays, FOLLOW_UP_DAYS, linkHint, linkTitle, type ApplyCard, type RecordCard } from "@/lib/applySites";
import { api, select } from "@/lib/ui";
import { OPEN_PIP_EVENT } from "./IsarangGuideCard";

const MARK = { ok: "✓", check: "◯", info: "📄" } as const;
const bubble = "max-w-[92%] space-y-2.5 rounded-[18px] rounded-bl-[6px] bg-white px-4 py-3.5 shadow-card";
const box = "space-y-2 rounded-[14px] border border-stone-200 p-3.5";

export function ApplyCardView({ card }: { card: ApplyCard }) {
  const [canPip, setCanPip] = useState(false);
  useEffect(() => setCanPip(Boolean((window as unknown as { documentPictureInPicture?: unknown }).documentPictureInPicture)), []);
  return (
    <div className={bubble}>
      <div className={box}>
        <p className="text-[15px] font-bold text-stone-900">신청 준비</p>
        <ul className="space-y-1 text-[14px] text-stone-700">
          {card.prep.map((p) => (
            <li key={p.label}>
              <span className={p.status === "ok" ? "text-emerald-700" : "text-stone-400"}>{MARK[p.status]} </span>
              {p.label}
            </li>
          ))}
        </ul>
        {card.official_url ? (
          <a href={card.official_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 border-t border-stone-100 pt-2.5">
            <span aria-hidden>🌐</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-stone-900">{linkTitle(card.link_kind ?? "apply", card.site_label)}</span>
              <span className="block text-[12px] text-stone-500">{card.site_label} · 새 창으로 열려요</span>
            </span>
            <span aria-hidden className="text-[18px]">›</span>
          </a>
        ) : (
          <p className="text-[12px] text-stone-500">바로 여는 신청 주소가 없어요. {card.how ? "아래 방법으로 신청해 주세요." : "담당 기관에 문의해 주세요."}</p>
        )}
        {linkHint(card.link_kind) && <p className="text-[12px] text-stone-500">{linkHint(card.link_kind)}</p>}
        {card.how && <p className="text-[12px] leading-snug text-stone-600">신청 방법: {card.how}</p>}
      </div>
      {canPip && (
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_PIP_EVENT))} className="inline-flex h-8 items-center rounded-full bg-stone-100 px-3 text-[12px] font-semibold text-stone-700 hover:bg-stone-200">
          상담 창 작게 띄우기 (공식 사이트 옆에 두기)
        </button>
      )}
      <p className="text-[11px] leading-snug text-stone-400">로그인·입력·본인인증·제출은 공식 사이트에서 직접 해 주세요. CareOS 는 공식 사이트 화면을 보거나 입력하지 않아요.</p>
    </div>
  );
}

const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

export function RecordCardView({ card }: { card: RecordCard }) {
  const [appliedOn, setAppliedOn] = useState(card.applied_on);
  const [followUpOn, setFollowUpOn] = useState(card.follow_up_on);
  const [msg, setMsg] = useState<string | null>(null);
  const put = async (json: Record<string, unknown>) => {
    setMsg(null);
    try {
      const r = await api<{ task: { userReport: { appliedOn: string | null } | null; followUp: { on: string } | null } }>(`/api/agent/tasks/${card.task_id}/record`, { method: "PUT", json });
      setAppliedOn(r.task.userReport?.appliedOn ?? null);
      setFollowUpOn(r.task.followUp?.on ?? null);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const base = appliedOn ?? today();
  const days = Array.from({ length: 8 }, (_, i) => addDays(today(), -i));
  return (
    <div className={bubble}>
      <div className={box}>
        <p className="text-[15px] font-bold text-stone-900">✅ {card.name}</p>
        <p className="text-[12px] text-stone-500">{card.verified ? "공식 접수가 확인됐어요" : "사용자가 신청 완료를 확인함 · 공식 접수는 아직 확인 전"}</p>
        <div className="border-t border-stone-100" />
        <label className="flex items-center gap-2 text-[14px] text-stone-700">
          <span className="flex-1">📅 신청일 기록</span>
          <select className={`${select} h-9 text-[13px]`} value={appliedOn ?? ""} onChange={(e) => put({ appliedOn: e.target.value })} aria-label="신청일">
            <option value="" disabled>
              날짜 고르기
            </option>
            {days.map((d, i) => (
              <option key={d} value={d}>
                {i === 0 ? "오늘" : `${i}일 전`} ({d.slice(5).replace("-", ".")})
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-[14px] text-stone-700">
          <span className="flex-1">🔔 결과 확인 알림 설정</span>
          <select className={`${select} h-9 text-[13px]`} value={followUpOn ?? ""} onChange={(e) => put({ followUpOn: e.target.value || null })} aria-label="결과 확인 알림">
            <option value="">{followUpOn ? "알림 끄기" : "알림 받을 날"}</option>
            {followUpOn && !FOLLOW_UP_DAYS.some((n) => addDays(base, n) === followUpOn) && <option value={followUpOn}>{followUpOn}</option>}
            {FOLLOW_UP_DAYS.map((n) => {
              const d = addDays(base, n) < today() ? addDays(today(), n) : addDays(base, n);
              return (
                <option key={n} value={d}>
                  {n}일 뒤 ({d.slice(5).replace("-", ".")})
                </option>
              );
            })}
          </select>
        </label>
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="flex w-full items-center text-left text-[14px] text-stone-700">
          <span className="flex-1">☰ 내 신청에서 관리</span>
          <span className="text-stone-300">›</span>
        </button>
        {followUpOn && <p className="text-[11px] text-stone-400">{followUpOn.slice(5).replace("-", ".")}에 알림함으로 결과 확인을 알려 드려요.</p>}
        {msg && <p className="text-[12px] text-red-600">{msg}</p>}
      </div>
    </div>
  );
}
