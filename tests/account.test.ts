// 아이디 찾기(휴대폰 인증번호) + 닉네임·프로필 사진
// 비밀번호 재설정·이메일 변경은 Firebase Auth 기본 메일 링크라 서버 코드가 없다.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AUTH_CODES, maskEmail } from "@/lib/server/account";
import { setCodeSender, type CodeSender } from "@/lib/server/codeSender";
import { CONTACTS } from "@/lib/server/notify";
import { store } from "@/lib/server/store";
import { signup, updateProfile, NICKNAMES } from "@/lib/server/users";
import { validateAvatar, validateNickname } from "@/lib/profile";
import { POST as send } from "@/server/api/account/find-id/send/route";
import { POST as verify } from "@/server/api/account/find-id/verify/route";
import { fresh, req, testAuth } from "./helpers";

const sent: { channel: string; to: string; code: string }[] = [];
const spy: CodeSender = { ready: () => true, send: async (channel, to, code) => void sent.push({ channel, to, code }) };

const call = async (h: (r: Request) => Promise<Response>, json: unknown) => {
  const r = await h(req("/x", { method: "POST", json }));
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};

beforeEach(async () => {
  fresh();
  sent.length = 0;
  setCodeSender(spy);
  testAuth().addAccount("u1", "mom@example.com");
  await store().set(CONTACTS, "u1", { phone: "01012345678", verified_at: "2026-12-01" });
});
afterEach(() => setCodeSender(null));

describe("아이디 찾기 (인증된 휴대폰 번호)", () => {
  it("문자 인증 후 마스킹한 이메일만 보여 준다, 원문 코드는 저장 안 함, 한 번만 쓴다", async () => {
    const s = await call(send, { phone: "010-1234-5678" });
    expect(s.body.to).toBe("010-****-5678");
    expect(sent[0]).toMatchObject({ channel: "sms", to: "01012345678" });
    expect(JSON.stringify(await store().list(AUTH_CODES))).not.toContain(sent[0].code);
    const v = await call(verify, { phone: "01012345678", code: sent[0].code });
    expect(v.body.emails).toEqual(["m***@example.com"]);
    expect((await call(verify, { phone: "01012345678", code: sent[0].code })).status).toBe(400);
  });

  it("등록 안 된 번호도 같은 응답, 실제 발송 없음, 확인은 같은 문구로 실패", async () => {
    const s = await call(send, { phone: "01099998888" });
    expect(s).toEqual({ status: 200, body: { ok: true, to: "010-****-8888" } });
    expect(sent).toHaveLength(0);
    const v = await call(verify, { phone: "01099998888", code: "123456" });
    expect(v.status).toBe(400);
    expect(v.body.error).toMatch(/맞지 않거나 만료/);
  });

  it("5번 틀리면 맞는 번호도 거절", async () => {
    await call(send, { phone: "01012345678" });
    const good = sent[0].code;
    const bad = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await call(verify, { phone: "01012345678", code: bad })).status).toBe(400);
    expect((await call(verify, { phone: "01012345678", code: good })).status).toBe(400);
  });

  it("문자 통로가 없으면 조회 전에 503 (등록 여부와 무관)", async () => {
    setCodeSender({ ready: () => false, send: async () => {} });
    expect((await call(send, { phone: "01012345678" })).status).toBe(503);
    expect((await call(send, { phone: "01099998888" })).status).toBe(503);
  });

  it("같은 번호로 시간당 5번까지만 보낸다", async () => {
    for (let i = 0; i < 5; i++) expect((await call(send, { phone: "01012345678" })).status).toBe(200);
    expect((await call(send, { phone: "010-1234-5678" })).status).toBe(429);
  });

  it("이메일 마스킹", () => {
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
