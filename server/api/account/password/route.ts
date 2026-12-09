// 인증번호 확인 뒤 받은 일회용 티켓으로 새 비밀번호 설정. 성공하면 모든 기기에서 로그아웃된다.
import { resetPassword } from "@/lib/server/account";
import { clientIp, handle, json, rateLimit, readJson } from "@/lib/server/http";

export function POST(req: Request) {
  return handle(async () => {
    await rateLimit(`pw-reset-ip:${clientIp(req)}`, 20, 3600_000);
    const { ticket, password } = await readJson<{ ticket?: string; password?: string }>(req);
    await resetPassword(ticket, password);
    return json({ ok: true });
  });
}
