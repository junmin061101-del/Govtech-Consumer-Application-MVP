// 신청 작업 저장·전이 (P2). 모든 전이는 서버 트랜잭션에서 소유자·stateVersion 을 확인한 뒤에만.
// 모델을 쓰지 않는다 → AI 한도·킬스위치와 무관하게 상태 조회·접수 확인·인계가 된다.
// 개인정보 원문은 저장하지 않는다 (대상 ID·이름(공개 시설/정책명)·상태·승인 번호·이력뿐).
import { initialMachine, transition, TransitionError, type TaskEvent, type TaskMachine, type TaskState } from "@/agent/stateMachine";
import { ageGroupOf, toBucket } from "@/b2g/analyticsLogger";
import { currentMonths } from "@/lib/profile";
import { logB2G } from "./b2g";
import { facilityById } from "./facilities";
import { HttpError } from "./http";
import { SERVICES } from "./services";
import { isHomeUrl, type LinkKind } from "@/lib/applySites";
import { benefitLink, cleanUrl } from "./benefitLink";
import { siteLevelFor, SITE_LABEL, type Site } from "./sites";
import { newId, store } from "./store";
import { getProfile } from "./users";

export const AGENT_TASKS = "agent_tasks";
/** 검토 기록 유효 시간 (개발 기본 5분) */
export const REVIEW_TTL_MS = 5 * 60_000;
const MAX_OPEN_TASKS = 5;

export type TargetType = "facility" | "benefit";
export interface TaskTarget {
  type: TargetType;
  id: string;
  name: string;
  site: Site;
  /** 시군구 (B2G 집계용, 공개 정보) */
  sigunguCode: string | null;
  officialUrl: string;
  /** 주소의 종류 (신청 페이지 · 안내 페이지 · 기관 첫 화면 · 없음). 예전 작업에는 없다 */
  linkKind?: LinkKind;
}

export interface AgentTask {
  id: string;
  owner: string;
  target: TaskTarget;
  machine: TaskMachine;
  stateVersion: number;
  /** 감사 기록: 누가(사람/시스템)·무엇을·언제 (값 없음) */
  audit: { at: string; actor: "parent" | "server" | "extension" | "app"; event: string; ok: boolean }[];
  b2gLogged: boolean;
  /** Agent 2.0: 부모가 '신청 완료'라고 확인한 기록 (공식 접수 증거와 다르다 — COMPLETED 는 접수 증거가 있을 때만) */
  userReport?: { status: "SUBMITTED"; confirmedAt: string; appliedOn: string | null } | null;
  /** 결과 확인 알림 (부모가 정한 날, 매일 작업이 알림함·푸시로 보낸다) */
  followUp?: { on: string; sentAt: string | null } | null;
  createdAt: string;
  updatedAt: string;
  [k: string]: unknown;
}

/** 화면·API 로 내보낼 때 (소유자 uid 는 빼고) */
export function view(t: AgentTask) {
  const { owner: _o, audit: _a, ...rest } = t;
  void _o;
  void _a;
  // 예전 작업(종류 기록 없음)은 첫 화면인지만 알 수 있다 → 신청 페이지라고 단정하지 않는다
  const linkKind = t.target.linkKind ?? (!t.target.officialUrl ? "none" : isHomeUrl(t.target.officialUrl) ? "home" : undefined);
  return { ...rest, target: { ...t.target, linkKind }, siteLabel: SITE_LABEL[t.target.site] };
}

const ID = /^[\w:-]{1,80}$/;

export async function resolveTarget(type: TargetType, id: string): Promise<TaskTarget> {
  if (!ID.test(id)) throw new HttpError(400, "대상이 올바르지 않아요");
  if (type === "facility") {
    const f = await facilityById(id);
    if (!f) throw new HttpError(404, "시설을 찾을 수 없어요");
    // 어린이집 입소대기는 아이사랑, 그 밖(유치원 처음학교로·돌봄센터 등)은 아직 기관 누리집 안내
    const site: Site = f.kind === "daycare" ? "isarang" : "other";
    if (site === "isarang") return { type, id, name: f.name, site, sigunguCode: f.sigunguCode ?? null, officialUrl: "https://www.childcare.go.kr/?menuno=175", linkKind: "apply" };
    // 유치원·센터: 누리집은 신청 페이지가 아니다
    const home = cleanUrl(f.homepage);
    const page = cleanUrl(f.detailUrl);
    return { type, id, name: f.name, site, sigunguCode: f.sigunguCode ?? null, officialUrl: home || page, linkKind: home ? "home" : page ? "detail" : "none" };
  }
  const s = await store().get<{ name: string; source: string; citation?: { sourceUrl?: string }; onlineUrl?: string | null; regionCodes?: string[] }>(SERVICES, id);
  if (!s) throw new HttpError(404, "혜택을 찾을 수 없어요");
  const link = benefitLink(s);
  return { type, id, name: s.name, site: link.site, sigunguCode: s.regionCodes?.length === 1 ? s.regionCodes[0] : null, officialUrl: link.url, linkKind: link.kind };
}

export async function createTask(uid: string, type: TargetType, targetId: string, now = new Date()): Promise<AgentTask> {
  if (type !== "facility" && type !== "benefit") throw new HttpError(400, "대상 종류가 올바르지 않아요");
  const target = await resolveTarget(type, targetId);
  const open = (await store().list<AgentTask>(AGENT_TASKS, [["owner", "==", uid]])).filter((t) => !["COMPLETED", "HANDED_OFF", "CANCELLED", "REVIEW_EXPIRED"].includes(t.machine.state));
  // 같은 대상의 진행 중 작업이 있으면 그것을 이어간다 (중복 작업 방지)
  const same = open.find((t) => t.target.type === type && t.target.id === targetId);
  if (same) return same;
  if (open.length >= MAX_OPEN_TASKS) throw new HttpError(429, `진행 중인 신청은 ${MAX_OPEN_TASKS}개까지예요. 끝났거나 그만둘 신청을 정리해 주세요`);
  const at = now.toISOString();
  const task: AgentTask = { id: newId(), owner: uid, target, machine: initialMachine(), stateVersion: 0, audit: [], b2gLogged: false, createdAt: at, updatedAt: at };
  await store().set(AGENT_TASKS, task.id, task as unknown as Record<string, unknown>);
  return task;
}

export async function getTask(uid: string, id: string): Promise<AgentTask> {
  if (!ID.test(id)) throw new HttpError(404, "신청 작업을 찾을 수 없어요");
  const t = await store().get<AgentTask>(AGENT_TASKS, id);
  // 남의 작업은 있는지조차 알려 주지 않는다
  if (!t || t.owner !== uid) throw new HttpError(404, "신청 작업을 찾을 수 없어요");
  return t;
}

export async function listTasks(uid: string): Promise<AgentTask[]> {
  return (await store().list<AgentTask>(AGENT_TASKS, [["owner", "==", uid]])).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 20);
}

/** 부모 화면·확장 프로그램이 보낼 수 있는 사건. CHECK 결과·작업 시작은 서버만 만든다 */
const CLIENT_EVENTS: TaskEvent["type"][] = [
  "ACTION_TAKEN",
  "AUTH_DETECTED",
  "AUTH_DONE",
  "AUTH_FAILED",
  "PREFILL_DONE",
  "REVIEW_EDIT",
  "REVIEW_APPROVED",
  "PAGE_CHANGED",
  "SUBMIT_CLICK_SEEN",
  "RESULT_SEEN",
  "RECEIPT_CONFIRMED",
  "NO_EVIDENCE",
  "CANNOT_CONFIRM",
  "START_RECOVERY",
  "NOT_SUBMITTED_CONFIRMED",
  "RECOVERY_FAILED",
  "HANDOFF",
  "CANCEL",
  "RESTART",
];

/** 클라이언트가 보낸 사건을 검증·정규화 (모르는 필드는 버린다) */
export function parseClientEvent(raw: unknown): TaskEvent {
  const e = (raw ?? {}) as Record<string, unknown>;
  const type = e.type as TaskEvent["type"];
  if (!CLIENT_EVENTS.includes(type)) throw new HttpError(400, "보낼 수 없는 사건이에요");
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
  switch (type) {
    case "AUTH_FAILED":
      return { type, technical: e.technical === true };
    case "REVIEW_APPROVED":
      // 검토 유효 시간은 서버가 정한다. 승인 번호는 브라우저가 만든 무작위 값(화면 값과 무관)
      return { type, reviewId: String(e.reviewId ?? ""), ttlMs: REVIEW_TTL_MS };
    case "PAGE_CHANGED":
      return { type };
    case "RECEIPT_CONFIRMED": {
      const ev = (e.evidence ?? {}) as Record<string, unknown>;
      const source = ev.source === "status_page" || ev.source === "parent" ? ev.source : "result_page";
      // 접수번호에 개인정보가 섞이지 않게 숫자·기호만, 가운데는 가린다
      const no = str(ev.receiptNo, 40)?.replace(/[^\dA-Za-z-]/g, "");
      const masked = no && no.length > 6 ? `${no.slice(0, 3)}${"*".repeat(no.length - 6)}${no.slice(-3)}` : no;
      return { type, evidence: { source, receiptNo: masked, note: str(ev.note, 80) } };
    }
    case "CANNOT_CONFIRM": {
      const r = e.reason;
      return { type, reason: r === "EXT_DISCONNECTED" || r === "SESSION_EXPIRED" || r === "SITE_ERROR" ? r : "REVIEW_TIMEOUT" };
    }
    case "NOT_SUBMITTED_CONFIRMED":
      return { type, source: e.source === "status_page" ? "status_page" : "parent" };
    case "HANDOFF": {
      const ok = ["SITE_UNSUPPORTED", "UNEXPECTED_SCREEN", "SESSION_EXPIRED", "EXT_DISCONNECTED", "SITE_ERROR", "PARENT_PREFERS_DIRECT"] as const;
      const r = ok.find((x) => x === e.reason) ?? "PARENT_PREFERS_DIRECT";
      return { type, reason: r };
    }
    case "CANCEL": {
      const r = e.reason === "DOC_MISSING" || e.reason === "AUTH_ABORT" ? e.reason : "USER_ABORT";
      return { type, reason: r };
    }
    default:
      return { type } as TaskEvent;
  }
}

/** 트랜잭션 안에서 한 사건 적용 (외부 호출 없음) */
async function apply(uid: string, id: string, events: TaskEvent[], expectedVersion: number | null, actor: AgentTask["audit"][number]["actor"], now: Date): Promise<AgentTask> {
  const out = await store().transact(async (tx) => {
    const t = await tx.get<AgentTask>(AGENT_TASKS, id);
    if (!t || t.owner !== uid) throw new HttpError(404, "신청 작업을 찾을 수 없어요");
    if (expectedVersion !== null && t.stateVersion !== expectedVersion) throw new HttpError(409, "다른 화면에서 이미 바뀌었어요. 새로 불러와 주세요");
    let m = t.machine;
    const audit = [...t.audit];
    try {
      for (const e of events) {
        m = transition(m, e, now);
        audit.push({ at: now.toISOString(), actor, event: e.type, ok: true });
      }
    } catch (err) {
      if (err instanceof TransitionError) throw new HttpError(409, `지금 단계(${t.machine.state})에서는 할 수 없어요`);
      throw err;
    }
    const next: AgentTask = { ...t, machine: m, stateVersion: t.stateVersion + 1, audit: audit.slice(-100), updatedAt: now.toISOString() };
    tx.set(AGENT_TASKS, id, next as unknown as Record<string, unknown>);
    return next;
  });
  if (out.machine.end && !out.b2gLogged) await reportB2G(out, now).catch(() => undefined);
  return out;
}

/** 확장 프로그램·앱 내장 Agent Browser 가 관찰해 보낼 수 있는 사건 (부모 화면 버튼 전용 사건 — RESTART·CANCEL 등 — 은 빠진다) */
export const EXTENSION_EVENTS: TaskEvent["type"][] = [
  "AUTH_DETECTED",
  "AUTH_DONE",
  "AUTH_FAILED",
  "PREFILL_DONE",
  "REVIEW_EDIT",
  "REVIEW_APPROVED",
  "PAGE_CHANGED",
  "SUBMIT_CLICK_SEEN",
  "RESULT_SEEN",
  "RECEIPT_CONFIRMED",
  "CANNOT_CONFIRM",
  "NOT_SUBMITTED_CONFIRMED",
  "START_RECOVERY",
  "HANDOFF",
];

export async function applyClientEvent(
  uid: string,
  id: string,
  raw: unknown,
  stateVersion: unknown,
  now = new Date(),
  via: "parent" | "extension" | "app" = "parent",
): Promise<AgentTask> {
  if (typeof stateVersion !== "number") throw new HttpError(400, "stateVersion 이 필요해요");
  const e = parseClientEvent(raw);
  // 기기 실행기(PC 확장 프로그램·앱 내장 Agent Browser)는 같은 허용 목록
  if ((via === "extension" || via === "app") && !EXTENSION_EVENTS.includes(e.type)) throw new HttpError(400, "기기 실행기가 보낼 수 없는 사건이에요");
  return apply(uid, id, [e], stateVersion, via, now);
}

/** 서버가 하는 확인: 사이트 허용 수준 + (혜택이면) 자격 1차 판정 → PLAN → CHECK → (EXECUTE | HANDED_OFF | CHECK 머무름) */
export async function runCheck(uid: string, id: string, now = new Date()): Promise<AgentTask> {
  const t = await getTask(uid, id);
  if (t.machine.state !== "PLAN" && t.machine.state !== "CHECK") throw new HttpError(409, "이미 확인을 마쳤어요");
  const level = await siteLevelFor(uid, t.target.site);
  let eligibility: "ELIGIBLE" | "NEEDS_CHECK" | "INELIGIBLE" = "NEEDS_CHECK";
  let ineligibleReason: "AGE" | "INCOME" | "HOUSEHOLD" | "RESIDENCY" | "PERIOD_CLOSED" | undefined;
  if (t.target.type === "benefit") {
    // 2단계 판정(규칙 엔진): 원문 조건이 확실히 안 맞을 때만 '자격 불충족 가능'으로 멈추고 부모가 고른다(그만두기/직접 진행).
    // 불명확하면 확인 필요로 계속 진행 — 최종 자격은 기관
    const { eligibilityFor } = await import("./benefits");
    const { ineligibleReason: reasonOf } = await import("@/eligibility/rules");
    const v = await eligibilityFor(uid, t.target.id, now).catch(() => null);
    if (v?.verdict === "INELIGIBLE") {
      eligibility = "INELIGIBLE";
      ineligibleReason = reasonOf(v);
    } else eligibility = v?.verdict === "ELIGIBLE" ? "ELIGIBLE" : "NEEDS_CHECK";
  } else eligibility = "ELIGIBLE";
  const events: TaskEvent[] = [...(t.machine.state === "PLAN" ? [{ type: "PLAN_READY" } as TaskEvent] : []), { type: "CHECK_DONE", level, eligibility, ...(ineligibleReason ? { ineligibleReason } : {}) }];
  return apply(uid, id, events, t.stateVersion, "server", now);
}

/** 끝난 작업을 B2G 로 (별도 프로젝트 없으면 logB2G 가 적재하지 않는다). 개인 식별 정보 없음 */
async function reportB2G(t: AgentTask, now: Date) {
  const e = t.machine.end!;
  const p = await getProfile(t.owner);
  const months = p?.children[0] ? currentMonths(p.children[0], now) : null;
  const region = t.target.sigunguCode ?? p?.interestDongs[0]?.slice(0, 5) ?? null;
  if (!region) return;
  const ok = await logB2G({
    regionCode: region,
    serviceId: t.target.id.slice(0, 40),
    stage: e.stage,
    outcome: e.outcome,
    dropCategory: e.category,
    dropReason: e.reason,
    ageGroup: ageGroupOf(months),
    timestampBucket: toBucket(now),
  });
  if (ok)
    await store().transact(async (tx) => {
      const cur = await tx.get<AgentTask>(AGENT_TASKS, t.id);
      if (cur) tx.set(AGENT_TASKS, t.id, { ...cur, b2gLogged: true } as unknown as Record<string, unknown>);
    });
}

export type { TaskState };

// --- Agent 2.0 코파일럿: 신청 기록·결과 확인 알림 (상태 머신 전이는 바꾸지 않는다) ---

/**
 * 부모가 공식 사이트에서 직접 신청을 마쳤다고 확인한 기록. 접수 증거가 아니므로 COMPLETED 로 바꾸지 않는다.
 * - submitted: true → 기록(신청일 기본 오늘), false → 기록 지움(잘못 눌렀을 때)
 * - appliedOn: 신청일(오늘 이전) · followUpOn: 결과 확인 알림 날짜(오늘~1년, null 이면 끔)
 */
export async function recordApplication(
  uid: string,
  id: string,
  patch: { submitted?: boolean; appliedOn?: string | null; followUpOn?: string | null },
  now = new Date(),
): Promise<AgentTask> {
  const { isYmd } = await import("@/lib/applySites");
  const t = await getTask(uid, id);
  const today = new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10); // 한국 날짜
  const at = now.toISOString();
  let userReport = t.userReport ?? null;
  let followUp = t.followUp ?? null;
  if (patch.submitted === false) {
    userReport = null;
    followUp = null;
  } else if (patch.submitted === true && !userReport) {
    userReport = { status: "SUBMITTED", confirmedAt: at, appliedOn: today };
  }
  if (patch.appliedOn !== undefined) {
    if (!userReport) throw new HttpError(409, "신청 완료를 먼저 기록해 주세요");
    if (patch.appliedOn !== null && (!isYmd(patch.appliedOn) || patch.appliedOn > today || patch.appliedOn < "2020-01-01")) throw new HttpError(400, "신청일이 올바르지 않아요");
    userReport = { ...userReport, appliedOn: patch.appliedOn };
  }
  if (patch.followUpOn !== undefined) {
    if (!userReport) throw new HttpError(409, "신청 완료를 먼저 기록해 주세요");
    if (patch.followUpOn === null) followUp = null;
    else {
      const max = new Date(now.getTime() + 366 * 86_400_000).toISOString().slice(0, 10);
      if (!isYmd(patch.followUpOn) || patch.followUpOn < today || patch.followUpOn > max) throw new HttpError(400, "알림 날짜는 오늘부터 1년 안으로 골라 주세요");
      followUp = { on: patch.followUpOn, sentAt: null };
    }
  }
  const next: AgentTask = {
    ...t,
    userReport,
    followUp,
    updatedAt: at,
    audit: [...t.audit, { at, actor: "parent" as const, event: patch.submitted === false ? "USER_REPORT_CLEARED" : "USER_REPORT", ok: true }].slice(-200),
  };
  await store().set(AGENT_TASKS, t.id, next as unknown as Record<string, unknown>);
  return next;
}

/** 매일 작업: 결과 확인 날이 된 신청 기록에 알림 (한 번만). 알림에는 공개 정책·시설 이름만 넣는다 */
export async function sendApplicationFollowUps(now = new Date()): Promise<{ sent: number }> {
  const { notify } = await import("./notify");
  const today = new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
  const due = (await store().list<AgentTask>(AGENT_TASKS)).filter((t) => t.followUp && !t.followUp.sentAt && t.followUp.on <= today && t.userReport);
  let sent = 0;
  for (const t of due) {
    await notify(
      t.owner,
      "application_followup",
      { title: `${t.target.name.slice(0, 40)} 결과를 확인해 보세요`, body: `${SITE_LABEL[t.target.site]} 신청현황에서 접수·결과를 확인할 수 있어요. 결과가 나오면 AI 상담에서 알려 주세요.`, link: "/agent", tag: `task:${t.id}` },
      { ref: `task:${t.id}` },
    );
    await store().set(AGENT_TASKS, t.id, { ...t, followUp: { ...t.followUp!, sentAt: now.toISOString() } } as unknown as Record<string, unknown>);
    sent++;
  }
  return { sent };
}
