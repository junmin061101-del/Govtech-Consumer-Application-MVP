// 인증번호 발송 (아이디 찾기·비밀번호 재설정은 로그인 없이, 이메일 변경은 로그인 필요)
import { createHash } from "node:crypto";
import { sendCode, type Purpose } from "@/lib/server/account";
import { sessionFrom } from "@/lib/server/auth";
import { clientIp, handle, json, rateLimit, readJson } from "@/lib/server/http";

const PURPOSES: Purpose[] = ["reset", "find_id", "change_email"];

export function POST(req: Request) {
  return handle(async () => {
    const body = await readJson<{ purpose?: Purpose; email?: string; phone?: string; newEmail?: string }>(req);
    const purpose = PURPOSES.find((p) => p === body.purpose);
    if (!purpose) return json({ error: "잘못된 요청이에요" }, { status: 400 });
    const s = await sessionFrom(req);
    await rateLimit(`code-ip:${clientIp(req)}`, 20, 3600_000);
    // 같은 수신처로는 시간당 5번까지 (원문 대신 해시를 키로)
    const target = String(body.email ?? body.phone ?? body.newEmail ?? s?.uid ?? "").trim().toLowerCase();
    await rateLimit(`code-to:${createHash("sha256").update(`${purpose}:${target}`).digest("hex").slice(0, 32)}`, 5, 3600_000);
    return json({ ok: true, ...(await sendCode({ ...body, purpose }, s?.uid ?? null)) });
  });
}
