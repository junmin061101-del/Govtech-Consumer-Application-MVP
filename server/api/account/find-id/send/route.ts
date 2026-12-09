// 아이디 찾기 인증번호 발송 (로그인 없이). 가입 여부와 무관하게 같은 응답.
import { createHash } from "node:crypto";
import { sendFindIdCode } from "@/lib/server/account";
import { clientIp, handle, json, rateLimit, readJson } from "@/lib/server/http";

export function POST(req: Request) {
  return handle(async () => {
    const { phone } = await readJson<{ phone?: string }>(req);
    await rateLimit(`code-ip:${clientIp(req)}`, 20, 3600_000);
    // 같은 번호로는 시간당 5번까지 (원문 대신 해시를 키로)
    const key = createHash("sha256").update(String(phone ?? "").replace(/\D/g, "")).digest("hex").slice(0, 32);
    await rateLimit(`code-to:${key}`, 5, 3600_000);
    return json({ ok: true, ...(await sendFindIdCode(phone)) });
  });
}
