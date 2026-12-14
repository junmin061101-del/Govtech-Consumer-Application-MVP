// 앱 푸시 (기기 쪽) — 알림 권한 요청, 이 기기 토큰을 서버(/api/me/push)에 등록·해제, 알림을 누르면 그 화면으로.
// 토큰은 알림을 보내는 데만 쓴다. 로그아웃하면 서버에서 이 기기 토큰을 지운다 (탈퇴는 서버가 모두 지움).
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { Platform } from "react-native";
import { api } from "./api";

const TOKEN_KEY = "careos:pushToken";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

/** 권한을 받고 이 기기 토큰을 등록한다. 실패하면 이유를 돌려준다 */
export async function enablePushOnDevice(): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "CareOS 알림", importance: Notifications.AndroidImportance.DEFAULT });
  }
  const cur = await Notifications.getPermissionsAsync();
  const perm = cur.granted ? cur : await Notifications.requestPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: "알림 권한이 꺼져 있어요. 휴대폰 설정에서 CareOS 알림을 허용해 주세요" };
  let token: string;
  try {
    token = String((await Notifications.getDevicePushTokenAsync()).data);
  } catch {
    // Android 는 Firebase 앱 등록(google-services.json), iOS 는 Apple 푸시 인증서가 있어야 토큰이 나온다
    return { ok: false, reason: "이 앱 빌드에서는 아직 푸시를 받을 수 없어요 (앱 알림함은 그대로 쓸 수 있어요)" };
  }
  await api("/api/me/push", { method: "POST", json: { token, platform: Platform.OS === "ios" ? "ios" : "android" } });
  await AsyncStorage.setItem(TOKEN_KEY, token);
  return { ok: true };
}

/** 로그아웃·푸시 끄기: 서버에서 이 기기 토큰을 지운다 (로그인 토큰이 살아 있을 때 불러야 한다) */
export async function disablePushOnDevice() {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (!token) return;
  await api("/api/me/push", { method: "DELETE", json: { token } }).catch(() => {});
  await AsyncStorage.removeItem(TOKEN_KEY);
}

/** 알림을 누르면 알림에 담긴 화면으로 (앱 안 경로만) */
export function listenPushTaps() {
  const go = (r: Notifications.NotificationResponse | null) => {
    const link = r?.notification.request.content.data?.link;
    if (typeof link === "string" && /^\/[\w/-]*$/.test(link)) router.push(link as never);
  };
  void Notifications.getLastNotificationResponseAsync().then(go);
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}
