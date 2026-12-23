// AI 상담 카드 — 웹 IsarangGuideCard·EmailCompose·후기 링크 카드와 같은 내용·문구·규칙.
// 아이사랑 로그인·간편인증·신청은 부모가 직접. 메일은 부모가 고치고 직접 '보내기'를 눌러야 보낸다 (빈칸은 기기에서만 채움).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { IconText } from "../../ui/icons";
import { api } from "../../lib/api";
import { openWeb } from "../../lib/openWeb";
import { color, radius, shadow } from "../../lib/theme";
import { CheckRow } from "../../ui";
import { isarang as IS, mailDraft as MD, type agentChat as AC } from "../../shared";
import { BlogPosts } from "../BlogPosts";

export const bubble = { maxWidth: "92%", borderRadius: 18, borderBottomLeftRadius: 6, backgroundColor: "#fff", paddingHorizontal: 16, paddingVertical: 12, ...shadow.card } as const;

export function IsarangGuideCard({ task, facility, onCapture }: { task: string; facility: string | null; onCapture: () => void }) {
  const g = IS.isarangGuide(task, facility);
  const [done, setDone] = useState<boolean[]>([]);
  if (!g) return null;
  return (
    <View style={[bubble, { gap: 12 }]}>
      <IconText icon="compass" tint={color.primaryDark} textStyle={st.h}>
        아이사랑 같이 하기 · {g.title}
      </IconText>
      <View style={st.row}>
        {g.links.map((l) => (
          <Pressable key={l.url} accessibilityRole="link" onPress={() => openWeb(l.url)} style={[st.pill, { backgroundColor: color.ink }]}>
            <Text style={[st.pillText, { color: "#fff" }]}>{l.label} ↗</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ gap: 4 }}>
        {g.steps.map((s, i) => (
          <CheckRow key={s} checked={Boolean(done[i])} onToggle={() => setDone((d) => Object.assign([...d], { [i]: !d[i] }))}>
            <Text style={[{ fontSize: 12, lineHeight: 17, color: color.text }, done[i] && { color: color.faint, textDecorationLine: "line-through" }]}>
              {i + 1}. {s}
            </Text>
          </CheckRow>
        ))}
      </View>
      <View style={st.row}>
        <Pressable accessibilityRole="button" onPress={onCapture} style={st.pill}>
          <IconText icon="camera" size={14} gap={4} textStyle={st.pillText}>
            막히면 화면 보내기
          </IconText>
        </Pressable>
      </View>
      <Text style={st.fine}>
        로그인·간편인증·신청은 아이사랑에서 직접 해 주세요. CareOS 는 아이디·비밀번호를 받지 않아요. 메뉴 이름은 아이사랑 사정에 따라 바뀔 수 있어요. 막히면 헬프데스크 {g.helpdesk}.
      </Text>
    </View>
  );
}

export function ReviewLinksCard({ facility, address, links }: { facility: string; address?: string; links: AC.ReviewLinkView[] }) {
  return (
    <View style={[bubble, { gap: 8 }]}>
      <Text style={st.h}>{facility} 후기·평판</Text>
      <View style={st.row}>
        {links.map((l) => (
          <Pressable key={l.url} accessibilityRole="link" onPress={() => openWeb(l.url)} style={st.pill}>
            <Text style={st.pillText}>{l.label} ↗</Text>
          </Pressable>
        ))}
      </View>
      {/* 블로그 글은 누를 때 화면에만 불러온다 (AI 대화 기록에 넣지 않는다) */}
      <BlogPosts name={facility} address={address} />
    </View>
  );
}

export function EmailCompose({ facility, subject: s0, body: b0 }: { facility: string; subject: string; body: string }) {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState(s0);
  const [body, setBody] = useState(b0);
  const [mode, setMode] = useState<"pick" | "naver">("pick");
  const [naverId, setNaverId] = useState("");
  const [appPw, setAppPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // 받는 주소는 이 기기에 시설별로 기억한다
  useEffect(() => {
    AsyncStorage.getItem(MD.mailToKey(facility)).then((v) => v && setTo(v), () => {});
  }, [facility]);
  const blanks = MD.mailBlanks(subject + body);
  const toOk = MD.isEmail(to);
  const mail = { to: to.trim(), subject, body };
  const ready = MD.mailReady(mail);
  const remember = () => void AsyncStorage.setItem(MD.mailToKey(facility), to.trim()).catch(() => {});

  const sendNaver = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/mail/naver", { method: "POST", json: { naverId, appPassword: appPw, ...mail } });
      remember();
      setMsg({ ok: true, text: `네이버 메일로 ${mail.to} 에 보냈어요.` });
      setAppPw("");
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (msg?.ok) return <Text style={[bubble, { backgroundColor: color.primarySoft, fontSize: 13, fontWeight: "600", color: "#065f46" }]}>{msg.text}</Text>;
  return (
    <View style={[bubble, { gap: 10 }]}>
      <IconText icon="mail" tint={color.muted} textStyle={st.h}>
        {facility} 에 보낼 메일 (초안)
      </IconText>
      <Field label="받는 사람 (어린이집 이메일)" value={to} onChange={setTo} placeholder="예: daycare@example.com" keyboardType="email-address" />
      <Field label="제목" value={subject} onChange={setSubject} max={200} />
      <Field label="본문" value={body} onChange={setBody} max={5000} multiline />
      {blanks.length > 0 && <Text style={st.warn}>빈칸을 채워 주세요: {blanks.join(", ")} (이 내용은 AI 에게 보내지 않아요)</Text>}
      {!toOk && to ? <Text style={st.warn}>이메일 주소를 확인해 주세요.</Text> : null}
      {mode === "pick" && (
        <View style={{ gap: 6 }}>
          <Text style={st.fine}>보낼 방법을 고르면, 한 번 더 확인한 뒤 보내요.</Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Pressable accessibilityRole="button" disabled style={[st.choice, { opacity: 0.4 }]}>
              <Text style={st.choiceText}>Gmail (준비 중)</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={!ready || busy} onPress={() => setMode("naver")} style={[st.choice, { borderColor: "#03c75a" }, (!ready || busy) && { opacity: 0.4 }]}>
              <Text style={[st.choiceText, { color: "#03a94e" }]}>네이버 메일</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!ready}
              onPress={() => {
                remember();
                void Linking.openURL(MD.mailtoUrl(mail));
              }}
              style={[st.choice, !ready && { opacity: 0.4 }]}
            >
              <Text style={st.choiceText}>메일 앱</Text>
            </Pressable>
          </View>
        </View>
      )}
      {mode === "naver" && (
        <View style={st.naver}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: "#292524" }}>네이버 메일로 {mail.to} 에게 보낼까요?</Text>
          <Field label="" value={naverId} onChange={setNaverId} placeholder="네이버 아이디" autoComplete="username" />
          <Field label="" value={appPw} onChange={setAppPw} placeholder="네이버 애플리케이션 비밀번호" secure autoComplete="current-password" />
          <Text style={st.fine}>
            네이버 메일 환경설정에서 ‘POP3/SMTP 사용’을 켜고, 네이버 내정보 &gt; 보안 설정 &gt; 2단계 인증 &gt; 애플리케이션 비밀번호를 만들어 넣어 주세요. 이 비밀번호는 이번 한 번 보내는 데만 쓰고 저장하지 않아요.
          </Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Pressable accessibilityRole="button" onPress={() => setMode("pick")} style={st.choice}>
              <Text style={st.choiceText}>취소</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy || !naverId || !appPw} onPress={sendNaver} style={[st.choice, { backgroundColor: "#03c75a", borderColor: "#03c75a" }, (busy || !naverId || !appPw) && { opacity: 0.4 }]}>
              <Text style={[st.choiceText, { color: "#fff" }]}>{busy ? "보내는 중…" : "보내기"}</Text>
            </Pressable>
          </View>
        </View>
      )}
      {msg && !msg.ok && <Text style={{ fontSize: 11, color: color.danger }}>{msg.text}</Text>}
    </View>
  );
}

function Field(p: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; max?: number; multiline?: boolean; secure?: boolean; keyboardType?: "email-address"; autoComplete?: "username" | "current-password" }) {
  return (
    <View>
      {p.label ? <Text style={{ fontSize: 11, color: color.muted }}>{p.label}</Text> : null}
      <TextInput
        value={p.value}
        onChangeText={p.onChange}
        placeholder={p.placeholder}
        placeholderTextColor={color.faint}
        maxLength={p.max}
        multiline={p.multiline}
        secureTextEntry={p.secure}
        keyboardType={p.keyboardType}
        autoComplete={p.autoComplete}
        autoCapitalize="none"
        accessibilityLabel={p.label || p.placeholder}
        style={[st.input, p.multiline && { height: 160, textAlignVertical: "top" }]}
      />
    </View>
  );
}

const st = StyleSheet.create({
  h: { fontSize: 13, fontWeight: "700", color: color.ink },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: { height: 32, borderRadius: 999, backgroundColor: color.inset, paddingHorizontal: 12, justifyContent: "center" },
  pillText: { fontSize: 12, fontWeight: "600", color: "#292524" },
  fine: { fontSize: 11, lineHeight: 15, color: color.muted },
  warn: { fontSize: 11, color: color.warn },
  input: { borderRadius: 12, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: color.ink },
  choice: { flex: 1, height: 34, borderRadius: 999, borderWidth: 1, borderColor: "#d6d3d1", alignItems: "center", justifyContent: "center" },
  choiceText: { fontSize: 12, fontWeight: "600", color: color.text },
  naver: { gap: 8, borderRadius: radius.inset, backgroundColor: color.inset, padding: 12 },
});
