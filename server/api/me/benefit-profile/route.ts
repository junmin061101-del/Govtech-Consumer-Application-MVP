import { handle, json, rateLimit, readJson, requireMember } from "@/lib/server/http";
import { clearBenefitProfile, getBenefitProfile, saveBenefitProfile } from "@/lib/server/benefits";

// 혜택 판별용 선택 정보 (가구 상황·소득 구간·임신 여부·사는 시군구). 볼트로 암호화해 저장한다.
export function GET(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    return json({ profile: await getBenefitProfile(uid) });
  });
}

export function PUT(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`benefit-profile:${uid}`, 20, 60_000);
    return json({ profile: await saveBenefitProfile(uid, await readJson(req)) });
  });
}

/** 언제든 지운다 */
export function DELETE(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await clearBenefitProfile(uid);
    return json({ ok: true });
  });
}
