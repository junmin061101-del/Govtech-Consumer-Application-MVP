// M1 앱 내장 Agent Browser (합성 환경 전용 화면).
//   위: 공식 사이트 자리 (WebView) — 지금은 합성 사이트 서버(scripts/synthetic-sites.mjs)만 연다.
//   아래: CareOS Agent 패널 (네이티브) — 미리보기·칸 승인·입력·'다음'·서류·검토 승인·복구. 사이트 화면(DOM)에 끼워 넣지 않는다.
//   실행 규칙은 PC 확장 프로그램과 같은 한 벌: 공통 엔진·어댑터(주입) + agent/browserHost(승인·가족 정보) + AgentSession.
// 실제 기관 사이트에서는 켜지 않는다 (기관 허락·법률 검토·어댑터 검증 전). 상태 동기화도 합성용 로컬 상태 머신(localSync).
import { Stack, useLocalSearchParams } from "expo-router";
import * as Linking from "expo-linking";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import { AgentBrowserHost } from "@careos/agent-host";
import { AgentSession, type PanelModel } from "@careos/agent-host/session";
import { localSync } from "@careos/agent-host/sync";
import { agentPageBundle } from "../agent/injected.generated";
import { createWebViewPort } from "../agent/port";
import { AGENT_SITES, SYNTHETIC_BASE } from "../agent/sites";
import { classifyNavigation } from "../spike/externalScheme";

type Site = keyof typeof AGENT_SITES;

const FIELDS = [
  ["applicantName", "보호자 이름"],
  ["applicantPhone", "보호자 연락처"],
  ["address", "주소"],
  ["childName", "아이 이름"],
  ["childBirthDate", "아이 생년월일"],
  ["hopeStartDate", "이용 희망일"],
] as const;
/** 합성 검증용 가상 가족 (실제 개인정보 아님) */
const SAMPLE = { applicantName: "가상보호자", applicantPhone: "010-0000-0000", address: "서울 동작구 가상로 1", childName: "가상아동", childBirthDate: "2024-06-01", hopeStartDate: "2027-03-02" };

export default function AgentBrowser() {
  const { site: raw } = useLocalSearchParams<{ site: string }>();
  const site = (raw && raw in AGENT_SITES ? raw : "isarang") as Site;
  const conf = AGENT_SITES[site];
  const web = useRef<WebView<object>>(null);
  const [model, setModel] = useState<PanelModel | null>(null);
  const [family, setFamily] = useState<Record<string, string>>({});
  const leftForApp = useRef(false);

  // 앱 쪽: 가족 정보·승인은 이 화면 메모리에만 (화면을 닫으면 사라진다)
  const { session, onMessage } = useMemo(() => {
    const { port, onMessage } = createWebViewPort(() => web.current);
    const host = new AgentBrowserHost({ subtle: globalThis.crypto.subtle, random: (n) => globalThis.crypto.getRandomValues(new Uint8Array(n)) });
    const session = new AgentSession({
      host,
      port,
      sync: localSync(),
      task: { id: `synthetic-${site}`, site, targetName: conf.target, state: "EXECUTE", stateVersion: 1 },
      onChange: setModel,
    });
    return { session, onMessage };
  }, [site, conf.target]);

  // 인증 앱 등 바깥 앱에서 돌아오면 다시 관찰
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && leftForApp.current) {
        leftForApp.current = false;
        void session.tick();
      }
    });
    return () => sub.remove();
  }, [session]);

  const onWebMessage = useCallback(
    (e: WebViewMessageEvent) => {
      const m = onMessage(e.nativeEvent.data);
      if (m && m.type !== "RESULT") void session.onPageMessage(m as { type?: string; attached?: number });
    },
    [onMessage, session],
  );

  // 바깥 앱 주소(본인인증 앱 등)는 OS 로 넘긴다. 사이트 안 이동은 WebView 에서
  const onShouldStart = useCallback((req: WebViewNavigation) => {
    const nav = classifyNavigation(req.url);
    if (nav.kind !== "external") return true;
    void (async () => {
      for (const url of [nav.url, ...nav.fallbacks]) {
        try {
          if (url.startsWith("http")) web.current?.injectJavaScript(`location.href=${JSON.stringify(url)};true;`);
          else await Linking.openURL(url);
          leftForApp.current = true;
          return;
        } catch {
          /* 다음 대안 */
        }
      }
    })();
    return false;
  }, []);

  const m = model;
  const btn = (label: string, on: () => unknown, primary = false) => (
    <Pressable key={label} onPress={() => void on()} style={[s.btn, primary && s.btnPrimary]}>
      <Text style={[s.btnText, primary && s.btnTextPrimary]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: "신청 진행 중" }} />
      <View style={s.siteBar}>
        <Text style={s.siteText}>🔒 {conf.name} · 합성 화면 (실제 기관 사이트 아님)</Text>
      </View>
      <WebView
        ref={web}
        source={{ uri: `${SYNTHETIC_BASE}/${site}/${conf.start}` }}
        originWhitelist={["http://*", "https://*", "intent://*", "about:*"]}
        onShouldStartLoadWithRequest={onShouldStart}
        onLoadEnd={() => web.current?.injectJavaScript(agentPageBundle(site))}
        onMessage={onWebMessage}
        domStorageEnabled
        saveFormDataDisabled
        setSupportMultipleWindows={false}
        style={{ flex: 1 }}
      />
      <View style={s.panel}>
        <ScrollView contentContainerStyle={{ gap: 8 }}>
          <View style={s.head}>
            <Text style={s.agent}>✦ CareOS Agent</Text>
            <Text style={s.step}>{m?.step ?? "준비 중"}</Text>
          </View>
          {m?.guide ? <Text style={s.guide}>{m.guide}</Text> : null}
          {m?.note ? <Text style={s.note}>{m.note}</Text> : null}
          {m?.errors.length ? <Text style={s.error}>화면 오류: {m.errors.join(" / ")}</Text> : null}

          {m?.state === "EXECUTE" && !m.hasFamily && (
            <View style={{ gap: 6 }}>
              <Text style={s.small}>신청서에 넣을 정보를 한 번 입력해 주세요. 이 기기 메모리에만 두고 서버로 보내지 않아요.</Text>
              {FIELDS.map(([k, label]) => (
                <TextInput key={k} style={s.input} placeholder={label} value={family[k] ?? ""} onChangeText={(v) => setFamily((o) => ({ ...o, [k]: v }))} autoCorrect={false} />
              ))}
              <View style={s.row}>
                {btn("정보 전달", () => session.setFamily(family), true)}
                {btn("가상 정보 넣기(테스트)", () => setFamily(SAMPLE))}
              </View>
            </View>
          )}

          {m?.preview && (
            <View style={{ gap: 4 }}>
              <Text style={s.small}>넣을 칸만 골라 주세요. 고른 칸만 입력해요.</Text>
              {m.preview.map((i) => {
                const can = i.status === "WILL_FILL";
                const on = m.picked.includes(i.key);
                return (
                  <Pressable key={i.key} onPress={() => session.toggle(i.key)} disabled={!can} style={s.item}>
                    <Text style={[s.check, !can && s.dim]}>{can ? (on ? "☑" : "☐") : "–"}</Text>
                    <Text style={[s.itemText, !can && s.dim]}>
                      {i.label}
                      {i.fieldLabel ? ` → '${i.fieldLabel}'` : ""}: {can ? (i.private ? `${i.value.slice(0, 3)}…` : i.value) : i.status === "SAME" ? "이미 같음" : i.status === "NO_FIELD" ? "화면에 칸 없음" : "넣을 수 없음"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {m?.reviewFields.length ? (
            <View>
              {m.reviewFields.map((f) => (
                <Text key={f.label} style={[s.itemText, !f.filled && f.required && s.errorText]}>
                  {f.filled ? "✓" : f.required ? "⚠ 빈칸(필수)" : "· 빈칸"} {f.label}
                </Text>
              ))}
            </View>
          ) : null}

          {m && m.files.count > 0 && (
            <Text style={s.small}>
              서류 칸 {m.files.count}개 · 고른 파일 {m.files.attached}개 (파일은 부모님이 직접 골라요)
            </Text>
          )}

          <View style={s.row}>
            {m?.actions.preview && btn("채울 내용 미리보기", () => session.startPreview(), true)}
            {m?.actions.apply && btn("고른 칸 입력하기", () => session.applyPicked(), true)}
            {m?.actions.next && btn("다음 화면으로 (제출 아님)", () => session.next())}
            {m?.actions.prefillDone && btn("입력 마쳤어요", () => session.prefillDone(), true)}
            {m?.actions.approveReview && btn("이 내용이 맞아요", () => session.approveReview(), true)}
            {m?.actions.edit && btn("고칠게요", () => session.edit())}
            {m?.actions.notSubmitted && btn("제출 안 하고 그만둘래요", () => session.notSubmitted())}
            {m?.actions.startRecovery && btn("신청현황 확인 시작", () => session.startRecovery(), true)}
            {m?.actions.handoff && btn("직접 할게요", () => session.handoff())}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  siteBar: { paddingHorizontal: 16, paddingVertical: 6, backgroundColor: "#e7e5e4" },
  siteText: { fontSize: 12, color: "#44403c" },
  panel: { maxHeight: "45%", backgroundColor: "#fff", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 16, elevation: 12 },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  agent: { flex: 1, fontSize: 16, fontWeight: "700", color: "#1c1917" },
  step: { fontSize: 12, fontWeight: "600", color: "#047857", backgroundColor: "#ecfdf5", borderRadius: 99, paddingHorizontal: 10, paddingVertical: 2, overflow: "hidden" },
  guide: { fontSize: 14, color: "#44403c" },
  note: { fontSize: 13, color: "#b45309" },
  error: { fontSize: 13, color: "#b91c1c" },
  errorText: { color: "#b91c1c" },
  small: { fontSize: 12, color: "#57534e" },
  input: { height: 40, borderRadius: 10, borderWidth: 1, borderColor: "#e7e5e4", paddingHorizontal: 12, fontSize: 14 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  btn: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: "#f5f5f4" },
  btnPrimary: { backgroundColor: "#059669" },
  btnText: { fontSize: 13, fontWeight: "600", color: "#44403c" },
  btnTextPrimary: { color: "#fff" },
  item: { flexDirection: "row", gap: 8, paddingVertical: 3 },
  check: { fontSize: 16, color: "#047857" },
  itemText: { flex: 1, fontSize: 13, color: "#1c1917" },
  dim: { color: "#a8a29e" },
});
