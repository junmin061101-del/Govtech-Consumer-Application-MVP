// 공식 사이트가 부른 바깥 앱(PASS·카카오·토스 인증, 인증서, 전화 등)을 연다.
// RN 의 Linking 은 intent:// 를 해석하지 못한다 → 앱 주소(scheme://…)로 바꿔 열고, 앱이 없으면
// 사이트가 준 대체 페이지(신청 화면 안에서 연다) → 스토어 순서로 이어 간다 (spike/externalScheme 의 해석을 쓴다).
import { Alert, Linking } from "react-native";
import { classifyNavigation } from "../spike/externalScheme";

export async function openExternalApp(url: string, openInPage: (url: string) => void) {
  const nav = classifyNavigation(url);
  if (nav.kind !== "external") return;
  for (const u of [nav.url, ...nav.fallbacks]) {
    if (/^https:/i.test(u)) return openInPage(u);
    if (/^(http|intent):/i.test(u)) continue;
    try {
      await Linking.openURL(u);
      return;
    } catch {
      /* 앱이 없으면 다음 대안 */
    }
  }
  Alert.alert("앱을 열지 못했어요", `${nav.app ?? "인증 앱"}이 휴대폰에 설치돼 있는지 확인하고 다시 눌러 주세요.`);
}
