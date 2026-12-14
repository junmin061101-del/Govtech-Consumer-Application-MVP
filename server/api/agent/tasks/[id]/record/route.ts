import { handle, json, rateLimit, readJson, requireMember } from "@/lib/server/http";
import { recordApplication, view } from "@/lib/server/tasks";

/**
 * Agent 2.0 신청 기록 (부모가 직접): 신청 완료 확인·신청일·결과 확인 알림 날짜. 모델 없이 동작.
 * 부모가 확인한 기록일 뿐 공식 접수 확인이 아니다 (상태 머신의 COMPLETED 와 구분).
 */
export function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`task-record:${uid}`, 30, 60_000);
    const b = await readJson<{ submitted?: unknown; appliedOn?: unknown; followUpOn?: unknown }>(req);
    const opt = (v: unknown) => (v === undefined ? undefined : v === null ? null : String(v));
    const t = await recordApplication(uid, (await ctx.params).id, {
      submitted: typeof b.submitted === "boolean" ? b.submitted : undefined,
      appliedOn: opt(b.appliedOn),
      followUpOn: opt(b.followUpOn),
    });
    return json({ task: view(t) });
  });
}
