// 앱 푸시 (FCM). 기기 토큰·사용자별 수신 설정을 관리하고 notify() 의 'push' 채널로 보낸다.
// - 토큰 문서 ID = 토큰 해시 → 같은 기기는 하나만 (다른 계정으로 로그인하면 그 계정으로 옮겨진다 = 중복·오발송 방지)
// - 로그아웃 때 앱이 토큰을 지우고, 탈퇴 때 서버가 그 계정의 토큰·설정을 모두 지운다
// - 운영 발송은 PUSH_SEND=on 일 때만 (기본 꺼짐: 켜기는 별도 승인 + 개인정보 처리방침 반영 후). 꺼져 있으면 토큰도 받지 않는다
import { createHash } from "node:crypto";
import { DEFAULT_PUSH_PREFS, pushKindOf, validatePushPrefs, type PushPlatform, type PushPrefs } from "@/lib/pushKinds";
import { store } from "./store";

export const PUSH_TOKENS = "push_tokens";
export const PUSH_PREFS = "push_prefs";
const tokenId = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 40);

export interface PushTokenDoc {
  uid: string;
  token: string;
  platform: PushPlatform;
  updated_at: string;
  [k: string]: unknown;
}

export async function registerToken(uid: string, token: string, platform: PushPlatform, now = new Date()) {
  await store().set(PUSH_TOKENS, tokenId(token), { uid, token, platform, updated_at: now.toISOString() } satisfies PushTokenDoc);
}

/** 내 토큰만 지운다 (다른 계정으로 옮겨진 토큰은 건드리지 않는다) */
export async function removeToken(uid: string, token: string) {
  const id = tokenId(token);
  const doc = await store().get<PushTokenDoc>(PUSH_TOKENS, id);
  if (doc?.uid === uid) await store().delete(PUSH_TOKENS, id);
}

export async function tokensOf(uid: string) {
  return store().list<PushTokenDoc>(PUSH_TOKENS, [["uid", "==", uid]]);
}

export async function getPushPrefs(uid: string): Promise<PushPrefs> {
  const d = await store().get<PushPrefs & Record<string, unknown>>(PUSH_PREFS, uid);
  return d ? validatePushPrefs(d) : DEFAULT_PUSH_PREFS;
}
export async function setPushPrefs(uid: string, input: unknown): Promise<PushPrefs> {
  const p = validatePushPrefs(input);
  await store().set(PUSH_PREFS, uid, { ...p, updated_at: new Date().toISOString() });
  return p;
}

/** 탈퇴: 그 계정의 토큰·설정 모두 삭제 */
export async function forgetPush(uid: string) {
  for (const d of await tokensOf(uid)) await store().delete(PUSH_TOKENS, d.id);
  await store().delete(PUSH_PREFS, uid);
}

export const pushSendEnabled = () => process.env.PUSH_SEND === "on";

/** 이 사람에게 이 종류의 푸시를 보낼지 + 보낼 토큰 */
export async function pushTargets(uid: string, kind: string): Promise<string[]> {
  const k = pushKindOf(kind);
  if (!k) return [];
  const prefs = await getPushPrefs(uid);
  if (!prefs.enabled || !prefs.kinds[k]) return [];
  return (await tokensOf(uid)).map((d) => d.token);
}

type Sender = (tokens: string[], msg: { title: string; body: string; link?: string; tag?: string }) => Promise<{ invalid: string[] }>;

/** firebase-admin messaging 으로 보낸다. 더는 유효하지 않은 토큰은 돌려줘서 지운다 */
const fcmSender: Sender = async (tokens, msg) => {
  const { getMessaging } = await import("firebase-admin/messaging");
  const { adminApp } = await import("@/lib/firebaseAdmin");
  const r = await getMessaging(adminApp()).sendEachForMulticast({
    tokens,
    notification: { title: msg.title, body: msg.body },
    data: msg.link ? { link: msg.link } : {},
    // 같은 알림이 여러 번 오면 기기에서 하나로 합친다
    android: { collapseKey: msg.tag, notification: { tag: msg.tag, channelId: "default" } },
    apns: { headers: msg.tag ? { "apns-collapse-id": msg.tag.slice(0, 64) } : {} },
  });
  const invalid = r.responses.flatMap((x, i) =>
    !x.success && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(x.error?.code ?? "") ? [tokens[i]] : [],
  );
  return { invalid };
};
let sender: Sender = fcmSender;
export function setPushSenderForTests(s: Sender | null) {
  sender = s ?? fcmSender;
}

/** notify() 의 push 채널에서 부른다. 보낼 곳이 없으면 오류 → 다음 채널(알림함만) */
export async function sendPush(uid: string, kind: string, msg: { title: string; body: string; link?: string; tag?: string }) {
  const tokens = await pushTargets(uid, kind);
  if (!tokens.length) throw new Error("푸시를 받을 기기가 없거나 꺼져 있어요");
  const { invalid } = await sender(tokens, msg);
  for (const t of invalid) await store().delete(PUSH_TOKENS, tokenId(t));
  if (invalid.length === tokens.length) throw new Error("유효한 기기 토큰이 없어요");
}
