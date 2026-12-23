// '내 신청' 화면 공통 규칙 (웹 components/TaskPanel · 모바일 앱 공용, 순수 값).
import type { LinkKind } from "./applySites";

// 모델을 쓰지 않는다 (AI 한도·킬스위치와 무관하게 상태 확인·복구·인계가 된다). 제출 버튼은 공식 사이트에서 부모가 누른다.

export type Machine = { state: string; level: string | null; review: { invalidated: boolean } | null; evidence: { receiptNo?: string; note?: string } | null };
/** 부모가 확인한 신청 기록 (공식 접수 확인과 다르다) · 결과 확인 알림 */
export type UserReport = { status: "SUBMITTED"; confirmedAt: string; appliedOn: string | null };
export type FollowUp = { on: string; sentAt: string | null };
export type Task = {
  id: string;
  stateVersion: number;
  target: { name: string; officialUrl: string; site: string; linkKind?: LinkKind };
  siteLabel: string;
  machine: Machine;
  updatedAt: string;
  userReport?: UserReport | null;
  followUp?: FollowUp | null;
};

/** 상태 → 부모에게 보여 줄 말 (현재 단계 · 부모가 할 일) */
export const TASK_LABEL: Record<string, { step: string; todo: string; tone: "ok" | "warn" | "plain" }> = {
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
export const ACTIVE_STATES = ["PLAN", "CHECK", "EXECUTE", "WAIT_USER", "REVIEW", "SUBMIT", "VERIFY", "UNKNOWN", "RECOVERING"];

/** 보여 줄 작업: 진행 중이거나 3일 안에 바뀐 것, 결과 확인 알림이 남은 것 (최대 5개는 화면이 자른다) */
export const shownTasks = (tasks: Task[], now = Date.now()) =>
  tasks.filter((t) => ACTIVE_STATES.includes(t.machine.state) || now - Date.parse(t.updatedAt) < 3 * 86_400_000 || (t.followUp && !t.followUp.sentAt));

/** 부모가 확인한 신청 기록 한 줄 (공식 접수와 구분해 표시) */
export function reportLine(t: Pick<Task, "userReport" | "followUp" | "machine">): string | null {
  if (!t.userReport) return null;
  const md = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`;
  const parts = [`부모님 확인: 신청 완료${t.userReport.appliedOn ? ` (${md(t.userReport.appliedOn)})` : ""}`];
  if (t.machine.state !== "COMPLETED") parts.push("공식 접수는 아직 확인 전");
  if (t.followUp) parts.push(t.followUp.sentAt ? "결과 확인 알림 보냄" : `결과 확인 알림 ${md(t.followUp.on)}`);
  return parts.join(" · ");
}

/** 상태별 부모 행동 버튼 (서버 이벤트). 제출은 앱이 하지 않는다 */
export type TaskAction = { label: string; event: Record<string, unknown> };
export function taskActions(state: string): TaskAction[] {
  if (state === "SUBMIT")
    return [
      { label: "제출 결과를 모르겠어요", event: { type: "CANNOT_CONFIRM", reason: "REVIEW_TIMEOUT" } },
      { label: "제출 안 했어요", event: { type: "NOT_SUBMITTED_CONFIRMED", source: "parent" } },
    ];
  if (state === "UNKNOWN") return [{ label: "신청현황 확인 시작", event: { type: "START_RECOVERY" } }];
  if (state === "RECOVERING")
    return [
      { label: "접수돼 있어요", event: { type: "RECEIPT_CONFIRMED", evidence: { source: "status_page", note: "신청현황에서 접수 확인" } } },
      { label: "접수 안 돼 있어요", event: { type: "NOT_SUBMITTED_CONFIRMED", source: "status_page" } },
      { label: "확인이 안 돼요", event: { type: "RECOVERY_FAILED" } },
    ];
  return [];
}
export const canCancel = (state: string) => ["PLAN", "CHECK", "EXECUTE", "WAIT_USER", "REVIEW"].includes(state);
export const hasPlan = (state: string) => !["COMPLETED", "CANCELLED"].includes(state);

export type PlanStep = { kind: string; title: string; items: string[]; by: "parent" | "careos" | "both"; fromSource: boolean };
export type Plan = { steps: PlanStep[]; notice: string };
