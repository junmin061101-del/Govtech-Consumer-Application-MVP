// CareOS 2.0 신청 작업 상태 머신 (docs/agent/STATE_MACHINE.md, 2026-12-09 확정).
// 불변 원칙: 본인인증과 최종 제출 버튼은 항상 부모가 직접 한다. 시스템은 제출을 누르지 않는다.
// 검토 기록(승인 번호)은 "검토한 내용 = 지금 화면" 확인용이지 대리 제출 권한이 아니다.
// 화면 값 비교는 부모 브라우저 안에서만 한다(값·값에서 나온 해시는 서버로 오지 않음). 서버는 무작위 승인 번호·만료·무효 여부만 안다.
// 순수 함수: 저장·권한·시간은 호출부(lib/server/tasks.ts)가 맡는다.
import type { DropCategory, DropReason, Outcome, Stage } from "@/b2g/analyticsLogger";

export const STATES = [
  "PLAN",
  "CHECK",
  "EXECUTE",
  "WAIT_USER",
  "REVIEW",
  "SUBMIT",
  "VERIFY",
  "COMPLETED",
  "UNKNOWN",
  "RECOVERING",
  "REVIEW_EXPIRED",
  "HANDED_OFF",
  "CANCELLED",
] as const;
export type TaskState = (typeof STATES)[number];

/** 끝난 상태 (REVIEW_EXPIRED 는 다시 시작 가능) */
export const TERMINAL: TaskState[] = ["COMPLETED", "REVIEW_EXPIRED", "HANDED_OFF", "CANCELLED"];
/** 제출됐을 수 있는 상태: 재제출 안내·작업 중단 금지 */
export const POSSIBLY_SUBMITTED: TaskState[] = ["VERIFY", "UNKNOWN", "RECOVERING"];

/** 사이트 지원 수준 */
export type SupportLevel = "L1" | "L2" | "L3" | "L4";
export const PREFILL_LEVELS: SupportLevel[] = ["L3", "L4"];

/** 작업당 브라우저 행동 상한 (자동 입력·이동 등) */
export const MAX_ACTIONS = 30;

export interface ReviewRecord {
  /** 승인 1건을 가리키는 무작위 번호(128비트 hex). 화면 값과 무관하다 — 값 비교는 브라우저 안에서만 */
  reviewId: string;
  approvedAt: string;
  expiresAt: string;
  /** 승인 뒤 화면 값이 바뀌어 무효가 됐는가 */
  invalidated: boolean;
}

export interface Evidence {
  source: "result_page" | "status_page" | "parent";
  /** 접수번호 (가려서 저장해도 된다) */
  receiptNo?: string;
  /** 화면 문구 요약 (개인정보 없이) */
  note?: string;
  at: string;
}

export interface TaskMachine {
  state: TaskState;
  level: SupportLevel | null;
  ineligible: boolean;
  ineligibleReason?: DropReason;
  actions: number;
  review: ReviewRecord | null;
  /** 제출 버튼 클릭을 확장 프로그램이 감지했는가 (감지 못 했다고 미제출은 아니다) */
  submitClickSeen: boolean;
  evidence: Evidence | null;
  /** 끝날 때의 B2G 분류 */
  end: { outcome: Outcome; category: DropCategory; reason: DropReason; stage: Stage } | null;
  history: { from: TaskState; to: TaskState; event: TaskEvent["type"]; at: string }[];
}

export type HandoffReason = "SITE_UNSUPPORTED" | "PREFILL_NOT_ALLOWED" | "UNEXPECTED_SCREEN" | "SESSION_EXPIRED" | "EXT_DISCONNECTED" | "AUTH_ERROR" | "ACTION_LIMIT" | "AI_LIMIT" | "SITE_ERROR" | "PARENT_PREFERS_DIRECT";

export type TaskEvent =
  | { type: "PLAN_READY" }
  | { type: "CHECK_DONE"; level: SupportLevel; eligibility: "ELIGIBLE" | "NEEDS_CHECK" | "INELIGIBLE"; ineligibleReason?: Extract<DropReason, "INCOME" | "HOUSEHOLD" | "RESIDENCY" | "CHILD_ORDER" | "AGE" | "PERIOD_CLOSED"> }
  | { type: "ACTION_TAKEN" }
  | { type: "AUTH_DETECTED" }
  | { type: "AUTH_DONE" }
  | { type: "AUTH_FAILED"; technical: boolean }
  | { type: "PREFILL_DONE" }
  | { type: "REVIEW_EDIT" }
  | { type: "REVIEW_APPROVED"; reviewId: string; ttlMs: number }
  /** 브라우저가 '승인 뒤 화면 값이 바뀌었다'고 알림 (값·해시 없음) */
  | { type: "PAGE_CHANGED" }
  | { type: "SUBMIT_CLICK_SEEN" }
  | { type: "RESULT_SEEN" }
  | { type: "RECEIPT_CONFIRMED"; evidence: Omit<Evidence, "at"> }
  | { type: "NO_EVIDENCE" }
  | { type: "CANNOT_CONFIRM"; reason: "EXT_DISCONNECTED" | "SESSION_EXPIRED" | "SITE_ERROR" | "REVIEW_TIMEOUT" }
  | { type: "START_RECOVERY" }
  | { type: "NOT_SUBMITTED_CONFIRMED"; source: "status_page" | "parent" }
  | { type: "RECOVERY_FAILED" }
  | { type: "HANDOFF"; reason: HandoffReason }
  | { type: "CANCEL"; reason?: "USER_ABORT" | "AUTH_ABORT" | "DOC_MISSING" }
  | { type: "RESTART" };

export class TransitionError extends Error {
  constructor(from: TaskState, event: string, why = "허용되지 않은 전이") {
    super(`${from} --${event}--> 거부: ${why}`);
    this.name = "TransitionError";
  }
}

/** 상태별 허용 사건 */
const ALLOWED: Record<TaskState, TaskEvent["type"][]> = {
  PLAN: ["PLAN_READY", "HANDOFF", "CANCEL"],
  CHECK: ["CHECK_DONE", "HANDOFF", "CANCEL"],
  EXECUTE: ["ACTION_TAKEN", "AUTH_DETECTED", "PREFILL_DONE", "HANDOFF", "CANCEL"],
  WAIT_USER: ["AUTH_DONE", "AUTH_FAILED", "HANDOFF", "CANCEL"],
  REVIEW: ["REVIEW_EDIT", "REVIEW_APPROVED", "HANDOFF", "CANCEL"],
  // 제출 단계: 부모가 직접 누른다. 중단(CANCEL)은 없다 — 제출 여부 확인이 먼저
  SUBMIT: ["PAGE_CHANGED", "SUBMIT_CLICK_SEEN", "RESULT_SEEN", "CANNOT_CONFIRM", "NOT_SUBMITTED_CONFIRMED"],
  VERIFY: ["RECEIPT_CONFIRMED", "NO_EVIDENCE", "CANNOT_CONFIRM"],
  UNKNOWN: ["START_RECOVERY"],
  RECOVERING: ["RECEIPT_CONFIRMED", "NOT_SUBMITTED_CONFIRMED", "RECOVERY_FAILED"],
  COMPLETED: [],
  REVIEW_EXPIRED: ["RESTART"],
  HANDED_OFF: [],
  CANCELLED: [],
};

/** 상태별로 Agent·확장 프로그램이 할 수 있는 행동 (STATE_MACHINE.md §3) */
export const ALLOWED_ACTIONS: Record<TaskState, string[]> = {
  PLAN: ["lookup", "model"],
  CHECK: ["lookup", "rules", "model"],
  EXECUTE: ["navigate", "fill_allowed_field", "observe_sanitized"],
  WAIT_USER: ["show_guide", "observe_presence"],
  REVIEW: ["summarize_form", "approve_in_browser"],
  SUBMIT: ["highlight_submit_button", "observe_click", "observe_result"],
  VERIFY: ["guide_to_status_page", "observe_result", "extract_receipt"],
  UNKNOWN: ["show_status", "guide_to_status_page", "show_contact"],
  RECOVERING: ["guide_to_status_page", "observe_result", "extract_receipt", "show_contact"],
  COMPLETED: ["show_record"],
  REVIEW_EXPIRED: ["show_record", "restart"],
  HANDED_OFF: ["show_record", "show_official_link"],
  CANCELLED: ["show_record"],
};

/** 어느 상태에서든 금지: 시스템이 제출 클릭, 인증·비밀 칸 입력, UNKNOWN 이후 재제출 안내 */
export const NEVER = ["click_submit", "fill_auth_field", "fill_secret_field", "suggest_resubmit_while_unknown"] as const;

export const isAllowedAction = (s: TaskState, action: string) => !(NEVER as readonly string[]).includes(action) && ALLOWED_ACTIONS[s].includes(action);

export function initialMachine(): TaskMachine {
  return { state: "PLAN", level: null, ineligible: false, actions: 0, review: null, submitClickSeen: false, evidence: null, end: null, history: [] };
}

const STAGE_OF: Record<TaskState, Stage> = {
  PLAN: "PLAN",
  CHECK: "CHECK",
  EXECUTE: "EXECUTE",
  WAIT_USER: "WAIT_USER",
  REVIEW: "REVIEW",
  SUBMIT: "SUBMIT",
  VERIFY: "VERIFY",
  UNKNOWN: "RECOVER",
  RECOVERING: "RECOVER",
  COMPLETED: "VERIFY",
  REVIEW_EXPIRED: "SUBMIT",
  HANDED_OFF: "PLAN",
  CANCELLED: "PLAN",
};

const HANDOFF_CATEGORY: Record<HandoffReason, DropCategory> = {
  SITE_UNSUPPORTED: "UNSUPPORTED_HANDOFF",
  PREFILL_NOT_ALLOWED: "UNSUPPORTED_HANDOFF",
  PARENT_PREFERS_DIRECT: "UNSUPPORTED_HANDOFF",
  UNEXPECTED_SCREEN: "SYSTEM_ERROR",
  SESSION_EXPIRED: "SYSTEM_ERROR",
  EXT_DISCONNECTED: "SYSTEM_ERROR",
  AUTH_ERROR: "SYSTEM_ERROR",
  ACTION_LIMIT: "SYSTEM_ERROR",
  AI_LIMIT: "SYSTEM_ERROR",
  SITE_ERROR: "SYSTEM_ERROR",
};

/** 한 번 전이. 허용되지 않으면 TransitionError (상태는 바뀌지 않는다) */
export function transition(m: TaskMachine, e: TaskEvent, now: Date): TaskMachine {
  if (!ALLOWED[m.state].includes(e.type)) throw new TransitionError(m.state, e.type);
  const at = now.toISOString();
  const go = (to: TaskState, patch: Partial<TaskMachine> = {}): TaskMachine => ({
    ...m,
    ...patch,
    state: to,
    history: [...m.history, { from: m.state, to, event: e.type, at }],
  });
  const end = (outcome: Outcome, category: DropCategory, reason: DropReason) => ({ end: { outcome, category, reason, stage: STAGE_OF[m.state] } });

  switch (e.type) {
    case "PLAN_READY":
      return go("CHECK");
    case "CHECK_DONE": {
      const patch = { level: e.level, ineligible: e.eligibility === "INELIGIBLE" };
      // 자격 불충족이면 부모가 고를 때까지 CHECK 에 머문다 (그만두기 = CANCEL, 직접 진행 = HANDOFF)
      if (e.eligibility === "INELIGIBLE") return { ...m, ...patch, ineligibleReason: e.ineligibleReason };
      if (!PREFILL_LEVELS.includes(e.level)) return go("HANDED_OFF", { ...patch, ...end("HANDED_OFF", "UNSUPPORTED_HANDOFF", "SITE_UNSUPPORTED") });
      return go("EXECUTE", patch);
    }
    case "ACTION_TAKEN":
      if (m.actions + 1 > MAX_ACTIONS) return go("HANDED_OFF", { actions: m.actions + 1, ...end("HANDED_OFF", "SYSTEM_ERROR", "ACTION_LIMIT") });
      return { ...m, actions: m.actions + 1 };
    case "AUTH_DETECTED":
      return go("WAIT_USER");
    case "AUTH_DONE":
      return go("EXECUTE");
    case "AUTH_FAILED":
      return e.technical ? go("HANDED_OFF", end("HANDED_OFF", "SYSTEM_ERROR", "AUTH_ERROR")) : go("CANCELLED", end("CANCELLED", "USER_STOPPED", "AUTH_ABORT"));
    case "PREFILL_DONE":
      return go("REVIEW");
    case "REVIEW_EDIT":
      return go("EXECUTE", { review: null });
    case "REVIEW_APPROVED":
      if (!/^[0-9a-f]{32}$/.test(e.reviewId)) throw new TransitionError(m.state, e.type, "승인 번호 형식이 올바르지 않아요");
      return go("SUBMIT", { review: { reviewId: e.reviewId, approvedAt: at, expiresAt: new Date(now.getTime() + e.ttlMs).toISOString(), invalidated: false } });
    case "PAGE_CHANGED":
      // 승인 뒤 부모가 값을 바꿨다(브라우저 안에서 판단) → 검토 기록 무효, 재검토 안내 (공식 사이트의 직접 제출은 막지 않는다)
      if (m.review && !m.review.invalidated) return go("REVIEW", { review: { ...m.review, invalidated: true } });
      return m;
    case "SUBMIT_CLICK_SEEN":
      return { ...m, submitClickSeen: true };
    case "RESULT_SEEN":
      return go("VERIFY");
    case "RECEIPT_CONFIRMED": {
      const ev = e.evidence;
      if (!ev.receiptNo?.trim() && !ev.note?.trim()) throw new TransitionError(m.state, e.type, "접수 증거가 비어 있어요");
      return go("COMPLETED", { evidence: { ...ev, at }, ...end("COMPLETED", "NONE", "NONE") });
    }
    case "NO_EVIDENCE":
      return go("UNKNOWN", end("UNKNOWN", "RESULT_UNKNOWN", "RESULT_UNCONFIRMED"));
    case "CANNOT_CONFIRM":
      // 제출 클릭을 못 봤다는 것만으로 미제출로 보지 않는다 → 확인 불가면 UNKNOWN
      return go("UNKNOWN", end("UNKNOWN", "RESULT_UNKNOWN", e.reason === "REVIEW_TIMEOUT" ? "RESULT_UNCONFIRMED" : e.reason));
    case "START_RECOVERY":
      return go("RECOVERING");
    case "NOT_SUBMITTED_CONFIRMED":
      return go("REVIEW_EXPIRED", { ...end("REVIEW_EXPIRED", "USER_STOPPED", "REVIEW_NOT_SUBMITTED"), evidence: { source: e.source, note: "미제출 확인", at } });
    case "RECOVERY_FAILED":
      return go("HANDED_OFF", end("UNKNOWN", "RESULT_UNKNOWN", "RESULT_UNCONFIRMED"));
    case "HANDOFF":
      return go("HANDED_OFF", end("HANDED_OFF", HANDOFF_CATEGORY[e.reason], e.reason === "PARENT_PREFERS_DIRECT" ? "SITE_UNSUPPORTED" : e.reason));
    case "CANCEL": {
      if (m.ineligible) return go("CANCELLED", end("CANCELLED", "INELIGIBLE", m.ineligibleReason ?? "INCOME"));
      return go("CANCELLED", end("CANCELLED", "USER_STOPPED", e.reason ?? "USER_ABORT"));
    }
    case "RESTART":
      return { ...initialMachine(), history: [...m.history, { from: m.state, to: "PLAN", event: e.type, at }] };
  }
}

/** 이 승인 번호의 검토 기록이 아직 유효한가 (제출 준비 완료 표시용 — 제출 권한이 아니다) */
export function reviewMatches(m: TaskMachine, reviewId: string, now: Date): { ok: boolean; why?: "NO_REVIEW" | "INVALIDATED" | "EXPIRED" | "CHANGED" } {
  // 예전 형식(digest) 기록은 승인 번호가 없으므로 유효하지 않은 것으로 본다
  if (!m.review || !m.review.reviewId) return { ok: false, why: "NO_REVIEW" };
  if (m.review.invalidated) return { ok: false, why: "INVALIDATED" };
  if (Date.parse(m.review.expiresAt) < now.getTime()) return { ok: false, why: "EXPIRED" };
  if (m.review.reviewId !== reviewId) return { ok: false, why: "CHANGED" };
  return { ok: true };
}
