import { describe, expect, it, vi } from "vitest";
import { createMachine, initialContext, STATES, transition, TransitionError, type AgentEvent, type MachineContext } from "@/agent/stateMachine";

const run = (events: AgentEvent[], ctx: MachineContext = initialContext()) => events.reduce(transition, ctx);
const toFilling: AgentEvent[] = [{ type: "USER_MESSAGE" }, { type: "PROFILE_CONFIRMED" }, { type: "ELIGIBLE_FOUND", count: 3 }, { type: "DOCS_READY" }];

describe("agent/stateMachine", () => {
  it("정상 흐름: 인증 HITL → 잔여 채움 → 제출 HITL → 완료", () => {
    const c = run([...toFilling, { type: "AUTH_SCREEN_DETECTED" }, { type: "AUTH_DONE", ok: true }, { type: "FILL_COMPLETE" }, { type: "SUBMIT_APPROVED" }]);
    expect(c.state).toBe("COMPLETED");
    expect(c.history).toEqual(["IDLE", "PROFILING", "ELIGIBILITY_CHECK", "DOC_PREP", "AUTO_FILLING", "WAIT_AUTH_HITL", "AUTO_FILLING", "WAIT_SUBMIT_HITL", "COMPLETED"]);
    expect(STATES).toHaveLength(9);
  });

  it("HITL 없이 COMPLETED 불가: 인증 없이 제출 단계·완료로 못 간다", () => {
    const filling = run(toFilling);
    expect(() => transition(filling, { type: "FILL_COMPLETE" })).toThrow(TransitionError);
    expect(() => transition(filling, { type: "SUBMIT_APPROVED" })).toThrow(TransitionError);
    // 상태를 직접 꾸며도 인증·제출 확인 흔적이 없으면 거부
    expect(() => transition({ ...filling, state: "WAIT_SUBMIT_HITL" }, { type: "SUBMIT_APPROVED" })).toThrow(TransitionError);
    for (const s of STATES.filter((x) => x !== "WAIT_SUBMIT_HITL")) {
      expect(() => transition({ ...initialContext(), state: s, authPassed: true, submitShown: true }, { type: "SUBMIT_APPROVED" })).toThrow(TransitionError);
    }
  });

  it("금지 전이 throw (건너뛰기·종료 상태에서 이동)", () => {
    expect(() => transition(initialContext(), { type: "DOCS_READY" })).toThrow(TransitionError);
    expect(() => run([{ type: "USER_MESSAGE" }, { type: "AUTH_SCREEN_DETECTED" }])).toThrow(TransitionError);
    const done = run([...toFilling, { type: "AUTH_SCREEN_DETECTED" }, { type: "AUTH_DONE", ok: true }, { type: "FILL_COMPLETE" }, { type: "SUBMIT_APPROVED" }]);
    expect(() => transition(done, { type: "USER_MESSAGE" })).toThrow(TransitionError);
  });

  it("DROPPED 에 stage·dropReason 이 없으면 throw, 있으면 기록", () => {
    const p = run([{ type: "USER_MESSAGE" }]);
    expect(() => transition(p, { type: "DROP" })).toThrow(/stage·dropReason/);
    expect(() => transition(p, { type: "DROP", stage: "ELIGIBILITY" })).toThrow(TransitionError);
    expect(transition(p, { type: "DROP", stage: "ELIGIBILITY", dropReason: "USER_ABORT" }).drop).toEqual({ stage: "ELIGIBILITY", dropReason: "USER_ABORT" });
    expect(run([...toFilling, { type: "AUTH_SCREEN_DETECTED" }, { type: "AUTH_DONE", ok: false }]).drop).toEqual({ stage: "AUTH", dropReason: "AUTH_ABORT" });
    expect(run([{ type: "USER_MESSAGE" }, { type: "PROFILE_CONFIRMED" }, { type: "ELIGIBLE_FOUND", count: 0 }]).state).toBe("DROPPED");
  });

  it("Playbook 실패는 상태가 아니라 AUTO_FILLING 안의 수동 분기", () => {
    const c = run([...toFilling, { type: "PLAYBOOK_STEP_FAILED", reason: "주소 칸을 찾지 못함" }]);
    expect(c.state).toBe("AUTO_FILLING");
    expect(c.manual).toBe(true);
  });

  it("훅: 인증·제출 HITL 을 띄우고, 이탈은 B2G 로 남긴다", async () => {
    const hooks = { onAuthHitl: vi.fn(), onSubmitHitl: vi.fn(), onDropped: vi.fn(), onManual: vi.fn(), onCompleted: vi.fn() };
    const m = createMachine(hooks);
    for (const e of [...toFilling, { type: "PLAYBOOK_STEP_FAILED", reason: "x" } as const, { type: "AUTH_SCREEN_DETECTED" } as const, { type: "AUTH_DONE", ok: true } as const, { type: "FILL_COMPLETE" } as const])
      await m.send(e);
    expect(hooks.onAuthHitl).toHaveBeenCalledTimes(1);
    expect(hooks.onSubmitHitl).toHaveBeenCalledTimes(1);
    expect(hooks.onManual).toHaveBeenCalledWith("x");
    await m.send({ type: "SUBMIT_REJECTED" });
    expect(hooks.onDropped).toHaveBeenCalledWith({ stage: "SUBMIT", dropReason: "USER_ABORT" });
    expect(hooks.onCompleted).not.toHaveBeenCalled();
  });
});
