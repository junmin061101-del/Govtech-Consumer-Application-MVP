import { toggleLike } from "@/lib/server/community";
import { handle, json, rateLimit, requireFlag, requireMember } from "@/lib/server/http";

/** 공감 토글 */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireFlag("community");
    const { uid } = await requireMember(req);
    await rateLimit(`like:${uid}`, 120, 3600_000);
    return json(await toggleLike(uid, (await ctx.params).id));
  });
}
