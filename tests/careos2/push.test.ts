// 앱 푸시: 기기 토큰 등록·해제·중복 방지, 사용자별 설정, 발송 스위치, 탈퇴 삭제, 커뮤니티 댓글 알림 (가상 회원·가짜 발송기)
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createComment, createPost } from "@/lib/server/community";
import { NOTIFICATIONS, notify } from "@/lib/server/notify";
import { PUSH_PREFS, PUSH_TOKENS, getPushPrefs, setPushSenderForTests } from "@/lib/server/push";
import { store } from "@/lib/server/store";
import { signup, withdraw } from "@/lib/server/users";
import * as pushRoute from "@/server/api/me/push/route";
import { fresh, req } from "../helpers";

const DONG = "1159051000";
const join = (uid: string) => signup(uid, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 30 }], interestDongs: [DONG] });
const TOKEN_A = "fcm-token-aaaaaaaaaaaaaaaaaaaaaaaa";
const sent: { tokens: string[]; title: string; tag?: string }[] = [];

describe("앱 푸시", () => {
  beforeEach(async () => {
    fresh();
    sent.length = 0;
    setPushSenderForTests(async (tokens, msg) => {
      sent.push({ tokens, title: msg.title, tag: msg.tag });
      return { invalid: tokens.filter((t) => t.includes("dead")) };
    });
    process.env.PUSH_SEND = "on";
    await join("dev:a");
    await join("dev:b");
  });
  afterEach(() => {
    delete process.env.PUSH_SEND;
    setPushSenderForTests(null);
  });

  const register = (uid: string, token = TOKEN_A) => pushRoute.POST(req("/api/me/push", { uid, json: { token, platform: "android" } }));
  const enable = (uid: string, kinds = {}) => pushRoute.PUT(req("/api/me/push", { uid, method: "PUT", json: { enabled: true, kinds } }));

  it("기본은 꺼짐, 켜고 토큰을 등록하면 그 기기로 보낸다", async () => {
    expect((await getPushPrefs("dev:a")).enabled).toBe(false);
    expect((await register("dev:a")).status).toBe(200);
    await notify("dev:a", "vacancy", { title: "빈자리", body: "가상" });
    expect(sent).toHaveLength(0); // 꺼져 있으면 알림함에만
    await enable("dev:a");
    const r = await notify("dev:a", "vacancy", { title: "빈자리", body: "가상" });
    expect(r.channel).toBe("push");
    expect(sent[0].tokens).toEqual([TOKEN_A]);
  });

  it("발송 스위치(PUSH_SEND)가 꺼져 있으면 보내지 않고 알림함에만 남긴다", async () => {
    await register("dev:a");
    await enable("dev:a");
    delete process.env.PUSH_SEND;
    const r = await notify("dev:a", "vacancy", { title: "빈자리", body: "가상" });
    expect(r.channel).toBe("inapp");
    expect(sent).toHaveLength(0);
  });

  it("발송을 켜기 전에는 기기 토큰을 받지 않고, 앱에 준비 중이라고 알린다", async () => {
    const available = async () => (await (await pushRoute.GET(req("/api/me/push", { uid: "dev:a" }))).json()).available;
    expect(await available()).toBe(true);
    delete process.env.PUSH_SEND;
    expect(await available()).toBe(false);
    expect((await register("dev:a")).status).toBe(503);
    expect(await store().list(PUSH_TOKENS)).toHaveLength(0);
  });

  it("종류별로 끌 수 있다", async () => {
    await register("dev:a");
    await enable("dev:a", { community_reply: false });
    expect((await notify("dev:a", "community_reply", { title: "댓글", body: "가상" })).channel).toBe("inapp");
    expect((await notify("dev:a", "vacancy_followup", { title: "후속", body: "가상" })).channel).toBe("push");
  });

  it("같은 기기 토큰은 하나만, 다른 계정으로 로그인하면 그 계정으로 옮긴다", async () => {
    await register("dev:a");
    await register("dev:a");
    expect(await store().list(PUSH_TOKENS)).toHaveLength(1);
    await register("dev:b");
    const docs = await store().list<{ uid: string }>(PUSH_TOKENS);
    expect(docs).toHaveLength(1);
    expect(docs[0].uid).toBe("dev:b");
    // a 가 로그아웃하며 지워도 b 의 토큰은 남는다
    await pushRoute.DELETE(req("/api/me/push", { uid: "dev:a", method: "DELETE", json: { token: TOKEN_A } }));
    expect(await store().list(PUSH_TOKENS)).toHaveLength(1);
    await pushRoute.DELETE(req("/api/me/push", { uid: "dev:b", method: "DELETE", json: { token: TOKEN_A } }));
    expect(await store().list(PUSH_TOKENS)).toHaveLength(0);
  });

  it("더는 유효하지 않은 토큰은 지운다", async () => {
    await register("dev:a", "fcm-dead-token-aaaaaaaaaaaaaaaaaaaa");
    await enable("dev:a");
    expect((await notify("dev:a", "vacancy", { title: "빈자리", body: "가상" })).channel).toBe("inapp");
    expect(await store().list(PUSH_TOKENS)).toHaveLength(0);
  });

  it("형식이 이상한 토큰은 받지 않는다", async () => {
    expect((await pushRoute.POST(req("/api/me/push", { uid: "dev:a", json: { token: "x", platform: "android" } }))).status).toBe(400);
    expect((await pushRoute.POST(req("/api/me/push", { uid: "dev:a", json: { token: TOKEN_A, platform: "web" } }))).status).toBe(400);
  });

  it("탈퇴하면 토큰·설정이 모두 지워진다", async () => {
    await register("dev:a");
    await enable("dev:a");
    await withdraw("dev:a");
    expect(await store().list(PUSH_TOKENS)).toHaveLength(0);
    expect(await store().get(PUSH_PREFS, "dev:a")).toBeNull();
  });

  it("내 글에 댓글이 달리면 알림, 6시간 안 같은 글은 한 번만, 본인 댓글은 알리지 않는다", async () => {
    await register("dev:a");
    await enable("dev:a");
    const post = await createPost("dev:a", { emd_code: DONG, category: "question", title: "연장보육 질문", body: "있나요?" });
    await createComment("dev:a", post.id, { body: "제가 단 댓글" });
    await createComment("dev:b", post.id, { body: "있어요" });
    await createComment("dev:b", post.id, { body: "하나 더" });
    const list = await store().list<{ uid: string; kind: string; body: string }>(NOTIFICATIONS, [["uid", "==", "dev:a"]]);
    expect(list.filter((n) => n.kind === "community_reply")).toHaveLength(1);
    expect(list[0].body).not.toContain("있어요"); // 댓글 내용은 알림에 넣지 않는다
    expect(sent).toHaveLength(1);
    expect(sent[0].tag).toBe(`post:${post.id}`);
  });
});
