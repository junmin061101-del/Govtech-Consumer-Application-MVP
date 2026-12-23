// AI 상담 대화 화면 (부품) — 상담 탭(page)과 '신청 진행 중' 화면의 아래 패널(panel)이 같은 대화(agentStore)를 쓴다.
// 웹 components/AgentChat 과 같은 대화 규칙·화면 순서·문구:
// 내 신청 → (대상이 있으면) '〈대상〉에 대해 대화하기' → 첫 화면 안내·예시 질문 → 대화(글·도구 표시·카드) → 입력(첨부·음성·보내기) → 안내.
// 대화는 앱 메모리에만, 서버는 저장하지 않는다. 질문 하나 = turnId, 요청마다 requestId. 시간 초과면 짧은 답으로 한 번 더, 그래도 안 되면 '다시 시도'.
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, IconText } from "../../ui/icons";
import { useAuth } from "../../auth/AuthProvider";
import { ApplyCardView, RecordCardView } from "./CopilotCards";
import { EmailCompose, IsarangGuideCard, ReviewLinksCard, bubble } from "./Cards";
import { Rich, SourceChips } from "./Rich";
import { TaskPanel } from "./TaskPanel";
import { writeMessages, useMessages } from "../../lib/agentStore";
import { api } from "../../lib/api";
import { pickPdf, pickPhoto, type Shot } from "../../lib/capture";
import { color, radius, shadow } from "../../lib/theme";
import { useCurrentLocation } from "../../lib/useCurrentLocation";
import { useSpeechInput } from "../../lib/useSpeechInput";
import { agentChat as AC, benefits as BN } from "../../shared";

// _layout.tsx 에서 react-native-quick-crypto 를 설치해 globalThis.crypto 가 있다 (웹과 같은 crypto.randomUUID)
const uuid = () => globalThis.crypto.randomUUID();

export function AgentChatView({ variant = "page", onTyping }: { variant?: "page" | "panel"; /** 질문 입력칸에 글을 쓰는 중인지 ('신청 진행 중' 화면이 크기를 맞춘다) */ onTyping?: (on: boolean) => void }) {
  const page = variant === "page";
  const { flags, loading, profile } = useAuth();
  const aiLog = Boolean(profile?.consents.aiLog?.agreed);
  const messages = useMessages();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumable, setResumable] = useState(false);
  // 신청 기록이 바뀌면 내 신청을 다시 불러온다
  const [taskTick, setTaskTick] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);

  // 지도·혜택에서 넘어온 대상 — 부모가 필요한 도움을 말할 때까지 모델을 부르지 않는다
  const params = useLocalSearchParams<Record<string, string>>();
  const [topic, setTopic] = useState<BN.AgentTopic | null>(null);
  const [topicSent, setTopicSent] = useState(false);
  const paramKey = JSON.stringify(params);
  useEffect(() => {
    if (!page) return;
    const t = BN.readAgentTopic(new URLSearchParams(params as Record<string, string>).toString());
    if (t) {
      setTopic(t);
      setTopicSent(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramKey]);

  const { here, busy: locBusy, error: locError, enable, disable } = useCurrentLocation();
  const speech = useSpeechInput((text) => setInput(text));
  // 다른 화면으로 가면 듣기를 멈춘다 (보이지 않는 화면에서 마이크가 켜져 있지 않게)
  const stopSpeech = speech.stop;
  useFocusEffect(useCallback(() => () => stopSpeech(), [stopSpeech]));
  useEffect(() => {
    const t = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(t);
  }, [messages, busy]);

  if (loading) return null;
  if (!flags.agent) {
    return (
      <SafeAreaView style={st.fill}>
        <Text style={{ padding: 24, textAlign: "center", fontSize: 14, color: color.muted }}>아직 열리지 않은 기능이에요.</Text>
      </SafeAreaView>
    );
  }

  const used = AC.shotsUsed(messages);
  const attach = async (from: "camera" | "library" | "pdf") => {
    setMenu(false);
    setError(null);
    if (used >= AC.MAX_SHOTS) {
      setError(`사진·파일은 대화당 ${AC.MAX_SHOTS}개까지예요. '새 대화'로 이어서 물어봐 주세요.`);
      return;
    }
    try {
      const s = from === "pdf" ? await pickPdf() : await pickPhoto(from);
      if (s) setShot(s);
    } catch (e) {
      setError((e as Error).message || "첨부하지 못했어요");
    }
  };

  const run = async (start: AC.Msg[]) => {
    let history = start;
    setResumable(false);
    setBusy("생각하는 중…");
    let slow: ReturnType<typeof setTimeout> | null = null;
    const watch = (label: string) => {
      if (slow) clearTimeout(slow);
      slow = setTimeout(() => setBusy(`${label} — 자료가 많아 조금 걸리고 있어요`), 15_000);
    };
    watch("생각하는 중…");
    const turnId = uuid();
    try {
      for (let i = 0; i < AC.MAX_STEPS; i++) {
        let r: { append: AC.Msg[]; done: boolean; toolLabels: string[] };
        try {
          r = await api("/api/agent", { method: "POST", json: { contents: history, turnId, requestId: uuid() } });
        } catch (e) {
          if (!AC.isTimeout(e)) throw e;
          setBusy("답이 늦어 짧게 다시 물어보고 있어요…");
          watch("답이 늦어 짧게 다시 물어보고 있어요…");
          r = await api("/api/agent", { method: "POST", json: { contents: history, turnId, requestId: uuid(), retry: true } });
        }
        history = [...history, ...r.append];
        writeMessages(history);
        if (r.done) break;
        setBusy(`${r.toolLabels.join(", ")} 중…`);
        watch(`${r.toolLabels.join(", ")} 중…`);
      }
    } catch (e) {
      if (AC.isTimeout(e)) {
        setError("답이 늦어지고 있어요. 질문은 그대로 남아 있으니 '다시 시도'를 눌러 주세요.");
        setResumable(true);
      } else setError((e as Error).message);
    } finally {
      if (slow) clearTimeout(slow);
      setBusy(null);
    }
  };

  const send = async (text: string) => {
    if (speech.listening) speech.stop({ discard: true });
    const q = text.trim() || (shot ? "이 화면에서 다음에 뭘 하면 돼?" : "");
    if (!q || busy) return;
    setError(null);
    setInput("");
    // 대상 정보는 그 대상 대화의 첫 질문에만 싣는다
    const parts: AC.Part[] = [{ text: `${AC.contextLine(here, topic && !topicSent ? topic : null)}\n${q}` }];
    if (topic) setTopicSent(true);
    if (shot) parts.push({ inlineData: { mimeType: shot.mimeType, data: shot.data } });
    setShot(null);
    const history: AC.Msg[] = [...messages, { role: "user", parts }];
    writeMessages(history);
    await run(history);
  };
  const reset = () => {
    writeMessages([]);
    setError(null);
    setResumable(false);
  };

  const view = AC.buildView(messages);
  const err = error ?? locError ?? speech.error;

  const body = (
    <>
      {page && (
      <View style={st.bar}>
        <Text style={st.title}>AI 상담</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: Boolean(here) }} disabled={locBusy} onPress={() => (here ? disable() : void enable())} style={[st.barBtn, here ? { backgroundColor: color.ink } : st.barBtnLight, { maxWidth: "50%" }]}>
          <IconText icon="locate" size={14} gap={4} filled={Boolean(here)} tint={here ? "#fff" : color.sub} numberOfLines={1} textStyle={[st.barBtnText, here && { color: "#fff" }]}>
            {locBusy ? "위치 확인 중…" : here ? here.label : "현재 위치 사용"}
          </IconText>
        </Pressable>
        {messages.length > 0 && (
          <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={reset} style={[st.barBtn, st.barBtnLight]}>
            <Text style={st.barBtnText}>새 대화</Text>
          </Pressable>
        )}
      </View>
      )}

      <View style={{ flex: 1 }}>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingHorizontal: 16, paddingBottom: 16, paddingTop: 4 }} keyboardShouldPersistTaps="handled">
          {page && <TaskPanel refreshKey={messages.length + taskTick} />}
          {topic && !topicSent && (
            <View accessibilityLabel="대화할 대상" style={[st.card, { padding: 20, borderRadius: 22 }]}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                <View style={[st.icon, { backgroundColor: color.primarySoft }]}>
                  <Icon name="chat" size={18} tint={color.primaryDark} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, color: color.faint }}>
                    {topic.targetType === "benefit" ? "혜택" : "시설"} · {topic.action === "apply" ? "신청" : "자격 확인"}
                  </Text>
                  <Text style={{ fontSize: 17, fontWeight: "700", lineHeight: 23, color: color.ink }}>
                    {topic.name}
                    <Text style={{ fontWeight: "600", color: color.muted }}>에 대해 대화하기</Text>
                  </Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="대상 지우기" onPress={() => setTopic(null)} style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 18, color: color.faint }}>×</Text>
                </Pressable>
              </View>
              <Text style={{ marginTop: 12, fontSize: 14, lineHeight: 21, color: color.muted }}>어떤 도움이 필요하세요? 본인인증과 최종 제출은 부모님이 직접 하고, 나머지는 함께 준비해요.</Text>
              <View style={{ marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {AC.topicSuggestions(topic).map((q) => (
                  <Pressable key={q} accessibilityRole="button" disabled={Boolean(busy)} onPress={() => void send(q)} style={st.suggest}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: color.text }}>{q}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
          {!page && view.length === 0 && (
            <Text style={{ paddingVertical: 8, fontSize: 14, lineHeight: 21, color: color.muted }}>공식 사이트에서 모르는 항목이 있으면 항목 이름을 적어 물어보세요. 예: “신청인과 아동의 관계는 뭘 선택해야 해?”</Text>
          )}
          {page && view.length === 0 && !(topic && !topicSent) && (
            <View>
              <View style={[st.card, { padding: 20, borderRadius: 22 }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <View style={[st.icon, { backgroundColor: color.inset }]}>
                    <Icon name="chat" size={18} tint={color.muted} />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: color.ink }}>CareOS 상담</Text>
                    <Text style={{ fontSize: 12, color: color.faint }}>돌봄 찾기부터 혜택 신청까지</Text>
                  </View>
                </View>
                <Text style={{ marginTop: 16, fontSize: 22, fontWeight: "700", lineHeight: 30, letterSpacing: -0.6, color: color.ink }}>
                  필요한 도움을 말하면{"\n"}
                  <Text style={{ color: color.primaryDark }}>찾고, 확인하고, 신청까지</Text> 함께해요
                </Text>
                <Text style={{ marginTop: 8, fontSize: 14, lineHeight: 21, color: color.muted }}>어린이집·돌봄, 받을 수 있는 혜택, 신청 방법과 서류까지 물어보세요. 말로 해도 돼요.</Text>
              </View>
              <Text style={st.sect}>이렇게 물어보세요</Text>
              <View style={st.cardList}>
                {AC.SUGGESTIONS.map((s, i) => (
                  <Pressable key={s} accessibilityRole="button" onPress={() => void send(s)} style={[st.sugRow, i > 0 && { borderTopWidth: 1, borderTopColor: color.inset }]}>
                    <Text style={{ flex: 1, fontSize: 15, color: "#292524" }}>{s}</Text>
                    <Text style={{ color: "#d6d3d1" }}>›</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {view.map((v) =>
            v.kind === "apply" ? (
              <ApplyCardView key={v.key} card={v.apply!} />
            ) : v.kind === "record" ? (
              <RecordCardView key={v.key} card={v.record!} onChanged={() => setTaskTick((n) => n + 1)} onManage={page ? () => scroll.current?.scrollTo({ y: 0, animated: true }) : undefined} />
            ) : v.kind === "point" ? (
              <Text key={v.key} style={{ paddingHorizontal: 4, fontSize: 12, fontWeight: "600", color: color.primaryDark }}>
                아이사랑 화면에 ‘{v.text}’ 표시 <Text style={{ color: color.faint }}>(PC 확장 프로그램에서 테두리로 보여요)</Text>
              </Text>
            ) : v.kind === "isarang" ? (
              <IsarangGuideCard key={v.key} task={v.task!} facility={v.text || null} onCapture={() => void attach("library")} />
            ) : v.kind === "email" ? (
              <EmailCompose key={v.key} facility={v.text} subject={v.email!.subject} body={v.email!.body} />
            ) : v.kind === "links" ? (
              <ReviewLinksCard key={v.key} facility={v.text} address={v.address} links={v.links!} />
            ) : v.kind === "user" ? (
              <View key={v.key} style={{ alignItems: "flex-end", gap: 4 }}>
                {v.image &&
                  (v.image.mimeType.startsWith("image/") ? (
                    <Image accessibilityLabel="보낸 사진" source={{ uri: `data:${v.image.mimeType};base64,${v.image.data}` }} style={st.sent} resizeMode="contain" />
                  ) : (
                    <Text style={st.pdfTag}>PDF 문서</Text>
                  ))}
                {v.text ? (
                  <Text selectable style={st.userBubble}>
                    {v.text}
                  </Text>
                ) : null}
              </View>
            ) : v.kind === "tool" ? (
              <IconText key={v.key} icon="search" size={12} gap={4} tint={color.faint} style={{ paddingHorizontal: 4 }} textStyle={{ fontSize: 12, color: color.faint }}>
                {v.text}
              </IconText>
            ) : (
              <View key={v.key} style={bubble}>
                <Rich text={v.text} />
                <SourceChips text={v.text} />
              </View>
            ),
          )}

          {busy && (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 }}>
              <View style={[bubble, { paddingVertical: 10 }]}>
                <ActivityIndicator size="small" color={color.faint} />
              </View>
              <Text style={{ fontSize: 12, color: color.muted }}>{busy}</Text>
            </View>
          )}
          {err && <Text style={{ fontSize: 14, color: color.danger }}>{err}</Text>}
          {resumable && !busy && (
            <Pressable accessibilityRole="button" onPress={() => !busy && (setError(null), void run(messages))} style={st.retry}>
              <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>다시 시도</Text>
            </Pressable>
          )}
        </ScrollView>

        <View style={{ backgroundColor: color.surface }}>
          {shot && (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 16, paddingTop: 12 }}>
              {shot.preview ? (
                <Image accessibilityLabel="보낼 사진" source={{ uri: shot.preview }} style={{ width: 64, height: 64, borderRadius: 12 }} resizeMode="cover" />
              ) : (
                <View style={st.pdfThumb}>
                  <Icon name="file" tint={color.sub} />
                  <Text numberOfLines={1} style={{ fontSize: 10, color: color.sub }}>
                    {shot.name ?? "PDF 문서"}
                  </Text>
                </View>
              )}
              <Text style={{ flex: 1, fontSize: 11, lineHeight: 15, color: "#92400e" }}>
                주민등록번호·아이 이름 같은 개인정보가 보이면 ‘빼기’ 후 가려서 다시 올려 주세요. 답을 만들 때만 Google Gemini 로 보내고 서버에 저장하지 않아요.
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setShot(null)}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: color.muted }}>빼기</Text>
              </Pressable>
            </View>
          )}
          {menu && (
            <View style={st.menu}>
              {(
                [
                  ["camera", "사진 찍기", "카메라로 서류·화면 찍기", "camera"],
                  ["image", "사진·이미지", "JPG·PNG·WEBP", "library"],
                  ["file", "PDF 파일", "안내문·서류 (1MB 이하)", "pdf"],
                ] as const
              ).map(([icon, label, sub, k]) => (
                <Pressable key={k} accessibilityRole="button" onPress={() => void attach(k)} style={st.menuRow}>
                  <View style={[st.icon, { backgroundColor: color.inset }]}>
                    <Icon name={icon} tint={color.text} />
                  </View>
                  <View>
                    <Text style={{ fontSize: 14, fontWeight: "600", color: color.ink }}>{label}</Text>
                    <Text style={{ fontSize: 12, color: color.faint }}>{sub}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
          <View style={st.inputRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="사진·파일 첨부" accessibilityState={{ expanded: menu }} disabled={Boolean(busy)} onPress={() => setMenu((v) => !v)} style={[st.round, menu ? { backgroundColor: color.ink } : st.roundLight]}>
              <View style={{ transform: [{ rotate: menu ? "45deg" : "0deg" }] }}>
                <Icon name="plus" tint={menu ? "#fff" : color.sub} />
              </View>
            </Pressable>
            <View style={[st.field, speech.listening && { borderColor: color.ink }]}>
              {speech.listening ? (
                <Text numberOfLines={1} accessibilityLiveRegion="polite" style={{ flex: 1, fontSize: 15, color: color.muted }}>
                  ●●● {input || "듣고 있어요"}
                </Text>
              ) : (
                <TextInput
                  style={{ flex: 1, fontSize: 15, color: color.ink, paddingVertical: 0 }}
                  placeholder={page ? "예: 상도동에서 평일 7시~21시 만 3세" : "궁금한 점을 질문하세요"}
                  placeholderTextColor={color.faint}
                  value={input}
                  maxLength={500}
                  onChangeText={setInput}
                  editable={!busy}
                  onSubmitEditing={() => void send(input)}
                  onFocus={() => onTyping?.(true)}
                  onBlur={() => onTyping?.(false)}
                  returnKeyType="send"
                  accessibilityLabel="질문 입력"
                />
              )}
              {speech.supported && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={speech.listening ? "음성 입력 멈추기" : "음성으로 입력"}
                  disabled={Boolean(busy)}
                  onPress={() => (speech.listening ? speech.stop() : void speech.start(input))}
                  style={[st.mic, speech.listening && { backgroundColor: color.ink }]}
                >
                  <Icon name={speech.listening ? "stop" : "mic"} tint={speech.listening ? "#fff" : color.muted} />
                </Pressable>
              )}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="보내기" disabled={Boolean(busy) || (!input.trim() && !shot)} onPress={() => void send(input)} style={[st.round, { backgroundColor: Boolean(busy) || (!input.trim() && !shot) ? "#d6d3d1" : color.primary }]}>
              <Icon name="send" tint="#fff" weight={2.2} />
            </Pressable>
          </View>
          <Text numberOfLines={page ? 3 : 2} style={st.foot}>
            {AC.chatFootnote({ speech: speech.supported, aiLog, speechBy: "휴대폰(Google·Apple)" })}
          </Text>
        </View>
      </View>
    </>
  );
  return page ? (
    <SafeAreaView style={st.fill} edges={["top"]}>
      {body}
    </SafeAreaView>
  ) : (
    <View style={st.fill}>{body}</View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.surface },
  bar: { height: 52, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16 },
  title: { flex: 1, fontSize: 24, fontWeight: "800", letterSpacing: -0.8, color: color.ink },
  barBtn: { height: 32, borderRadius: 999, paddingHorizontal: 12, justifyContent: "center" },
  barBtnLight: { backgroundColor: "#fff", ...shadow.card },
  barBtnText: { fontSize: 12, fontWeight: "600", color: color.sub },
  card: { backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  suggest: { height: 36, borderRadius: 999, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingHorizontal: 14, justifyContent: "center" },
  sect: { paddingHorizontal: 4, paddingTop: 20, paddingBottom: 10, fontSize: 13, fontWeight: "700", color: color.muted },
  cardList: { backgroundColor: color.card, borderRadius: radius.card, paddingHorizontal: 16, ...shadow.card },
  sugRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  userBubble: { maxWidth: "85%", borderRadius: 18, borderBottomRightRadius: 6, backgroundColor: color.primary, paddingHorizontal: 16, paddingVertical: 10, fontSize: 15, lineHeight: 23, color: "#fff", overflow: "hidden" },
  sent: { width: 200, height: 192, borderRadius: 16 },
  pdfTag: { borderRadius: 6, backgroundColor: "#e7e5e4", paddingHorizontal: 8, paddingVertical: 2, fontSize: 11, fontWeight: "700", color: color.sub, overflow: "hidden" },
  pdfThumb: { width: 112, height: 64, borderRadius: 12, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 8, ...shadow.card },
  retry: { alignSelf: "flex-start", borderRadius: 12, backgroundColor: color.ink, paddingHorizontal: 14, paddingVertical: 8 },
  menu: { position: "absolute", bottom: "100%", left: 12, width: 240, marginBottom: 8, borderRadius: 18, backgroundColor: "#fff", padding: 6, ...shadow.float, zIndex: 20 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  roundLight: { backgroundColor: "#fff", ...shadow.card },
  field: { flex: 1, height: 44, flexDirection: "row", alignItems: "center", borderRadius: 999, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingLeft: 16, paddingRight: 4 },
  mic: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  foot: { paddingHorizontal: 20, paddingBottom: 10, fontSize: 11, lineHeight: 15, color: color.faint },
});
