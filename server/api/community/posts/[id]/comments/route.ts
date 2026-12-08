import { createComment, listComments } from "@/lib/server/community";
import { handle, json, rateLimit, readJson, requireFlag, requireMember } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string }> };

/** 댓글 목록 (답글은 원댓글 아래 replies) */
export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    await requireFlag("community");
    const { uid } = await requireMember(req);
    return json({ comments: await listComments(uid, (await ctx.params).id) });
  });
}

/** 댓글·답글 쓰기 { body, parent_id? } */
export function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    await requireFlag("community");
    const { uid } = await requireMember(req);
    await rateLimit(`comment:${uid}`, 30, 3600_000);
    const input = await readJson<{ body?: string; parent_id?: string | null }>(req);
    return json(await createComment(uid, (await ctx.params).id, input), { status: 201 });
  });
}
