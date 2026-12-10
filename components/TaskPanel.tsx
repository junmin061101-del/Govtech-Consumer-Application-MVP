"use client";

// AI 상담 탭의 '내 신청' — 진행 중인 신청 작업의 현재 단계·부모가 할 일·공식 링크·다음 행동.
// 모델을 쓰지 않는다 (AI 한도·킬스위치와 무관하게 상태 확인·복구·인계가 된다). 제출 버튼은 공식 사이트에서 부모가 누른다.
import { useCallback, useEffect, useState } from "react";
import { LinkIcon } from "@/components/icons";
import { EXT_SITES, EXT_STATES, extSupportsSite, extVersion, FAMILY_FIELDS, linkTask, onFamilyAck, pushTaskState, sendFamily, useExtensionBridge, type FamilyValues } from "@/lib/extBridge";
import { api, badge, card } from "@/lib/ui";

type Machine = { state: string; level: string | null; review: { invalidated: boolean } | null; evidence: { receiptNo?: string; note?: string } | null };
type Task = { id: string; stateVersion: number; target: { name: string; officialUrl: string; site: string }; siteLabel: string; machine: Machine; updatedAt: string };

/** 상태 → 부모에게 보여 줄 말 (현재 단계 · 부모가 할 일) */
const LABEL: Record<string, { step: string; todo: string; tone: "ok" | "warn" | "plain" }> = {
  PLAN: { step: "계획", todo: "무엇을 신청할지 정리하고 있어요", tone: "plain" },
  CHECK: { step: "조건 확인", todo: "지원 조건과 필요 서류를 확인해요", tone: "plain" },
  EXECUTE: { step: "사전 작성", todo: "공식 사이트에서 신청서를 함께 채워요", tone: "plain" },
  WAIT_USER: { step: "본인인증", todo: "공식 사이트에서 부모님이 직접 본인인증해 주세요", tone: "warn" },
  REVIEW: { step: "검토", todo: "채운 내용을 함께 확인해요", tone: "warn" },
  SUBMIT: { step: "제출", todo: "공식 사이트의 제출 버튼을 부모님이 직접 눌러 주세요", tone: "warn" },
  VERIFY: { step: "접수 확인", todo: "접수 결과를 확인하고 있어요", tone: "plain" },
  UNKNOWN: { step: "결과 확인 필요", todo: "제출됐는지 아직 몰라요. 다시 제출하지 말고 신청현황을 먼저 확인해 주세요", tone: "warn" },
  RECOVERING: { step: "신청현황 확인 중", todo: "공식 사이트 신청현황에서 접수 여부를 확인해 주세요", tone: "warn" },
  COMPLETED: { step: "접수 확인", todo: "공식 접수를 확인했어요 (지원 결정은 담당 기관이 해요)", tone: "ok" },
  REVIEW_EXPIRED: { step: "미제출 확인", todo: "제출하지 않은 것을 확인했어요. 다시 시작할 수 있어요", tone: "plain" },
  HANDED_OFF: { step: "공식 사이트에서 진행", todo: "공식 사이트에서 부모님이 직접 신청해 주세요", tone: "plain" },
  CANCELLED: { step: "그만둠", todo: "이 신청은 그만뒀어요", tone: "plain" },
};
const ACTIVE = ["PLAN", "CHECK", "EXECUTE", "WAIT_USER", "REVIEW", "SUBMIT", "VERIFY", "UNKNOWN", "RECOVERING"];

type PlanStep = { kind: string; title: string; items: string[]; by: "parent" | "careos" | "both"; fromSource: boolean };
type Plan = { steps: PlanStep[]; notice: string };

/** 신청 준비 체크리스트 (자격 확인·서류·입력 정보·경로·인증·제출·접수 확인). 모델 호출 없음 */
function PlanList({ taskId }: { taskId: string }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<{ plan: Plan }>(`/api/agent/tasks/${taskId}/plan`)
      .then((r) => setPlan(r.plan))
      .catch((e: Error) => setErr(e.message));
  }, [taskId]);
  if (err) return <p className="mt-2 text-[12px] text-red-600">{err}</p>;
  if (!plan) return <p className="mt-2 text-[12px] text-stone-500">준비 체크리스트를 불러오는 중…</p>;
  return (
    <ol className="mt-2 space-y-2 rounded-[12px] bg-white p-3">
      {plan.steps.map((st, i) => (
        <li key={i} className="text-[12px] leading-relaxed">
          <p className="font-bold text-stone-800">
            {i + 1}. {st.title}
            {st.by === "parent" && <span className="ml-1 font-semibold text-amber-700">· 부모님이 직접</span>}
            {!st.fromSource && st.kind !== "SUBMIT" && st.kind !== "AUTH" && <span className="ml-1 font-normal text-stone-400">(일반 안내)</span>}
          </p>
          <ul className="mt-0.5 space-y-0.5 pl-3 text-stone-600">
            {st.items.map((it, j) => (
              <li key={j}>{it}</li>
            ))}
          </ul>
        </li>
      ))}
      <li className="text-[11px] text-stone-400">{plan.notice}</li>
    </ol>
  );
}

/**
 * 신청서 채우기용 가족 정보 1회 입력 (테스트판 확장 프로그램 + 합성 화면에서만 실제로 채워진다).
 * 값은 이 화면 메모리와 확장 프로그램의 브라우저 세션 메모리(30분)에만 있다. CareOS 서버로 보내거나 저장하지 않는다.
 */
function FamilyOnce({ taskId }: { taskId: string }) {
  const [v, setV] = useState<FamilyValues>({});
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(
    () =>
      onFamilyAck((r) => {
        if (r.taskId !== taskId) return;
        setMsg(!r.ok ? "이 확장 프로그램에서는 신청서 채우기를 쓸 수 없어요 (테스트판 전용)." : r.invalidated ? "바뀐 정보를 보냈어요. 이미 승인한 칸은 다시 확인해 주세요." : "확장 프로그램에 전달했어요. 공식 사이트 화면에서 미리보기로 확인해 주세요.");
      }),
    [taskId],
  );
  const input = "h-9 w-full rounded-[10px] bg-white px-3 text-[13px] text-stone-900 outline-none ring-1 ring-stone-200 focus:ring-emerald-500";
  return (
    <form
      className="mt-2 space-y-2 rounded-[12px] bg-white p-3"
      onSubmit={(e) => {
        e.preventDefault();
        sendFamily(taskId, v);
      }}
    >
      <p className="text-[12px] text-stone-500">한 번 입력하면 공식 사이트 신청서에 넣을 내용을 미리 보여 드려요. 고른 칸만 들어가요. 서버에 저장하지 않아요.</p>
      {FAMILY_FIELDS.map(([k, label, type]) => (
        <label key={k} className="block text-[12px] font-semibold text-stone-600">
          {label}
          <input className={input} type={type} autoComplete="off" maxLength={100} value={v[k] ?? ""} onChange={(e) => setV((o) => ({ ...o, [k]: e.target.value }))} />
        </label>
      ))}
      <div className="flex gap-1.5">
        <button type="submit" className="inline-flex h-8 items-center rounded-[10px] bg-emerald-600 px-3 text-[12px] font-semibold text-white">
          확장 프로그램에 전달
        </button>
        <button
          type="button"
          className="inline-flex h-8 items-center rounded-[10px] bg-stone-100 px-3 text-[12px] font-semibold text-stone-700"
          onClick={() => {
            setV({});
            sendFamily(taskId, null);
            setMsg("입력한 정보를 지웠어요.");
          }}
        >
          지우기
        </button>
      </div>
      {msg && <p className="text-[12px] text-stone-600">{msg}</p>}
    </form>
  );
}

export default function TaskPanel() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  const [openFamily, setOpenFamily] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ tasks: Task[] }>("/api/agent/tasks")
      .then((r) => setTasks(r.tasks))
      .catch(() => setTasks([]));
  }, []);
  useEffect(load, [load]);
  // 확장 프로그램(0.2)이 아이사랑에서 관찰한 사건을 이 화면이 부모 로그인으로 서버에 보낸다
  useExtensionBridge(load);
  const [ext, setExt] = useState<string | null>(null);
  useEffect(() => setExt(extVersion()), [tasks]);
  // 연결된 작업이 있으면 최신 상태를 확장 프로그램에 알린다 (연결 안 된 작업은 확장 프로그램이 무시)
  useEffect(() => {
    for (const t of tasks ?? []) if (t.target.site in EXT_SITES) pushTaskState(t);
  }, [tasks]);

  const act = async (t: Task, event: Record<string, unknown>) => {
    setBusy(t.id);
    setError(null);
    try {
      await api(`/api/agent/tasks/${t.id}/events`, { method: "POST", json: { event, stateVersion: t.stateVersion } });
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const shown = (tasks ?? []).filter((t) => ACTIVE.includes(t.machine.state) || Date.now() - Date.parse(t.updatedAt) < 3 * 86_400_000);
  if (!shown.length) return null;

  return (
    <section className={`${card} p-4`} aria-label="내 신청">
      <p className="px-1 pb-2 text-[13px] font-bold text-stone-500">내 신청</p>
      <ul className="space-y-3">
        {shown.slice(0, 5).map((t) => {
          const l = LABEL[t.machine.state] ?? LABEL.PLAN;
          const s = t.machine.state;
          const btn = "inline-flex h-8 items-center rounded-[10px] bg-stone-100 px-3 text-[12px] font-semibold text-stone-700 transition hover:bg-stone-200 disabled:opacity-40";
          return (
            <li key={t.id} className="rounded-[14px] bg-stone-100 p-3">
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-[14px] font-bold leading-snug text-stone-900">{t.target.name}</p>
                <span className={badge(l.tone)}>{l.step}</span>
              </div>
              <p className="mt-1 text-[12px] leading-relaxed text-stone-600">
                {l.todo}
                {s === "REVIEW" && t.machine.review?.invalidated && " — 검토한 뒤 내용이 바뀌어 다시 확인이 필요해요"}
                {s === "COMPLETED" && t.machine.evidence?.receiptNo && ` · 접수번호 ${t.machine.evidence.receiptNo}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {t.target.officialUrl && (
                  <a href={t.target.officialUrl} target="_blank" rel="noopener noreferrer" className={btn}>
                    <LinkIcon className="mr-1 h-3.5 w-3.5" /> {t.siteLabel}
                  </a>
                )}
                {EXT_STATES.includes(s) && extSupportsSite(ext, t.target.site) && (
                  <button type="button" className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`} onClick={() => linkTask(t)}>
                    {t.siteLabel}에서 함께 진행
                  </button>
                )}
                {s === "EXECUTE" && extSupportsSite(ext, t.target.site) && (
                  <button type="button" className={btn} aria-expanded={openFamily === t.id} onClick={() => setOpenFamily((o) => (o === t.id ? null : t.id))}>
                    신청서 채울 정보 입력
                  </button>
                )}
                {s === "SUBMIT" && (
                  <>
                    <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "CANNOT_CONFIRM", reason: "REVIEW_TIMEOUT" })}>
                      제출 결과를 모르겠어요
                    </button>
                    <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "NOT_SUBMITTED_CONFIRMED", source: "parent" })}>
                      제출 안 했어요
                    </button>
                  </>
                )}
                {s === "UNKNOWN" && (
                  <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "START_RECOVERY" })}>
                    신청현황 확인 시작
                  </button>
                )}
                {s === "RECOVERING" && (
                  <>
                    <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "RECEIPT_CONFIRMED", evidence: { source: "status_page", note: "신청현황에서 접수 확인" } })}>
                      접수돼 있어요
                    </button>
                    <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "NOT_SUBMITTED_CONFIRMED", source: "status_page" })}>
                      접수 안 돼 있어요
                    </button>
                    <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "RECOVERY_FAILED" })}>
                      확인이 안 돼요
                    </button>
                  </>
                )}
                {!["COMPLETED", "CANCELLED"].includes(s) && (
                  <button type="button" className={btn} aria-expanded={openPlan === t.id} onClick={() => setOpenPlan((o) => (o === t.id ? null : t.id))}>
                    준비 체크리스트
                  </button>
                )}
                {["PLAN", "CHECK", "EXECUTE", "WAIT_USER", "REVIEW"].includes(s) && (
                  <button type="button" disabled={busy === t.id} className={btn} onClick={() => act(t, { type: "CANCEL" })}>
                    그만두기
                  </button>
                )}
              </div>
              {openPlan === t.id && <PlanList taskId={t.id} />}
              {openFamily === t.id && s === "EXECUTE" && <FamilyOnce taskId={t.id} />}
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-2 px-1 text-[12px] text-red-600">{error}</p>}
    </section>
  );
}
