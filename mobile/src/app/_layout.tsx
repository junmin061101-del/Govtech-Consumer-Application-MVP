// 가장 먼저: global.crypto(WebCrypto)·Buffer 를 네이티브 구현으로 채운다 → 공유 볼트 코어·Agent 실행기가 그대로 돈다
import { install } from "react-native-quick-crypto";
install();

import { Stack } from "expo-router";
import { useEffect } from "react";
import { KeyboardAvoidingView, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "../auth/AuthProvider";
import { useAppUpdate } from "../lib/appUpdate";
import { listenPushTaps } from "../lib/push";
import { color } from "../lib/theme";

export default function RootLayout() {
  // 알림을 누르면 그 화면으로
  useEffect(() => listenPushTaps(), []);
  // 서버가 정한 최소 버전보다 낮으면 계속 쓰지 못하게 안내한다 (저장된 데이터·서버 규칙이 맞지 않을 수 있어서)
  if (useAppUpdate() === "required") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 8, backgroundColor: color.surface }}>
        <Text style={{ fontSize: 18, fontWeight: "800", color: color.ink }}>업데이트가 필요해요</Text>
        <Text style={{ textAlign: "center", fontSize: 14, lineHeight: 21, color: color.sub }}>더 안전하게 쓰려면 새 버전이 필요해요. 스토어에서 CareOS 를 업데이트해 주세요.</Text>
      </View>
    );
  }
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      {/* 화면 키보드가 뜨면 모든 화면을 키보드 위로 줄인다. Android 도 화면을 끝까지 쓰는 설정(edge-to-edge)이라 저절로 줄지 않는다 (바텀시트는 별도 창이라 ui/Sheet 가 따로) */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Stack
          screenOptions={{
            headerTitleStyle: { fontWeight: "700" },
            headerShadowVisible: false,
            headerStyle: { backgroundColor: color.surface },
            contentStyle: { backgroundColor: color.surface },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="signup" options={{ headerShown: false }} />
          <Stack.Screen name="find-account" options={{ headerShown: false }} />
          {/* 내 정보 하위 화면 (화면 머리는 PageShell 이 그린다) */}
          {["me/profile", "me/alerts", "me/inbox", "me/push", "me/account", "me/consents"].map((n) => (
            <Stack.Screen key={n} name={n} options={{ headerShown: false }} />
          ))}
          {/* Agent 2.0 신청 진행 중 (공식 사이트 + AI 상담) */}
          <Stack.Screen name="apply" options={{ headerShown: false }} />
          {/* 꺼 둔 자동화·시험 화면. 개발 빌드에만 있다: 설치용 앱에서는 careos:// 링크로도 열리지 않아야 한다 */}
          <Stack.Protected guard={__DEV__}>
            <Stack.Screen name="dev" options={{ title: "개발 메뉴" }} />
            <Stack.Screen name="spike/[site]" options={{ title: "S1 스파이크" }} />
            <Stack.Screen name="agent-browser" options={{ title: "신청 진행 중" }} />
          </Stack.Protected>
        </Stack>
      </KeyboardAvoidingView>
    </AuthProvider>
  );
}
