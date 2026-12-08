// CareOS 2.0 §5.1 에이전트 상태 머신. 마지막 두 터치(본인인증·최종 제출)는 항상 부모가 한다(§1 불변 조건 1).
// - 상태는 아래 9개뿐. 추가하지 않는다. Playbook 실패는 상태가 아니라 AUTO_FILLING 안의 수동 분기(manual=true)다.
// - WAIT_AUTH_HITL·WAIT_SUBMIT_HITL 을 거치지 않고 COMPLETED 에 갈 수 없다.
// - DROPPED 에는 stage·dropReason 이 반드시 있어야 한다 (B2G 이탈 데이터의 원천).
import type { B2GEvent } from "@/b2g/analyticsLogger";

export const STATES = [
  "IDLE",
  "PROFILING",
  "ELIGIBILITY_CHECK",
  "DOC_PREP",
  "AUTO_FILLING",
  "WAIT_AUTH_HITL",
  "WAIT_SUBMIT_HITL",
  "COMPLETED",
  "DROPPED",
] as const;
export type AgentState = (typeof STATES)[number];

export type DropInfo = { stage: B2GEvent["stage"]; dropReason: B2GEvent["dropReason"] };

/** 상태를 바꾸는 사건 */
export type AgentEvent =
  | { type: "USER_MESSAGE" } // IDLE → PROFILING
  | { type: "PROFILE_CONFIRMED" } // 확인 카드 승인 → ELIGIBILITY_CHECK
  | { type: "ELIGIBLE_FOUND"; count: number } // ≥1 → DOC_PREP, 0 → DROPPED(ELIGIBILITY)
  | { type: "DOCS_READY" } // DOC_PREP → AUTO_FILLING
  | { type: "AUTH_SCREEN_DETECTED" } // AUTO_FILLING → WAIT_AUTH_HITL (1차 HITL)
  | { type: "AUTH_DONE"; ok: boolean } // 인증 성공 → AUTO_FILLING(잔여 칸), 취소 → DROPPED(AUTH_ABORT)
  | { type: "PLAYBOOK_STEP_FAILED"; reason: string } // AUTO_FILLING 유지 + 수동 분기
  | { type: "FILL_COMPLETE" } // AUTO_FILLING → WAIT_SUBMIT_HITL (2차 HITL), 인증을 거친 뒤에만
  | { type: "SUBMIT_APPROVED" } // 부모가 제출 → COMPLETED
  | { type: "SUBMIT_REJECTED" } // 부모가 거부 → DROPPED(SUBMIT, USER_ABORT)
  | ({ type: "DROP" } & Partial<DropInfo>); // 어느 단계에서든 중단 (stage·dropReason 필수)

export interface MachineContext {
  state: AgentState;
  /** 1차 HITL(간편인증)을 실제로 통과했는가 */
  authPassed: boolean;
  /** 2차 HITL(제출 확인)에 들어갔는가 */
  submitShown: boolean;
  /** Playbook 단계 실패로 부모에게 해당 화면을 직접 요청 중 */
  manual: boolean;
  manualReason?: string;
  drop?: DropInfo;
  history: AgentState[];
}

export class TransitionError extends Error {
  constructor(from: AgentState, event: string, why = "허용되지 않은 전이") {
    super(`${from} --${event}--> 거부: ${why}`);
    this.name = "TransitionError";
  }
}

/** 상태별 허용 사건 */
const ALLOWED: Record<AgentState, AgentEvent["type"][]> = {
  IDLE: ["USER_MESSAGE", "DROP"],
  PROFILING: ["PROFILE_CONFIRMED", "DROP"],
  ELIGIBILITY_CHECK: ["ELIGIBLE_FOUND", "DROP"],
  DOC_PREP: ["DOCS_READY", "DROP"],
  AUTO_FILLING: ["AUTH_SCREEN_DETECTED", "PLAYBOOK_STEP_FAILED", "FILL_COMPLETE", "DROP"],
  WAIT_AUTH_HITL: ["AUTH_DONE", "DROP"],
  WAIT_SUBMIT_HITL: ["SUBMIT_APPROVED", "SUBMIT_REJECTED", "DROP"],
  COMPLETED: [],
  DROPPED: [],
};

/** 상태 → B2G 단계 (중단 시 기본값 제안용) */
export const STAGE_OF: Partial<Record<AgentState, DropInfo["stage"]>> = {
  PROFILING: "ELIGIBILITY",
  ELIGIBILITY_CHECK: "ELIGIBILITY",
  DOC_PREP: "DOC_PREP",
  AUTO_FILLING: "AUTO_FILL",
  WAIT_AUTH_HITL: "AUTH",
  WAIT_SUBMIT_HITL: "SUBMIT",
};

export function initialContext(): MachineContext {
  return { state: "IDLE", authPassed: false, submitShown: false, manual: false, history: ["IDLE"] };
}

function dropTo(ctx: MachineContext, info: Partial<DropInfo> | undefined, event: string): MachineContext {
  if (!info?.stage || !info?.dropReason) throw new TransitionError(ctx.state, event, "DROPPED 에는 stage·dropReason 이 필요해요");
  return { ...ctx, state: "DROPPED", drop: { stage: info.stage, dropReason: info.dropReason }, manual: false, history: [...ctx.history, "DROPPED"] };
}

/** 순수 전이 함수: 잘못된 전이는 던진다 */
export function transition(ctx: MachineContext, event: AgentEvent): MachineContext {
  if (!ALLOWED[ctx.state].includes(event.type)) throw new TransitionError(ctx.state, event.type);
  const go = (state: AgentState, patch: Partial<MachineContext> = {}): MachineContext => ({ ...ctx, ...patch, state, history: [...ctx.history, state] });

  switch (event.type) {
    case "USER_MESSAGE":
      return go("PROFILING");
    case "PROFILE_CONFIRMED":
      return go("ELIGIBILITY_CHECK");
    case "ELIGIBLE_FOUND":
      return event.count > 0 ? go("DOC_PREP") : dropTo(ctx, { stage: "ELIGIBILITY", dropReason: "NONE" }, event.type);
    case "DOCS_READY":
      return go("AUTO_FILLING", { manual: false });
    case "AUTH_SCREEN_DETECTED":
      return go("WAIT_AUTH_HITL");
    case "AUTH_DONE":
      return event.ok ? go("AUTO_FILLING", { authPassed: true }) : dropTo(ctx, { stage: "AUTH", dropReason: "AUTH_ABORT" }, event.type);
    case "PLAYBOOK_STEP_FAILED":
      // 상태를 늘리지 않는다: AUTO_FILLING 에 머물며 수동 분기
      return { ...ctx, manual: true, manualReason: event.reason };
    case "FILL_COMPLETE":
      if (!ctx.authPassed) throw new TransitionError(ctx.state, event.type, "본인인증(1차 HITL)을 거치지 않았어요");
      return go("WAIT_SUBMIT_HITL", { submitShown: true, manual: false });
    case "SUBMIT_APPROVED":
      if (!ctx.authPassed || !ctx.submitShown) throw new TransitionError(ctx.state, event.type, "인증·제출 확인 없이 완료할 수 없어요");
      return go("COMPLETED");
    case "SUBMIT_REJECTED":
      return dropTo(ctx, { stage: "SUBMIT", dropReason: "USER_ABORT" }, event.type);
    case "DROP":
      return dropTo(ctx, event, event.type);
  }
}

/** HITL·이탈 훅을 붙인 실행기. 모든 이탈 지점에서 B2G 이벤트를 남긴다 (§6.5 6단계) */
export interface MachineHooks {
  onAuthHitl?: () => void; // SHOW_AUTH_SHEET 를 띄운다
  onSubmitHitl?: () => void; // SHOW_SUBMIT_CONFIRM 을 띄운다
  onManual?: (reason: string) => void; // 해당 화면만 부모에게 요청
  onDropped?: (drop: DropInfo) => void | Promise<void>; // B2G 적재
  onCompleted?: () => void | Promise<void>;
}

export function createMachine(hooks: MachineHooks = {}, ctx: MachineContext = initialContext()) {
  let cur = ctx;
  return {
    get context() {
      return cur;
    },
    async send(event: AgentEvent): Promise<MachineContext> {
      const next = transition(cur, event);
      const entered = next.state !== cur.state;
      cur = next;
      if (entered && next.state === "WAIT_AUTH_HITL") hooks.onAuthHitl?.();
      if (entered && next.state === "WAIT_SUBMIT_HITL") hooks.onSubmitHitl?.();
      if (event.type === "PLAYBOOK_STEP_FAILED") hooks.onManual?.(event.reason);
      if (entered && next.state === "DROPPED") await hooks.onDropped?.(next.drop!);
      if (entered && next.state === "COMPLETED") await hooks.onCompleted?.();
      return cur;
    },
  };
}
