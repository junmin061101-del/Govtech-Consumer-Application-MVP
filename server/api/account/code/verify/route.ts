import { verifyCode, type Purpose } from "@/lib/server/account";
import { sessionFrom } from "@/lib/server/auth";
import { clientIp, handle, json, rateLimit, readJson } from "@/lib/server/http";

const PURPOSES: Purpose[] = ["reset", "find_id", "change_email"];

export function POST(req: Request) {
  return handle(async () => {
    const body = await readJson<{ purpose?: Purpose; email?: string; phone?: string; newEmail?: string; code?: string }>(req);
    const purpose = PURPOSES.find((p) => p === body.purpose);
    if (!purpose) return json({ error: "잘못된 요청이에요" }, { status: 400 });
    await rateLimit(`code-verify-ip:${clientIp(req)}`, 30, 3600_000);
    const s = await sessionFrom(req);
    return json({ ok: true, ...(await verifyCode({ ...body, purpose }, s?.uid ?? null)) });
  });
}
