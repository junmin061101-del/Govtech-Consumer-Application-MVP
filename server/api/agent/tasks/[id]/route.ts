import { handle, json, requireMember } from "@/lib/server/http";
import { getTask, view } from "@/lib/server/tasks";

/** 작업 상태 (본인만). 모델 없이 동작 → AI 한도·킬스위치와 무관 */
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    return json({ task: view(await getTask(uid, (await ctx.params).id)) });
  });
}
