// 아이디(이메일) 찾기: 알림용으로 인증해 둔 휴대폰 번호로 6자리 인증번호를 받아 확인한다.
// 비밀번호 재설정·로그인 이메일 변경은 Firebase Auth 기본 메일(noreply@<프로젝트>.firebaseapp.com)의
// 인증 링크로 처리하므로 여기서 다루지 않는다 (components/account/flows.tsx).
//
// 원칙
// - 인증번호는 원문을 저장하지 않는다: 솔트 + SHA-256 해시, 10분 유효, 5회 틀리면 무효.
// - 가입 여부를 드러내지 않는다: 발송 요청은 계정이 없어도 같은 응답, 확인 실패도 같은 문구.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { maskPhone, normalizePhone } from "@/lib/profile";
import { authBackend } from "./auth";
import { codeSender } from "./codeSender";
import { isLocal } from "./env";
import { HttpError } from "./http";
import { CONTACTS } from "./notify";
import { store } from "./store";

export const AUTH_CODES = "auth_codes";
const TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const BAD_CODE = "인증번호가 맞지 않거나 만료됐어요. 다시 받아 주세요";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** a***@example.com 처럼 앞 한 글자만 남긴다 */
export const maskEmail = (e: string) => e.replace(/^([^@])[^@]*(@.+)$/, "$1***$2");

interface CodeDoc {
  uids: string[];
  salt: string;
  code_hash: string;
  exp: number;
  attempts: number;
  /** Firestore TTL 정리용 */
  expires_at: Date;
  [k: string]: unknown;
}

const codeId = (phone: string) => sha(`find_id:${phone}`);

function phoneOf(raw: unknown): string {
  const p = normalizePhone(String(raw ?? ""));
  if (!p) throw new HttpError(400, "휴대폰 번호를 확인해 주세요");
  return p;
}

/** 인증번호 발송. 등록 안 된 번호도 같은 응답. 에뮬레이터·테스트에서만 devCode 를 돌려준다 */
export async function sendFindIdCode(rawPhone: unknown): Promise<{ to: string; devCode?: string }> {
  // 발송 통로가 없으면 조회 전에 막는다 (응답 차이로 가입 여부가 드러나지 않게)
  if (!codeSender().ready("sms")) throw new HttpError(503, "문자 인증이 아직 준비되지 않았어요");
  const phone = phoneOf(rawPhone);
  const shown = maskPhone(phone);
  const rows = await store().list<{ phone: string }>(CONTACTS, [["phone", "==", phone]]);
  if (rows.length === 0) return { to: shown };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  const exp = Date.now() + TTL_MS;
  await store().set<CodeDoc>(AUTH_CODES, codeId(phone), {
    uids: rows.map((r) => r.id).slice(0, 5),
    salt,
    code_hash: sha(`${salt}:${code}`),
    exp,
    attempts: 0,
    expires_at: new Date(exp),
  });
  await codeSender().send("sms", phone, code);
  return isLocal() ? { to: shown, devCode: code } : { to: shown };
}

/** 확인되면 그 번호로 가입한 계정의 이메일을 마스킹해서 돌려준다 */
export async function verifyFindIdCode(rawPhone: unknown, rawCode: unknown): Promise<{ emails: string[] }> {
  const phone = phoneOf(rawPhone);
  const id = codeId(phone);
  const doc = await store().get<CodeDoc>(AUTH_CODES, id);
  const c = String(rawCode ?? "");
  if (!doc || doc.exp < Date.now() || doc.attempts >= MAX_ATTEMPTS) throw new HttpError(400, BAD_CODE);
  const ok = /^\d{6}$/.test(c) && timingSafeEqual(Buffer.from(sha(`${doc.salt}:${c}`)), Buffer.from(doc.code_hash));
  if (!ok) {
    await store().set(AUTH_CODES, id, { ...doc, attempts: doc.attempts + 1 });
    throw new HttpError(400, doc.attempts + 1 >= MAX_ATTEMPTS ? "시도 횟수를 넘었어요. 인증번호를 다시 받아 주세요" : BAD_CODE);
  }
  await store().delete(AUTH_CODES, id);
  const emails = (await Promise.all(doc.uids.map((u) => authBackend().getEmail(u)))).filter((e): e is string => Boolean(e));
  return { emails: emails.map(maskEmail) };
}
