// S1 스파이크: 정부 사이트를 WebView 로 열고, 본인인증 앱(카카오·PASS·네이버·토스)으로 나갔다 돌아왔을 때
// ① 바깥 앱 주소 처리 ② 앱 복귀 감지 ③ 세션 유지 여부를 기록한다. 자동 로그인·입력·제출은 하지 않는다.
import { Stack, useLocalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, FlatList, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import { classifyNavigation, redactUrl, SESSION_PROBE_JS, SPIKE_SITES, type SpikeLog, type SpikeSite } from "../../spike/externalScheme";

export default function Spike() {
  const { site: raw } = useLocalSearchParams<{ site: string }>();
  const site = (raw && raw in SPIKE_SITES ? raw : "bokjiro") as SpikeSite;
  const web = useRef<WebView<object>>(null);
  const [logs, setLogs] = useState<SpikeLog[]>([]);
  const [showLog, setShowLog] = useState(false);
  const leftForApp = useRef<string | null>(null);

  const log = useCallback(
    (event: SpikeLog["event"], detail: string) => setLogs((l) => [{ at: new Date().toISOString(), site, event, detail }, ...l].slice(0, 200)),
    [site],
  );

  // ② 바깥 앱에서 돌아오면 기록하고 ③ 세션을 확인한다
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && leftForApp.current) {
        log("returned", `${leftForApp.current} 에서 복귀`);
        leftForApp.current = null;
        setTimeout(() => web.current?.injectJavaScript(SESSION_PROBE_JS), 800);
      }
    });
    return () => sub.remove();
  }, [log]);

  // ① 바깥 앱 주소: WebView 에서 막고 OS 로 넘긴다
  const onShouldStart = useCallback(
    (req: WebViewNavigation) => {
      const nav = classifyNavigation(req.url);
      if (nav.kind !== "external") return true;
      (async () => {
        for (const url of [nav.url, ...nav.fallbacks]) {
          try {
            if (url.startsWith("http")) {
              web.current?.injectJavaScript(`location.href=${JSON.stringify(url)};true;`);
            } else {
              await Linking.openURL(url);
            }
            leftForApp.current = nav.app ?? "바깥 앱";
            log("external_open", `${nav.app ?? "?"} → ${url.split(/[?#]/)[0]}`);
            return;
          } catch {
            log("external_fail", `${nav.app ?? "?"} 열기 실패 (${url.split(":")[0]})`);
          }
        }
      })();
      return false;
    },
    [log],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      try {
        const m = JSON.parse(e.nativeEvent.data) as { type?: string; path?: string; loggedIn?: boolean; needLogin?: boolean; cookieCount?: number; error?: string };
        if (m.type !== "SPIKE_SESSION") return;
        log("session_check", m.error ? `확인 실패: ${m.error}` : `${m.path} · ${m.loggedIn ? "로그인 유지" : m.needLogin ? "다시 로그인 필요" : "판단 불가"} · 쿠키 ${m.cookieCount}`);
      } catch {
        /* 사이트가 보낸 다른 메시지는 무시 */
      }
    },
    [log],
  );

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: SPIKE_SITES[site].name,
          headerRight: () => (
            <Pressable onPress={() => setShowLog((v) => !v)} hitSlop={8}>
              <Text style={s.headerBtn}>{showLog ? "닫기" : `기록 ${logs.length}`}</Text>
            </Pressable>
          ),
        }}
      />
      <WebView
        ref={web}
        source={{ uri: SPIKE_SITES[site].url }}
        originWhitelist={["http://*", "https://*", "intent://*", "about:*"]}
        onShouldStartLoadWithRequest={onShouldStart}
        onLoadEnd={(e) => log("load", redactUrl(e.nativeEvent.url))}
        onError={(e) => log("error", `${e.nativeEvent.code} ${e.nativeEvent.description}`)}
        onMessage={onMessage}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        domStorageEnabled
        javaScriptCanOpenWindowsAutomatically
        setSupportMultipleWindows={false}
        allowsBackForwardNavigationGestures
        // 비밀번호·인증서 입력은 사이트 화면에서 부모가 직접. 자동완성 저장도 끈다
        saveFormDataDisabled
      />
      {showLog && (
        <View style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>스파이크 기록</Text>
            <Pressable onPress={() => web.current?.injectJavaScript(SESSION_PROBE_JS)}>
              <Text style={s.link}>세션 확인</Text>
            </Pressable>
            <Pressable onPress={() => Share.share({ message: JSON.stringify(logs, null, 2) })}>
              <Text style={s.link}>내보내기</Text>
            </Pressable>
          </View>
          <FlatList
            data={logs}
            keyExtractor={(l, i) => `${l.at}-${i}`}
            renderItem={({ item }) => (
              <View style={s.logRow}>
                <Text style={s.logEvent}>{item.event}</Text>
                <Text style={s.logDetail}>
                  {item.at.slice(11, 19)} {item.detail}
                </Text>
              </View>
            )}
            ListEmptyComponent={<Text style={s.logDetail}>아직 기록이 없어요</Text>}
          />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  headerBtn: { fontSize: 15, fontWeight: "600", color: "#047857" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, height: "45%", backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 16, elevation: 12 },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 8 },
  sheetTitle: { flex: 1, fontSize: 16, fontWeight: "700", color: "#1c1917" },
  link: { fontSize: 14, fontWeight: "600", color: "#047857" },
  logRow: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#e7e5e4" },
  logEvent: { fontSize: 12, fontWeight: "700", color: "#57534e" },
  logDetail: { fontSize: 13, color: "#44403c", marginTop: 2 },
});
