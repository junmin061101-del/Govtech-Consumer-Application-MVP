import { handle, json, rateLimit, requireMember } from "@/lib/server/http";
import { runCheck, view } from "@/lib/server/tasks";

/** 서버 확인: 기관 허용 수준(Feature Flag) + 자격 1차 판정 → 다음 단계 또는 공식 사이트 인계 */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`tasks-check:${uid}`, 30, 600_000);
    return json({ task: view(await runCheck(uid, (await ctx.params).id)) });
  });
}
