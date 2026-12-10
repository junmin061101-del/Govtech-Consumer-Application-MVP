// 가장 먼저: global.crypto(WebCrypto)·Buffer 를 네이티브 구현으로 채운다 → 공유 볼트 코어가 그대로 돈다
import { install } from "react-native-quick-crypto";
install();

import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTitleStyle: { fontWeight: "700" },
          headerShadowVisible: false,
          headerStyle: { backgroundColor: "#f5f5f4" },
          contentStyle: { backgroundColor: "#f5f5f4" },
        }}
      >
        <Stack.Screen name="index" options={{ title: "CareOS" }} />
        <Stack.Screen name="spike/[site]" options={{ title: "S1 스파이크" }} />
        <Stack.Screen name="agent-browser" options={{ title: "신청 진행 중" }} />
      </Stack>
    </>
  );
}
