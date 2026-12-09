import { verifyFindIdCode } from "@/lib/server/account";
import { clientIp, handle, json, rateLimit, readJson } from "@/lib/server/http";

export function POST(req: Request) {
  return handle(async () => {
    await rateLimit(`code-verify-ip:${clientIp(req)}`, 30, 3600_000);
    const { phone, code } = await readJson<{ phone?: string; code?: string }>(req);
    return json({ ok: true, ...(await verifyFindIdCode(phone, code)) });
  });
}
