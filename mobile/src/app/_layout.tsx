// 가장 먼저: global.crypto(WebCrypto)·Buffer 를 네이티브 구현으로 채운다 → 공유 볼트 코어·Agent 실행기가 그대로 돈다
import { install } from "react-native-quick-crypto";
install();

import { Stack } from "expo-router";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "../auth/AuthProvider";
import { listenPushTaps } from "../lib/push";
import { color } from "../lib/theme";

export default function RootLayout() {
  // 알림을 누르면 그 화면으로
  useEffect(() => listenPushTaps(), []);
  return (
    <AuthProvider>
      <StatusBar style="dark" />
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
        <Stack.Screen name="dev" options={{ title: "개발 메뉴" }} />
        <Stack.Screen name="spike/[site]" options={{ title: "S1 스파이크" }} />
        <Stack.Screen name="agent-browser" options={{ title: "신청 진행 중" }} />
      </Stack>
    </AuthProvider>
  );
}
