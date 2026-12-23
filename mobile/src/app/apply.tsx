// 신청 진행 중 (Agent 2.0 코파일럿, 예시 UI STEP 3) — 위: 공식 신청 사이트(허용된 사이트만), 아래: 기존 AI 상담(같은 대화).
// - 가운데 손잡이를 끌어 크기 조절 · 공식 사이트 전체 화면 · 상담 전체 화면 · 상담 패널 접기/펼치기
// - 공식 신청 페이지는 기본으로 여기서 연다 (앱을 떠나지 않는다). https 페이지는 앱 안에서 이어 가고(본인인증 기관 페이지 포함),
//   공식 도메인 밖이면 주소창에 표시한다. 인증·결제 앱 호출은 휴대폰이 열고, 암호화되지 않은 주소는 브라우저로 (lib/applySites)
// - 스크립트 주입·화면 읽기·자동 입력·자동 클릭·자동 로그인 없음. 공식 사이트 내용은 앱·서버·AI 로 가지 않는다.
//   (M0~M2 Agent Browser 실행기는 이 화면에 넣지 않는다 — 기관 허락 뒤 같은 화면에서 순서대로 켠다)
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, Keyboard, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { Icon, IconText } from "../ui/icons";
import { AgentChatView } from "../components/agent/AgentChatView";
import { openExternalApp } from "../lib/openExternalApp";
import { applyTarget, DEV_HOSTS } from "../lib/openOfficial";
import { openWeb } from "../lib/openWeb";
import { color, shadow } from "../lib/theme";
import { useKeyboardShown } from "../lib/useKeyboardShown";
import { applySites as AS } from "../shared";

const PANEL_HEADER = 48;
type Mode = "split" | "site" | "chat";

export default function ApplyScreen() {
  // 주소는 앱 안 버튼(openOfficial)이 메모리로 넘긴 것만 쓴다. 외부 링크로 바로 들어오면 열 것이 없어 상담으로 돌려보낸다
  const [target] = useState(applyTarget);
  const site = target?.site ?? "other";
  const start = target?.url ?? "";
  useEffect(() => {
    if (!target) router.replace("/agent");
  }, [target]);

  const web = useRef<WebView<object>>(null);
  // 보여 줄 주소 (인증 앱이 없을 때 사이트가 준 대체 페이지로 옮길 때만 바뀐다)
  const [uri, setUri] = useState(start);
  // 휴대폰이 메모리를 비워 화면이 꺼지면(인증 앱에 다녀올 때 등) 다시 띄운다
  const [viewKey, setViewKey] = useState(0);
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

  // 화면 키보드가 뜨면 쓰는 쪽을 넓힌다: 공식 사이트에 입력하면 상담은 머리만, 상담에 쓰면 상담을 크게
  const keyboard = useKeyboardShown();
  const [chatTyping, setChatTyping] = useState(false);
  // 사이트 입력칸이 띄운 키보드는 앱이 내릴 수 없다(사이트에 스크립트를 넣지 않는다) → 그때 상담을 펼치면 키보드가 떠 있어도 보여 준다
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    if (!keyboard) setPeek(false);
  }, [keyboard]);

  // 공식 사이트에 무언가 쓰거나(키보드) 다음 페이지로 간 뒤에는, 닫기 전에 한 번 묻는다 (쓰던 신청서가 사라진다. 화면 내용은 읽지 않는다)
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (keyboard && !chatTyping) setTouched(true);
  }, [keyboard, chatTyping]);
  const leave = useCallback(() => {
    if (!touched) return router.back();
    Alert.alert("신청 화면을 닫을까요?", "공식 사이트에 쓰던 내용이 사라질 수 있어요. 상담 내용은 남아요.", [
      { text: "계속 신청하기", style: "cancel" },
      { text: "닫기", style: "destructive", onPress: () => router.back() },
    ]);
  }, [touched]);

  // Android 뒤로 가기: 공식 사이트 안에서 먼저 뒤로 (이 화면이 보일 때만 — 다른 화면이 위에 있으면 그 화면의 뒤로 가기다)
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (canBack && mode !== "chat") web.current?.goBack();
        else leave();
        return true;
      });
      return () => sub.remove();
    }, [canBack, mode, leave]),
  );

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
  // 위 높이: 상담 전체 = 0, 사이트 전체·접힘·사이트에 입력 중 = 패널 머리만 남김, 상담에 쓰는 중 = 사이트는 30% 까지만
  const folded = !chatFull && (siteFull || collapsed || (keyboard && !chatTyping && !peek));
  const topH = chatFull ? 0 : folded ? Math.max(0, areaH - PANEL_HEADER) : Math.round(areaH * (keyboard ? Math.min(ratio, 0.3) : ratio));

  if (!target) return <View style={{ flex: 1, backgroundColor: color.surface }} />;

  return (
    // 키보드가 떠 있으면 아래쪽 버튼 영역은 키보드가 덮으므로 여백을 두지 않는다
    <SafeAreaView style={{ flex: 1, backgroundColor: color.surface }} edges={keyboard ? ["top"] : ["top", "bottom"]}>
      <View style={st.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={leave} style={st.icon}>
          <Text style={{ fontSize: 20, color: color.text }}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={st.title}>
          신청 진행 중{target.name ? ` · ${target.name.slice(0, 20)}` : ""}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={siteFull ? "공식 사이트와 상담 함께 보기" : "공식 사이트 전체 화면"}
          onPress={() => setMode(siteFull ? "split" : "site")}
          style={st.icon}
        >
          <Icon name={siteFull ? "shrink" : "expand"} size={18} tint={color.text} />
        </Pressable>
      </View>

      <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setAreaH(e.nativeEvent.layout.height)}>
        {/* 공식 사이트 */}
        <View style={{ height: topH, overflow: "hidden" }}>
          <View style={st.urlBar}>
            <IconText icon={current.startsWith("https:") ? "lock" : "alert"} size={13} gap={4} tint={current.startsWith("https:") ? color.sub : color.warn} numberOfLines={1} textStyle={st.url}>
              {host}
              {!official && <Text style={{ color: color.warn }}> · 다른 기관 페이지</Text>}
            </IconText>
          </View>
          <WebView
            key={viewKey}
            ref={web}
            source={{ uri }}
            style={{ flex: 1 }}
            javaScriptEnabled
            domStorageEnabled
            thirdPartyCookiesEnabled
            sharedCookiesEnabled
            // 새 창으로 뜨는 본인인증(신청 화면을 그대로 두고 위에 뜬다, patches/react-native-webview). 누르지 않은 광고 창은 막힌다
            setSupportMultipleWindows
            onRenderProcessGone={() => setViewKey((n) => n + 1)}
            onContentProcessDidTerminate={() => web.current?.reload()}
            renderError={() => (
              <View style={st.fail}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: color.ink }}>공식 사이트를 열지 못했어요</Text>
                <Text style={{ fontSize: 13, color: color.muted }}>인터넷 연결을 확인하고 다시 시도해 주세요.</Text>
                <Pressable accessibilityRole="button" onPress={() => web.current?.reload()} style={st.retry}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: "#fff" }}>다시 시도</Text>
                </Pressable>
              </View>
            )}
            allowFileAccess={false}
            allowsBackForwardNavigationGestures
            originWhitelist={["https://*", "http://*", "intent://*", "*"]}
            onShouldStartLoadWithRequest={(r) => {
              const a = AS.navigationAction(site, r.url, DEV_HOSTS);
              if (a === "stay") return true;
              if (a === "app") void openExternalApp(r.url, setUri);
              if (a === "external") void openWeb(r.url);
              return false;
            }}
            onNavigationStateChange={(n) => {
              setCanBack(n.canGoBack);
              if (n.canGoBack) setTouched(true);
              if (n.url) setCurrent(n.url);
            }}
          />
        </View>

        {/* 손잡이 (함께 보기일 때만) */}
        {mode === "split" && !folded && (
          <View {...drag.panHandlers} accessibilityRole="adjustable" accessibilityLabel="공식 사이트와 상담 크기 조절" style={st.handle}>
            <View style={st.handleBar} />
          </View>
        )}

        {/* AI 상담 패널 */}
        <View style={[st.panel, { flex: 1 }]}>
          <View style={st.panelHead}>
            <IconText icon="sparkle" size={18} tint={color.primaryDark} style={{ flex: 1 }} textStyle={st.panelTitle}>
              AI와 함께 신청하기
            </IconText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={chatFull ? "공식 사이트와 함께 보기" : "상담 전체 화면"}
              onPress={() => {
                setCollapsed(false);
                setMode(chatFull ? "split" : "chat");
              }}
              style={st.icon}
            >
              <Icon name={chatFull ? "shrink" : "expand"} size={18} tint={color.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={folded ? "상담 펼치기" : "상담 접기"}
              onPress={() => {
                Keyboard.dismiss(); // 상담에 쓰던 중이면
                setPeek(folded);
                setCollapsed(!folded);
                setMode("split");
              }}
              style={st.icon}
            >
              <Icon name={folded ? "chevronUp" : "chevronDown"} tint={color.text} />
            </Pressable>
          </View>
          {/* 접어도 지우지 않고 숨긴다 (쓰던 질문과 받고 있던 답이 남아 있게) */}
          <View style={{ flex: 1, display: folded ? "none" : "flex" }}>
            <AgentChatView variant="panel" onTyping={setChatTyping} />
          </View>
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
  fail: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 8, padding: 24, backgroundColor: color.surface },
  retry: { marginTop: 8, borderRadius: 12, backgroundColor: color.ink, paddingHorizontal: 16, paddingVertical: 10 },
  handle: { height: 18, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  handleBar: { width: 44, height: 5, borderRadius: 999, backgroundColor: "#d6d3d1" },
  panel: { backgroundColor: color.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, ...shadow.float },
  panelHead: { height: PANEL_HEADER, flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4, borderBottomWidth: 1, borderBottomColor: color.line },
  panelTitle: { fontSize: 15, fontWeight: "700", color: color.ink },
});
