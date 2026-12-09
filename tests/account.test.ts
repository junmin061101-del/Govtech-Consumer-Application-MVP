// 아이디 찾기·비밀번호 재설정·이메일 변경 (인증번호) + 닉네임·프로필 사진
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AUTH_CODES, maskEmail, normalizeEmail } from "@/lib/server/account";
import { setCodeSender, type CodeSender } from "@/lib/server/codeSender";
import { CONTACTS } from "@/lib/server/notify";
import { store } from "@/lib/server/store";
import { signup, updateProfile, NICKNAMES } from "@/lib/server/users";
import { validateAvatar, validateNickname } from "@/lib/profile";
import { POST as send } from "@/server/api/account/code/send/route";
import { POST as verify } from "@/server/api/account/code/verify/route";
import { POST as setPassword } from "@/server/api/account/password/route";
import { fresh, req, testAuth } from "./helpers";

const sent: { channel: string; to: string; code: string }[] = [];
const spy: CodeSender = { ready: () => true, send: async (channel, to, code) => void sent.push({ channel, to, code }) };

const call = async (h: (r: Request) => Promise<Response>, json: unknown, uid?: string) => {
  const r = await h(req("/x", { method: "POST", json, uid }));
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

beforeEach(() => {
  fresh();
  sent.length = 0;
  setCodeSender(spy);
  testAuth().addAccount("u1", "mom@example.com");
});
afterEach(() => setCodeSender(null));

describe("비밀번호 재설정 (로그인 없이)", () => {
  it("코드 받기 → 확인 → 티켓으로 새 비밀번호 → 모든 기기 로그아웃", async () => {
    const s = await call(send, { purpose: "reset", email: " Mom@Example.com " });
    expect(s.status).toBe(200);
    expect(s.body.to).toBe("m***@example.com");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: "email", to: "mom@example.com" });
    // 원문 코드는 저장하지 않는다
    const docs = await store().list<Record<string, unknown>>(AUTH_CODES);
    expect(JSON.stringify(docs)).not.toContain(sent[0].code);

    const v = await call(verify, { purpose: "reset", email: "mom@example.com", code: sent[0].code });
    expect(v.status).toBe(200);
    expect(typeof v.body.ticket).toBe("string");
    // 코드는 한 번만
    expect((await call(verify, { purpose: "reset", email: "mom@example.com", code: sent[0].code })).status).toBe(400);

    expect((await call(setPassword, { ticket: v.body.ticket, password: "short" })).status).toBe(400);
    expect((await call(setPassword, { ticket: v.body.ticket, password: "new-password-1" })).status).toBe(200);
    expect(testAuth().account("u1")).toMatchObject({ password: "new-password-1" });
    expect(testAuth().account("u1")!.revokedAt).toBeGreaterThan(0);
    // 티켓도 한 번만
    expect((await call(setPassword, { ticket: v.body.ticket, password: "another-pass" })).status).toBe(400);
  });

  it("없는 계정도 같은 응답 (가입 여부 노출 안 함), 실제 발송은 없다", async () => {
    const s = await call(send, { purpose: "reset", email: "nobody@example.com" });
    expect(s).toEqual({ status: 200, body: { ok: true, to: "n***@example.com" } });
    expect(sent).toHaveLength(0);
    const v = await call(verify, { purpose: "reset", email: "nobody@example.com", code: "123456" });
    expect(v.status).toBe(400);
    expect(v.body.error).toMatch(/맞지 않거나 만료/);
  });

  it("5번 틀리면 맞는 번호도 거절", async () => {
    await call(send, { purpose: "reset", email: "mom@example.com" });
    const good = sent[0].code;
    const bad = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await call(verify, { purpose: "reset", email: "mom@example.com", code: bad })).status).toBe(400);
    expect((await call(verify, { purpose: "reset", email: "mom@example.com", code: good })).status).toBe(400);
  });

  it("발송 통로가 없으면 계정 조회 전에 503 (있든 없든 같다)", async () => {
    setCodeSender({ ready: () => false, send: async () => {} });
    expect((await call(send, { purpose: "reset", email: "mom@example.com" })).status).toBe(503);
    expect((await call(send, { purpose: "reset", email: "nobody@example.com" })).status).toBe(503);
  });

  it("로그인 상태에선 입력 이메일 대신 자기 계정으로 보낸다", async () => {
    testAuth().addAccount("u2", "other@example.com");
    await call(send, { purpose: "reset", email: "other@example.com" }, "u1");
    expect(sent[0].to).toBe("mom@example.com");
    const v = await call(verify, { purpose: "reset", code: sent[0].code }, "u1");
    expect(v.status).toBe(200);
  });

  it("같은 수신처로 시간당 5번까지만 보낸다", async () => {
    for (let i = 0; i < 5; i++) expect((await call(send, { purpose: "reset", email: "mom@example.com" })).status).toBe(200);
    expect((await call(send, { purpose: "reset", email: "mom@example.com" })).status).toBe(429);
  });
});

describe("아이디 찾기 (인증된 휴대폰 번호)", () => {
  it("문자 인증 후 마스킹한 이메일만 보여 준다", async () => {
    await store().set(CONTACTS, "u1", { phone: "01012345678", verified_at: "2026-12-01" });
    const s = await call(send, { purpose: "find_id", phone: "010-1234-5678" });
    expect(s.body.to).toBe("010-****-5678");
    expect(sent[0]).toMatchObject({ channel: "sms", to: "01012345678" });
    const v = await call(verify, { purpose: "find_id", phone: "01012345678", code: sent[0].code });
    expect(v.body.emails).toEqual(["m***@example.com"]);
  });
  it("등록 안 된 번호는 발송 없이 같은 응답", async () => {
    const s = await call(send, { purpose: "find_id", phone: "01099998888" });
    expect(s.status).toBe(200);
    expect(sent).toHaveLength(0);
  });
});

describe("로그인 이메일 변경", () => {
  it("로그인 필요, 새 이메일로 받은 코드로만 바뀐다", async () => {
    expect((await call(send, { purpose: "change_email", newEmail: "new@example.com" })).status).toBe(401);
    await call(send, { purpose: "change_email", newEmail: "new@example.com" }, "u1");
    expect(sent[0].to).toBe("new@example.com");
    // 다른 사람은 그 코드로 못 바꾼다
    testAuth().addAccount("u3", "x@example.com");
    expect((await call(verify, { purpose: "change_email", newEmail: "new@example.com", code: sent[0].code }, "u3")).status).toBe(400);
    const v = await call(verify, { purpose: "change_email", newEmail: "new@example.com", code: sent[0].code }, "u1");
    expect(v.body.email).toBe("new@example.com");
    expect(testAuth().account("u1")!.email).toBe("new@example.com");
  });
  it("이미 쓰는 이메일은 409", async () => {
    testAuth().addAccount("u2", "taken@example.com");
    expect((await call(send, { purpose: "change_email", newEmail: "taken@example.com" }, "u1")).status).toBe(409);
  });
});

describe("입력 정리", () => {
  it("이메일 정규화·마스킹", () => {
    expect(normalizeEmail(" A@B.co ")).toBe("a@b.co");
    expect(normalizeEmail("nope")).toBeNull();
    expect(maskEmail("abc@d.com")).toBe("a***@d.com");
  });
});

const DONG = "1159051000";
const consents = { terms: true, privacy: true, age14: true, notify: false };

describe("닉네임·프로필 사진", () => {
  it("닉네임 형식·금칙어", () => {
    expect(validateNickname("우리집 첫째맘").ok).toBe(true);
    expect(validateNickname("a").ok).toBe(false);
    expect(validateNickname("관리자").ok).toBe(false);
    expect(validateNickname("01012345").ok).toBe(false);
    expect(validateNickname("<script>").ok).toBe(false);
  });
  it("닉네임은 중복 불가, 바꾸면 옛 이름은 풀린다", async () => {
    await signup("a", { consents, children: [{ months: 20 }], interestDongs: [DONG] });
    await signup("b", { consents, children: [{ months: 20 }], interestDongs: [DONG] });
    await updateProfile("a", { nickname: "햇살맘" });
    await expect(updateProfile("b", { nickname: "햇살 맘" })).rejects.toMatchObject({ status: 409 });
    await updateProfile("a", { nickname: "달빛맘" });
    expect(await store().get(NICKNAMES, "햇살맘")).toBeNull();
    await updateProfile("b", { nickname: "햇살맘" });
  });
  it("프로필 사진은 jpeg/webp data URL, 40KB 이하만", () => {
    expect(validateAvatar(null).ok).toBe(true);
    expect(validateAvatar("data:image/jpeg;base64,AAAA").ok).toBe(true);
    expect(validateAvatar("data:image/svg+xml;base64,AAAA").ok).toBe(false);
    expect(validateAvatar(`data:image/jpeg;base64,${"A".repeat(60_000)}`).ok).toBe(false);
    expect(validateAvatar("https://evil.example/x.png").ok).toBe(false);
  });
});
