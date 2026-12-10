import { handle, json, rateLimit, requireMember } from "@/lib/server/http";
import { benefitDetail } from "@/lib/server/benefits";
import { ONCE_HEADER, onceAnswersDecode } from "@/lib/benefits";

/** 혜택 상세 (지원대상·선정기준·지원내용·신청방법·원문 출처) */
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`benefits:${uid}`, 60, 60_000);
    return json({ benefit: await benefitDetail(uid, decodeURIComponent((await ctx.params).id), new Date(), onceAnswersDecode(req.headers.get(ONCE_HEADER))) });
  });
}
