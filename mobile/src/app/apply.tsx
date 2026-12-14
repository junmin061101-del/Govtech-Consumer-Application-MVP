// 신청 진행 중 (Agent 2.0 코파일럿, 예시 UI STEP 3) — 위: 공식 신청 사이트(허용된 사이트만), 아래: 기존 AI 상담(같은 대화).
// - 가운데 손잡이를 끌어 크기 조절 · 공식 사이트 전체 화면 · 상담 전체 화면 · 상담 패널 접기/펼치기
// - 공식 신청 페이지는 기본으로 여기서 연다 (앱을 떠나지 않는다). https 페이지는 앱 안에서 이어 가고(본인인증 기관 페이지 포함),
//   공식 도메인 밖이면 주소창에 표시한다. 인증·결제 앱 호출은 휴대폰이 열고, 암호화되지 않은 주소는 브라우저로 (lib/applySites)
// - 스크립트 주입·화면 읽기·자동 입력·자동 클릭·자동 로그인 없음. 공식 사이트 내용은 앱·서버·AI 로 가지 않는다.
//   (M0~M2 Agent Browser 실행기는 이 화면에 넣지 않는다 — 기관 허락 뒤 같은 화면에서 순서대로 켠다)
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Linking, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { AgentChatView } from "../components/agent/AgentChatView";
import { DEV_HOSTS } from "../lib/openOfficial";
import { openWeb } from "../lib/openWeb";
import { color, shadow } from "../lib/theme";
import { applySites as AS } from "../shared";

const PANEL_HEADER = 48;
type Mode = "split" | "site" | "chat";

export default function ApplyScreen() {
  const p = useLocalSearchParams<{ url?: string; site?: string; name?: string }>();
  const site = (AS.APPLY_SITES as readonly string[]).includes(p.site ?? "") ? (p.site as AS.ApplySite) : "other";
  const start = String(p.url ?? "");
  // https 주소만 앱 안에서 연다 (아니면 브라우저로)
  const valid = AS.isOpenableUrl(start, DEV_HOSTS);
  useEffect(() => {
    if (!valid && start) {
      void openWeb(start);
      router.back();
    }
  }, [valid, start]);

  const web = useRef<WebView<object>>(null);
  const [canBack, setCanBack] = useState(false);
  const [current, setCurrent] = useState(start);
  const [mode, setMode] = useState<Mode>("split");
  const [collapsed, setCollapsed] = useState(false);
  const [areaH, setAreaH] = useState(0);
  const [ratio, setRatio] = useState(0.55); // 위(공식 사이트)가 차지하는 비율
  const ratioRef = useRef(ratio);
  ratioRef.current = ratio;
  const areaRef = useRef(0);
  areaRef.current = areaH;

  // Android 뒤로 가기: 공식 사이트 안에서 먼저 뒤로
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canBack && mode !== "chat") {
        web.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [canBack, mode]);

  const drag = useMemo(() => {
    let from = 0.55;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 3,
      onPanResponderGrant: () => {
        from = ratioRef.current;
      },
      onPanResponderMove: (_, g) => {
        const h = areaRef.current || 1;
        setRatio(Math.min(0.85, Math.max(0.2, from + g.dy / h)));
      },
    });
  }, []);

  const host = /^https?:\/\/([^/?#]+)/i.exec(current)?.[1] ?? "";
  const official = AS.isOfficialPage(site, current, start, DEV_HOSTS);
  const siteFull = mode === "site";
  const chatFull = mode === "chat";
  // 위 높이: 상담 전체 = 0, 사이트 전체 = 패널 머리만 남김, 접힘 = 패널 머리만
  const topH = chatFull ? 0 : siteFull || collapsed ? Math.max(0, areaH - PANEL_HEADER) : Math.round(areaH * ratio);

  if (!valid) return <View style={{ flex: 1, backgroundColor: color.surface }} />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={["top", "bottom"]}>
      <View style={st.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={() => router.back()} style={st.icon}>
          <Text style={{ fontSize: 20, color: color.text }}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={st.title}>
          신청 진행 중{p.name ? ` · ${String(p.name).slice(0, 20)}` : ""}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={siteFull ? "공식 사이트와 상담 함께 보기" : "공식 사이트 전체 화면"}
          onPress={() => setMode(siteFull ? "split" : "site")}
          style={st.icon}
        >
          <Text style={{ fontSize: 16, color: color.text }}>{siteFull ? "⤡" : "⤢"}</Text>
        </Pressable>
      </View>

      <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setAreaH(e.nativeEvent.layout.height)}>
        {/* 공식 사이트 */}
        <View style={{ height: topH, overflow: "hidden" }}>
          <View style={st.urlBar}>
            <Text numberOfLines={1} style={st.url}>
              {current.startsWith("https:") ? "🔒" : "⚠"} {host}
              {!official && <Text style={{ color: color.warn }}> · 다른 기관 페이지</Text>}
            </Text>
          </View>
          <WebView
            ref={web}
            source={{ uri: start }}
            style={{ flex: 1 }}
            javaScriptEnabled
            domStorageEnabled
            thirdPartyCookiesEnabled
            sharedCookiesEnabled
            setSupportMultipleWindows={false}
            allowFileAccess={false}
            allowsBackForwardNavigationGestures
            originWhitelist={["https://*", "http://*", "intent://*", "*"]}
            onShouldStartLoadWithRequest={(r) => {
              const a = AS.navigationAction(site, r.url, DEV_HOSTS);
              if (a === "stay") return true;
              if (a === "app") void Linking.openURL(r.url).catch(() => {});
              if (a === "external") void openWeb(r.url);
              return false;
            }}
            onNavigationStateChange={(n) => {
              setCanBack(n.canGoBack);
              if (n.url) setCurrent(n.url);
            }}
          />
        </View>

        {/* 손잡이 (함께 보기일 때만) */}
        {mode === "split" && !collapsed && (
          <View {...drag.panHandlers} accessibilityRole="adjustable" accessibilityLabel="공식 사이트와 상담 크기 조절" style={st.handle}>
            <View style={st.handleBar} />
          </View>
        )}

        {/* AI 상담 패널 */}
        <View style={[st.panel, { flex: 1 }]}>
          <View style={st.panelHead}>
            <Text style={st.panelTitle}>✨ AI와 함께 신청하기</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={chatFull ? "공식 사이트와 함께 보기" : "상담 전체 화면"}
              onPress={() => {
                setCollapsed(false);
                setMode(chatFull ? "split" : "chat");
              }}
              style={st.icon}
            >
              <Text style={{ fontSize: 15, color: color.text }}>{chatFull ? "⤡" : "⤢"}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={collapsed || siteFull ? "상담 펼치기" : "상담 접기"}
              onPress={() => {
                if (siteFull) setMode("split");
                else setCollapsed((v) => !v);
                if (chatFull) setMode("split");
              }}
              style={st.icon}
            >
              <Text style={{ fontSize: 15, color: color.text }}>{collapsed || siteFull ? "︿" : "﹀"}</Text>
            </Pressable>
          </View>
          {!collapsed && !siteFull && <AgentChatView variant="panel" />}
        </View>
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  head: { height: 48, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 17, fontWeight: "700", color: color.ink },
  urlBar: { height: 28, alignItems: "center", justifyContent: "center", backgroundColor: color.inset, borderTopLeftRadius: 12, borderTopRightRadius: 12, marginHorizontal: 8 },
  url: { fontSize: 12, color: color.sub },
  handle: { height: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  handleBar: { width: 44, height: 5, borderRadius: 999, backgroundColor: "#d6d3d1" },
  panel: { backgroundColor: color.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, ...shadow.float },
  panelHead: { height: PANEL_HEADER, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4, borderBottomWidth: 1, borderBottomColor: color.line },
  panelTitle: { flex: 1, fontSize: 15, fontWeight: "700", color: color.ink },
});
