// 신청 작업 상태 머신 (docs/agent/STATE_MACHINE.md) — 부모 직접 인증·제출, 결과 불명·복구·인계 구분
import { describe, expect, it } from "vitest";
import { ALLOWED_ACTIONS, initialMachine, isAllowedAction, MAX_ACTIONS, POSSIBLY_SUBMITTED, reviewMatches, STATES, transition, TransitionError, type TaskEvent, type TaskMachine } from "@/agent/stateMachine";

const T0 = new Date("2026-12-09T03:00:00Z");
const DIGEST = "a".repeat(32);
const run = (events: TaskEvent[], from: TaskMachine = initialMachine(), now = T0) => events.reduce((m, e) => transition(m, e, now), from);
const toExecute: TaskEvent[] = [{ type: "PLAN_READY" }, { type: "CHECK_DONE", level: "L4", eligibility: "ELIGIBLE" }];
const toSubmit: TaskEvent[] = [...toExecute, { type: "AUTH_DETECTED" }, { type: "AUTH_DONE" }, { type: "PREFILL_DONE" }, { type: "REVIEW_APPROVED", reviewId: DIGEST, ttlMs: 5 * 60_000 }];

describe("상태 머신 — 정상 흐름", () => {
  it("13개 상태, 8단계 순서: PLAN → CHECK → EXECUTE → WAIT_USER → REVIEW → SUBMIT → VERIFY → COMPLETED", () => {
    expect(STATES).toHaveLength(13);
    const m = run([...toSubmit, { type: "SUBMIT_CLICK_SEEN" }, { type: "RESULT_SEEN" }, { type: "RECEIPT_CONFIRMED", evidence: { source: "result_page", receiptNo: "2026-****-1234" } }]);
    expect(m.state).toBe("COMPLETED");
    expect(m.history.map((h) => h.to)).toEqual(["CHECK", "EXECUTE", "WAIT_USER", "EXECUTE", "REVIEW", "SUBMIT", "VERIFY", "COMPLETED"]);
    expect(m.end).toMatchObject({ outcome: "COMPLETED", category: "NONE" });
    expect(m.evidence).toMatchObject({ source: "result_page", receiptNo: "2026-****-1234" });
  });

  it("접수 증거 없이는 완료가 아니다", () => {
    const v = run([...toSubmit, { type: "RESULT_SEEN" }]);
    expect(() => transition(v, { type: "RECEIPT_CONFIRMED", evidence: { source: "result_page" } }, T0)).toThrow(/증거/);
    expect(transition(v, { type: "NO_EVIDENCE" }, T0)).toMatchObject({ state: "UNKNOWN", end: { outcome: "UNKNOWN", category: "RESULT_UNKNOWN" } });
  });
});

describe("부모 직접 인증·제출", () => {
  it("시스템은 제출 클릭·인증 칸 입력을 어떤 상태에서도 할 수 없다", () => {
    for (const s of STATES) {
      expect(isAllowedAction(s, "click_submit")).toBe(false);
      expect(isAllowedAction(s, "fill_auth_field")).toBe(false);
      expect(isAllowedAction(s, "fill_secret_field")).toBe(false);
    }
    expect(ALLOWED_ACTIONS.SUBMIT).toEqual(["highlight_submit_button", "observe_click", "observe_result"]);
    expect(isAllowedAction("WAIT_USER", "fill_allowed_field")).toBe(false);
    expect(isAllowedAction("EXECUTE", "fill_allowed_field")).toBe(true);
  });

  it("검토 기록은 화면 일치 확인용: 승인 뒤 값이 바뀌면 무효 → 재검토 (제출 자체는 막지 않음)", () => {
    const s = run(toSubmit);
    expect(reviewMatches(s, DIGEST, T0)).toEqual({ ok: true });
    expect(reviewMatches(s, "b".repeat(32), T0)).toEqual({ ok: false, why: "CHANGED" });
    expect(reviewMatches(s, DIGEST, new Date(T0.getTime() + 6 * 60_000))).toEqual({ ok: false, why: "EXPIRED" });
    const changed = transition(s, { type: "PAGE_CHANGED" }, T0);
    expect(changed.state).toBe("REVIEW");
    expect(changed.review?.invalidated).toBe(true);
    expect(reviewMatches(changed, DIGEST, T0)).toEqual({ ok: false, why: "INVALIDATED" });
    // 값 비교는 브라우저가 한다: PAGE_CHANGED 는 '바뀌었다'는 알림뿐(값·해시 없음). 이미 재검토 중이면 받지 않는다
    expect(() => transition(changed, { type: "PAGE_CHANGED" }, T0)).toThrow(TransitionError);
    // 승인 번호는 무작위 128비트 hex 만 (해시 같은 64자리·이상한 값 거부)
    expect(() => run([...toSubmit.slice(0, -1), { type: "REVIEW_APPROVED", reviewId: "x", ttlMs: 1 }])).toThrow(TransitionError);
    expect(() => run([...toSubmit.slice(0, -1), { type: "REVIEW_APPROVED", reviewId: "a".repeat(64), ttlMs: 1 }])).toThrow(TransitionError);
    // 예전 형식(digest) 기록은 유효하지 않음
    expect(reviewMatches({ ...s, review: { ...s.review!, reviewId: undefined as unknown as string } }, DIGEST, T0)).toEqual({ ok: false, why: "NO_REVIEW" });
  });

  it("인증 단계: 부모가 그만두면 사용자 중단, 기술 문제면 시스템 오류 인계", () => {
    const w = run([...toExecute, { type: "AUTH_DETECTED" }]);
    expect(transition(w, { type: "AUTH_FAILED", technical: false }, T0)).toMatchObject({ state: "CANCELLED", end: { category: "USER_STOPPED", reason: "AUTH_ABORT" } });
    expect(transition(w, { type: "AUTH_FAILED", technical: true }, T0)).toMatchObject({ state: "HANDED_OFF", end: { category: "SYSTEM_ERROR", reason: "AUTH_ERROR" } });
  });
});

describe("결과 불명 · 복구 · 검토 만료", () => {
  it("제출 클릭을 못 봤다는 것만으로 미제출로 보지 않는다: 확인 불가면 UNKNOWN", () => {
    const s = run(toSubmit);
    expect(s.submitClickSeen).toBe(false);
    expect(transition(s, { type: "CANNOT_CONFIRM", reason: "REVIEW_TIMEOUT" }, T0)).toMatchObject({ state: "UNKNOWN", end: { category: "RESULT_UNKNOWN", reason: "RESULT_UNCONFIRMED" } });
    expect(transition(s, { type: "CANNOT_CONFIRM", reason: "EXT_DISCONNECTED" }, T0)).toMatchObject({ state: "UNKNOWN", end: { reason: "EXT_DISCONNECTED" } });
  });

  it("미제출이 실제로 확인될 때만 REVIEW_EXPIRED (신청현황 또는 부모 확인)", () => {
    const s = run(toSubmit);
    expect(transition(s, { type: "NOT_SUBMITTED_CONFIRMED", source: "status_page" }, T0)).toMatchObject({ state: "REVIEW_EXPIRED", end: { category: "USER_STOPPED", reason: "REVIEW_NOT_SUBMITTED" } });
    const u = transition(s, { type: "CANNOT_CONFIRM", reason: "SITE_ERROR" }, T0);
    const r = transition(u, { type: "START_RECOVERY" }, T0);
    expect(r.state).toBe("RECOVERING");
    expect(transition(r, { type: "NOT_SUBMITTED_CONFIRMED", source: "status_page" }, T0).state).toBe("REVIEW_EXPIRED");
    expect(transition(r, { type: "RECEIPT_CONFIRMED", evidence: { source: "status_page", note: "신청현황에 접수됨" } }, T0).state).toBe("COMPLETED");
    expect(transition(r, { type: "RECOVERY_FAILED" }, T0)).toMatchObject({ state: "HANDED_OFF", end: { outcome: "UNKNOWN", category: "RESULT_UNKNOWN" } });
    // 만료 뒤 다시 시작
    expect(transition(transition(s, { type: "NOT_SUBMITTED_CONFIRMED", source: "parent" }, T0), { type: "RESTART" }, T0).state).toBe("PLAN");
  });

  it("제출됐을 수 있는 상태(VERIFY·UNKNOWN·RECOVERING)와 SUBMIT 에서는 '그만두기'가 없다 — 확인이 먼저", () => {
    const s = run(toSubmit);
    expect(() => transition(s, { type: "CANCEL" }, T0)).toThrow(TransitionError);
    for (const st of POSSIBLY_SUBMITTED) {
      const m = { ...initialMachine(), state: st };
      expect(() => transition(m, { type: "CANCEL" }, T0)).toThrow(TransitionError);
      expect(() => transition(m, { type: "HANDOFF", reason: "SITE_ERROR" }, T0)).toThrow(TransitionError);
    }
    // UNKNOWN 에서 할 수 있는 건 복구 시작뿐 (재제출 안내 없음)
    expect(ALLOWED_ACTIONS.UNKNOWN).not.toContain("highlight_submit_button");
    expect(isAllowedAction("UNKNOWN", "suggest_resubmit_while_unknown")).toBe(false);
  });

  it("끝난 상태는 더 바뀌지 않는다 (REVIEW_EXPIRED 의 다시 시작만)", () => {
    const done = run([...toSubmit, { type: "RESULT_SEEN" }, { type: "RECEIPT_CONFIRMED", evidence: { source: "result_page", receiptNo: "1" } }]);
    expect(() => transition(done, { type: "RESULT_SEEN" }, T0)).toThrow(TransitionError);
    expect(() => transition(done, { type: "CANCEL" }, T0)).toThrow(TransitionError);
  });
});

describe("인계 · 중단 · 자격 · 행동 상한", () => {
  it("L1·L2 사이트는 사전 작성 없이 미지원 인계", () => {
    expect(run([{ type: "PLAN_READY" }, { type: "CHECK_DONE", level: "L2", eligibility: "ELIGIBLE" }])).toMatchObject({ state: "HANDED_OFF", end: { category: "UNSUPPORTED_HANDOFF", reason: "SITE_UNSUPPORTED" } });
  });

  it("자격 불충족이면 부모가 고를 때까지 CHECK: 그만두면 자격 불충족, 직접 진행이면 미지원 인계", () => {
    const c = run([{ type: "PLAN_READY" }, { type: "CHECK_DONE", level: "L4", eligibility: "INELIGIBLE", ineligibleReason: "AGE" }]);
    expect(c.state).toBe("CHECK");
    expect(transition(c, { type: "CANCEL" }, T0)).toMatchObject({ state: "CANCELLED", end: { category: "INELIGIBLE", reason: "AGE" } });
    expect(transition(c, { type: "HANDOFF", reason: "PARENT_PREFERS_DIRECT" }, T0)).toMatchObject({ state: "HANDED_OFF", end: { category: "UNSUPPORTED_HANDOFF" } });
  });

  it("사용자 중단은 '사용자 중단'으로 (수요 포기로 단정하지 않음), 기술 문제 인계는 시스템 오류로", () => {
    const e = run(toExecute);
    expect(transition(e, { type: "CANCEL" }, T0).end).toMatchObject({ category: "USER_STOPPED", reason: "USER_ABORT", stage: "EXECUTE" });
    expect(transition(e, { type: "HANDOFF", reason: "UNEXPECTED_SCREEN" }, T0).end).toMatchObject({ category: "SYSTEM_ERROR" });
    expect(transition(e, { type: "HANDOFF", reason: "SESSION_EXPIRED" }, T0).end).toMatchObject({ category: "SYSTEM_ERROR" });
  });

  it(`브라우저 행동은 작업당 ${MAX_ACTIONS}회 — 넘으면 인계`, () => {
    let m = run(toExecute);
    for (let i = 0; i < MAX_ACTIONS; i++) m = transition(m, { type: "ACTION_TAKEN" }, T0);
    expect(m.state).toBe("EXECUTE");
    expect(transition(m, { type: "ACTION_TAKEN" }, T0)).toMatchObject({ state: "HANDED_OFF", end: { category: "SYSTEM_ERROR", reason: "ACTION_LIMIT" } });
  });

  it("허용되지 않은 전이는 상태를 바꾸지 않고 거부", () => {
    const m = initialMachine();
    expect(() => transition(m, { type: "RESULT_SEEN" }, T0)).toThrow(TransitionError);
    expect(m.state).toBe("PLAN");
  });
});
