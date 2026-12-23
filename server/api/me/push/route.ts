import { handle, json, rateLimit, readJson, requireMember, HttpError } from "@/lib/server/http";
import { getPushPrefs, pushSendEnabled, registerToken, removeToken, setPushPrefs, tokensOf } from "@/lib/server/push";
import { isPushToken, type PushPlatform } from "@/lib/pushKinds";

// 앱 푸시: 사용자별 수신 설정 + 이 기기 토큰 등록·해제. 토큰은 알림을 보내는 데만 쓰고 다른 곳에 쓰지 않는다.
export function GET(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    // available: 발송을 켜기 전(PUSH_SEND)이면 앱은 '준비 중'으로 보이고 권한·토큰을 받지 않는다
    return json({ prefs: await getPushPrefs(uid), devices: (await tokensOf(uid)).length, available: pushSendEnabled() });
  });
}

/** 수신 설정 (켜기·종류별) */
export function PUT(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`push-prefs:${uid}`, 30, 60_000);
    return json({ prefs: await setPushPrefs(uid, await readJson(req)) });
  });
}

/** 이 기기 토큰 등록 (같은 토큰은 한 번만, 다른 계정이 쓰던 토큰이면 이 계정으로 옮긴다) */
export function POST(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    // 보내지도 않을 토큰을 모아 두지 않는다 (개인정보 최소 수집)
    if (!pushSendEnabled()) throw new HttpError(503, "앱 푸시는 아직 준비 중이에요. 알림은 앱 알림함에서 볼 수 있어요");
    await rateLimit(`push-token:${uid}`, 20, 60_000);
    const { token, platform } = await readJson<{ token?: unknown; platform?: unknown }>(req);
    if (!isPushToken(token) || (platform !== "android" && platform !== "ios")) throw new HttpError(400, "기기 알림 정보가 올바르지 않아요");
    await registerToken(uid, token, platform as PushPlatform);
    return json({ ok: true });
  });
}

/** 이 기기 토큰 해제 (로그아웃·알림 끄기) */
export function DELETE(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    const { token } = await readJson<{ token?: unknown }>(req);
    if (isPushToken(token)) await removeToken(uid, token);
    return json({ ok: true });
  });
}
