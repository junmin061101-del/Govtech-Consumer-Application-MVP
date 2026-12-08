import { deleteOwnComment, reportComment } from "@/lib/server/community";
import { handle, json, rateLimit, requireFlag, requireMember } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string }> };

/** 댓글 신고 */
export function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    await requireFlag("community");
    const { uid } = await requireMember(req);
    await rateLimit(`report:${uid}`, 30, 3600_000);
    return json(await reportComment(uid, (await ctx.params).id));
  });
}

/** 내 댓글 삭제 */
export function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    await requireFlag("community");
    const { uid } = await requireMember(req);
    await deleteOwnComment(uid, (await ctx.params).id);
    return json({ ok: true });
  });
}
