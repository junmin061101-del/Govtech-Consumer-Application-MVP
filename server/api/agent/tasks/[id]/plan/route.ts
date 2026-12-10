import { handle, json, rateLimit, requireMember } from "@/lib/server/http";
import { buildPlan } from "@/lib/server/plan";
import { getTask } from "@/lib/server/tasks";

/** 신청 작업의 준비 체크리스트 (본인 작업만, 모델 호출 없음) */
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`tasks-plan:${uid}`, 60, 600_000);
    const t = await getTask(uid, (await ctx.params).id);
    return json({ plan: await buildPlan(uid, t.target.type, t.target.id) });
  });
}
