// 아이디(이메일) 찾기·비밀번호 재설정·이메일 변경. 모두 인증번호(6자리)로 본인을 확인한 뒤에만 바꾼다.
//
// 원칙
// - 인증번호는 원문을 저장하지 않는다: 솔트 + SHA-256 해시, 10분 유효, 5회 틀리면 무효.
// - 가입 여부를 드러내지 않는다: 발송 요청은 계정이 없어도 같은 응답, 확인 실패도 같은 문구.
// - 비밀번호는 서버를 거쳐 Firebase Auth 로만 넘기고 어디에도 저장·기록하지 않는다. 바꾼 뒤 모든 기기 로그인을 끊는다.
// - 재설정은 '확인 → 일회용 티켓 → 새 비밀번호' 두 단계. 티켓도 해시로만 저장, 10분, 한 번만 쓴다.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { maskPhone, normalizePhone } from "@/lib/profile";
import { authBackend } from "./auth";
import { codeSender, type Channel } from "./codeSender";
import { isLocal } from "./env";
import { HttpError } from "./http";
import { CONTACTS } from "./notify";
import { store } from "./store";

export const AUTH_CODES = "auth_codes";
export const AUTH_TICKETS = "auth_tickets";
const TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

export type Purpose = "reset" | "find_id" | "change_email";

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const BAD_CODE = "인증번호가 맞지 않거나 만료됐어요. 다시 받아 주세요";

export function normalizeEmail(raw: unknown): string | null {
  const e = String(raw ?? "").trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

export function validatePassword(pw: unknown): string {
  const p = String(pw ?? "");
  if (p.length < MIN_PASSWORD) throw new HttpError(400, `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요`);
  if (p.length > MAX_PASSWORD) throw new HttpError(400, "비밀번호가 너무 길어요");
  return p;
}

/** a***@example.com 처럼 앞 한 글자만 남긴다 */
export const maskEmail = (e: string) => e.replace(/^([^@])[^@]*(@.+)$/, "$1***$2");

interface CodeDoc {
  purpose: Purpose;
  /** 대상 계정. 계정이 없으면 문서 자체를 만들지 않는다 */
  uids: string[];
  /** change_email 일 때 바꿀 새 이메일 */
  target: string;
  salt: string;
  code_hash: string;
  exp: number;
  attempts: number;
  /** Firestore TTL 정리용 */
  expires_at: Date;
  [k: string]: unknown;
}

const codeId = (purpose: Purpose, key: string) => sha(`${purpose}:${key}`);

interface SendInput {
  purpose: Purpose;
  email?: unknown;
  phone?: unknown;
  newEmail?: unknown;
}

/** 대상(키)·채널·수신처·계정을 정한다. 입력이 잘못되면 400, 계정이 없으면 uids 가 빈 배열 */
async function resolve(input: SendInput, uid: string | null): Promise<{ key: string; channel: Channel; to: string; uids: string[] }> {
  if (input.purpose === "reset") {
    // 로그인한 상태면 자기 계정 이메일로 보낸다 (입력값 무시)
    const email = uid ? await authBackend().getEmail(uid) : normalizeEmail(input.email);
    if (!email) throw new HttpError(400, "이메일 주소를 확인해 주세요");
    const owner = uid ?? (await authBackend().findByEmail(email));
    return { key: email, channel: "email", to: email, uids: owner ? [owner] : [] };
  }
  if (input.purpose === "find_id") {
    const phone = normalizePhone(String(input.phone ?? ""));
    if (!phone) throw new HttpError(400, "휴대폰 번호를 확인해 주세요");
    // 알림 수신용으로 인증을 마친 번호만 user_contacts 에 있다
    const rows = await store().list<{ phone: string }>(CONTACTS, [["phone", "==", phone]]);
    return { key: phone, channel: "sms", to: phone, uids: rows.map((r) => r.id).slice(0, 5) };
  }
  if (input.purpose === "change_email") {
    if (!uid) throw new HttpError(401, "로그인이 필요해요");
    const email = normalizeEmail(input.newEmail);
    if (!email) throw new HttpError(400, "새 이메일 주소를 확인해 주세요");
    if ((await authBackend().getEmail(uid)) === email) throw new HttpError(400, "지금 쓰는 이메일과 같아요");
    if (await authBackend().findByEmail(email)) throw new HttpError(409, "이미 가입한 이메일이에요");
    return { key: `${uid}:${email}`, channel: "email", to: email, uids: [uid] };
  }
  throw new HttpError(400, "잘못된 요청이에요");
}

/**
 * 인증번호 발송. 계정이 없어도 같은 응답({ok, to})을 준다.
 * 에뮬레이터·테스트에서만 devCode 를 돌려준다.
 */
export async function sendCode(input: SendInput, uid: string | null = null): Promise<{ to: string; devCode?: string }> {
  const channel: Channel = input.purpose === "find_id" ? "sms" : "email";
  // 발송 통로가 없으면 계정 조회 전에 막는다 (응답 차이로 가입 여부가 드러나지 않게)
  if (!codeSender().ready(channel)) {
    throw new HttpError(503, channel === "sms" ? "문자 인증이 아직 준비되지 않았어요" : "이메일 인증번호 발송이 아직 준비되지 않았어요");
  }
  const r = await resolve(input, uid);
  const shown = r.channel === "email" ? maskEmail(r.to) : maskPhone(r.to);
  if (r.uids.length === 0) return { to: shown };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  const exp = Date.now() + TTL_MS;
  await store().set<CodeDoc>(AUTH_CODES, codeId(input.purpose, r.key), {
    purpose: input.purpose,
    uids: r.uids,
    target: input.purpose === "change_email" ? r.to : "",
    salt,
    code_hash: sha(`${salt}:${code}`),
    exp,
    attempts: 0,
    expires_at: new Date(exp),
  });
  await codeSender().send(r.channel, r.to, code);
  return isLocal() ? { to: shown, devCode: code } : { to: shown };
}

/** 인증번호 확인. 맞으면 문서를 지우고 대상 계정을 돌려준다. 실패 사유는 하나의 문구로 묶는다 */
async function consumeCode(purpose: Purpose, key: string, code: unknown): Promise<CodeDoc> {
  const id = codeId(purpose, key);
  const doc = await store().get<CodeDoc>(AUTH_CODES, id);
  const c = String(code ?? "");
  if (!doc || doc.exp < Date.now() || doc.attempts >= MAX_ATTEMPTS) throw new HttpError(400, BAD_CODE);
  const ok = /^\d{6}$/.test(c) && timingSafeEqual(Buffer.from(sha(`${doc.salt}:${c}`)), Buffer.from(doc.code_hash));
  if (!ok) {
    await store().set(AUTH_CODES, id, { ...doc, attempts: doc.attempts + 1 });
    throw new HttpError(400, doc.attempts + 1 >= MAX_ATTEMPTS ? "시도 횟수를 넘었어요. 인증번호를 다시 받아 주세요" : BAD_CODE);
  }
  await store().delete(AUTH_CODES, id);
  return doc;
}

interface TicketDoc {
  uid: string;
  exp: number;
  expires_at: Date;
  [k: string]: unknown;
}

export type VerifyResult =
  | { purpose: "reset"; ticket: string }
  | { purpose: "find_id"; emails: string[] }
  | { purpose: "change_email"; email: string };

export async function verifyCode(input: SendInput & { code?: unknown }, uid: string | null = null): Promise<VerifyResult> {
  if (input.purpose === "reset") {
    const email = uid ? await authBackend().getEmail(uid) : normalizeEmail(input.email);
    if (!email) throw new HttpError(400, BAD_CODE);
    const doc = await consumeCode("reset", email, input.code);
    if (uid && doc.uids[0] !== uid) throw new HttpError(400, BAD_CODE);
    const ticket = randomBytes(32).toString("base64url");
    const exp = Date.now() + TTL_MS;
    await store().set<TicketDoc>(AUTH_TICKETS, sha(ticket), { uid: doc.uids[0], exp, expires_at: new Date(exp) });
    return { purpose: "reset", ticket };
  }
  if (input.purpose === "find_id") {
    const phone = normalizePhone(String(input.phone ?? ""));
    if (!phone) throw new HttpError(400, BAD_CODE);
    const doc = await consumeCode("find_id", phone, input.code);
    const emails = (await Promise.all(doc.uids.map((u) => authBackend().getEmail(u)))).filter((e): e is string => Boolean(e));
    return { purpose: "find_id", emails: emails.map(maskEmail) };
  }
  if (input.purpose === "change_email") {
    if (!uid) throw new HttpError(401, "로그인이 필요해요");
    const email = normalizeEmail(input.newEmail);
    if (!email) throw new HttpError(400, BAD_CODE);
    const doc = await consumeCode("change_email", `${uid}:${email}`, input.code);
    if (doc.uids[0] !== uid || doc.target !== email) throw new HttpError(400, BAD_CODE);
    await authBackend().updateAccount(uid, { email });
    return { purpose: "change_email", email };
  }
  throw new HttpError(400, "잘못된 요청이에요");
}

/** 티켓으로 새 비밀번호 설정 → 모든 기기 로그아웃 */
export async function resetPassword(ticket: unknown, password: unknown): Promise<void> {
  const pw = validatePassword(password);
  const t = String(ticket ?? "");
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(t)) throw new HttpError(400, "인증이 만료됐어요. 처음부터 다시 해 주세요");
  const id = sha(t);
  const doc = await store().get<TicketDoc>(AUTH_TICKETS, id);
  await store().delete(AUTH_TICKETS, id);
  if (!doc || doc.exp < Date.now()) throw new HttpError(400, "인증이 만료됐어요. 처음부터 다시 해 주세요");
  await authBackend().updateAccount(doc.uid, { password: pw });
  await authBackend().revokeSessions(doc.uid);
}
