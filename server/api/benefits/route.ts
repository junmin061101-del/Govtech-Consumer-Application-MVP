import { handle, json, rateLimit, requireMember } from "@/lib/server/http";
import { listBenefits } from "@/lib/server/benefits";
import { ONCE_HEADER, onceAnswersDecode } from "@/lib/benefits";

/** 내 가족 정보로 고른 혜택 1차 후보 (최종 자격은 담당 기관 판정) */
export function GET(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`benefits:${uid}`, 60, 60_000);
    // 어린이집 이용·고용보험·아이 국적 답은 요청 헤더로만 받고 저장하지 않는다 (1회성 입력)
    return json(await listBenefits(uid, new Date(), onceAnswersDecode(req.headers.get(ONCE_HEADER))));
  });
}
