import { handle, json, requireMember } from "@/lib/server/http";
import { listBenefits } from "@/lib/server/benefits";

/** 내 가족 정보로 고른 혜택 1차 후보 (최종 자격은 담당 기관 판정) */
export function GET(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    return json(await listBenefits(uid));
  });
}
