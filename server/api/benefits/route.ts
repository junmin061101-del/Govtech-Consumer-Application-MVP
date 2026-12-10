import { handle, json, rateLimit, requireMember } from "@/lib/server/http";
import { listBenefits } from "@/lib/server/benefits";
import { onceAnswersFromUrl } from "@/lib/benefits";

/** 내 가족 정보로 고른 혜택 1차 후보 (최종 자격은 담당 기관 판정) */
export function GET(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`benefits:${uid}`, 60, 60_000);
    // 어린이집 이용·고용보험 같은 답은 쿼리로만 받고 저장하지 않는다 (1회성 입력)
    return json(await listBenefits(uid, new Date(), onceAnswersFromUrl(req.url)));
  });
}
