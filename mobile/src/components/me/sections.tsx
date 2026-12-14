// 내 정보 하위 화면 — 웹 components/me/sections 와 같은 내용·문구·API: 프로필 설정 · 빈자리 알림 · 알림함 · 탈퇴 · 약관·동의.
import { router } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { api } from "../../lib/api";
import { openWeb } from "../../lib/openWeb";
import { color, radius, shadow } from "../../lib/theme";
import { CheckRow, PrimaryButton, SecondaryButton } from "../../ui";
import { childAges as CA, profile as P } from "../../shared";
import { ChildAgesInput } from "../ChildAgesInput";
import { DongPicker } from "../DongPicker";
import { PhoneVerify } from "../PhoneVerify";

interface AlertItem {
  id: string;
  target: { type: "facility"; facilityName: string } | { type: "condition"; emdCode: string; day: string; start: string; end: string; age: number | null };
  expires_at: string;
}
interface Notice {
  id: string;
  kind: string;
  title: string;
  body: string;
  actions?: { id: string; label: string }[];
  answered: string | null;
  read_at: string | null;
  created_at: string;
  link?: string;
}
const DAY: Record<string, string> = { weekday: "평일", sat: "토요일", sun: "일요일" };
const daysLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={st.card}>
      {title && <Text style={st.cardTitle}>{title}</Text>}
      {children}
    </View>
  );
}
const Small = ({ children, tone }: { children: ReactNode; tone?: string }) => <Text style={{ fontSize: 12, lineHeight: 18, color: tone ?? color.muted }}>{children}</Text>;
const Label = ({ children }: { children: ReactNode }) => <Text style={{ fontSize: 12, fontWeight: "600", color: color.sub }}>{children}</Text>;

export function ProfileForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const { profile } = useAuth();
  const p = profile!;
  const [children, setChildren] = useState<CA.ChildDraft[]>(p.children.map((c) => CA.fromMonths(P.currentMonths(c))));
  const [dongs, setDongs] = useState<string[]>(p.interestDongs);
  const [notify, setNotify] = useState(p.consents.notify.agreed);
  const [aiLog, setAiLog] = useState(Boolean(p.consents.aiLog?.agreed));
  const [newPhone, setNewPhone] = useState(false);
  const [changingPhone, setChangingPhone] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/me", { method: "PUT", json: { children: children.map((c) => ({ months: CA.toMonths(c) })), interestDongs: dongs, usePhone: newPhone, notify, aiLog } });
      await onSaved();
      setMsg("저장했어요");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const removePhone = () =>
    Alert.alert("인증한 휴대폰 번호를 지울까요?", "알림톡 수신도 함께 꺼져요.", [
      { text: "취소", style: "cancel" },
      {
        text: "지우기",
        style: "destructive",
        onPress: async () => {
          try {
            await api("/api/me", { method: "PUT", json: { removePhone: true } });
            await onSaved();
          } catch (e) {
            setMsg((e as Error).message);
          }
        },
      },
    ]);

  return (
    <Card title="프로필 설정">
      <View style={{ gap: 4 }}>
        <Label>아이 연령</Label>
        <Small>지금: {p.children.map((c) => P.ageText(P.currentMonths(c))).join(", ")} · 지도 검색에 첫째 나이가 자동으로 채워져요</Small>
        <ChildAgesInput value={children} onChange={setChildren} />
      </View>
      <View style={{ gap: 4 }}>
        <Label>관심 지역 (1~{P.MAX_INTEREST_DONGS}개)</Label>
        <DongPicker value={dongs} onChange={setDongs} max={P.MAX_INTEREST_DONGS} />
      </View>
      <View style={{ gap: 8 }}>
        <Label>휴대폰 번호 (알림톡용)</Label>
        {p.phone && !changingPhone ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 14, color: color.ink }}>{p.phone}</Text>
            <SecondaryButton label="변경" onPress={() => setChangingPhone(true)} />
            <SecondaryButton label="삭제" onPress={removePhone} />
          </View>
        ) : (
          <PhoneVerify onVerified={() => setNewPhone(true)} />
        )}
        <CheckRow checked={notify} onToggle={() => setNotify((v) => !v)}>
          <Text style={{ fontSize: 14, color: color.ink }}>빈자리 알림을 알림톡으로 받기 (선택)</Text>
        </CheckRow>
        <Small>동의하지 않았거나 인증한 번호가 없으면 앱 알림함으로 받아요.</Small>
      </View>
      <View style={{ gap: 4 }}>
        <CheckRow checked={aiLog} onToggle={() => setAiLog((v) => !v)}>
          <Text style={{ fontSize: 14, color: color.ink }}>AI 상담 대화 내용 수집·이용 동의 (선택)</Text>
        </CheckRow>
        <Small>
          동의하면 AI 상담의 질문·답변이 개인정보(전화번호·이름·상세 주소 등)를 자동으로 가린 뒤 90일 동안 보관되고, 서비스 개선과 관할 구청의 돌봄 정책 참고에 쓰여요. 동의를 끄면 지금까지 저장된 대화도 바로 지워요. 동의하지 않아도 AI 상담은 그대로 쓸 수 있고, 이때는 누구인지 알 수 없는 통계(동네·시간대·주제)만 남아요.
        </Small>
      </View>
      {msg && <Small tone={color.sub}>{msg}</Small>}
      <PrimaryButton label="저장" busy={busy} disabled={busy} onPress={save} />
    </Card>
  );
}

export function Alerts({ regionsLabel }: { regionsLabel: (code: string) => string }) {
  const [alerts, setAlerts] = useState<AlertItem[] | null>(null);
  const [max, setMax] = useState(3);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ alerts: AlertItem[]; max: number }>("/api/alerts")
      .then((r) => {
        setAlerts(r.alerts);
        setMax(r.max);
      })
      .catch((e: Error) => setMsg(e.message));
  }, []);
  useEffect(load, [load]);
  const act = async (id: string, method: "DELETE" | "PATCH") => {
    try {
      await api(`/api/alerts/${id}`, { method });
      load();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <Card title={`빈자리 알림 (${alerts?.length ?? 0}/${max})`}>
      {!alerts ? (
        <Small>불러오는 중…</Small>
      ) : alerts.length === 0 ? (
        <Small>받고 있는 알림이 없어요. 시설 카드나 결과 없음 화면에서 등록할 수 있어요.</Small>
      ) : (
        alerts.map((a) => {
          const left = daysLeft(a.expires_at);
          return (
            <View key={a.id} style={st.item}>
              <Text style={{ fontSize: 14, fontWeight: "500", color: color.ink }}>
                {a.target.type === "facility"
                  ? a.target.facilityName
                  : `${regionsLabel(a.target.emdCode)} · ${DAY[a.target.day]} ${a.target.start}~${a.target.end}${a.target.age !== null ? ` · 만 ${a.target.age}세` : ""}`}
              </Text>
              <Small tone={left <= 7 ? color.warn : color.muted}>{left}일 남음</Small>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                <SecondaryButton label="90일 연장" onPress={() => void act(a.id, "PATCH")} />
                <SecondaryButton label="해지" onPress={() => void act(a.id, "DELETE")} />
              </View>
            </View>
          );
        })
      )}
      {msg && <Small tone={color.danger}>{msg}</Small>}
    </Card>
  );
}

export function Inbox() {
  const [items, setItems] = useState<Notice[] | null>(null);
  const load = useCallback(() => {
    api<{ notifications: Notice[] }>("/api/notifications")
      .then((r) => setItems(r.notifications))
      .catch(() => setItems([]));
  }, []);
  useEffect(load, [load]);
  const answer = async (id: string, response: string) => {
    await api(`/api/notifications/${id}`, { method: "POST", json: { response } }).catch(() => {});
    load();
  };
  return (
    <Card title="알림함">
      {!items ? (
        <Small>불러오는 중…</Small>
      ) : items.length === 0 ? (
        <Small>아직 받은 알림이 없어요.</Small>
      ) : (
        items.map((n) => (
          <View key={n.id} style={st.item}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: color.ink }}>{n.title}</Text>
            <Text style={{ marginTop: 2, fontSize: 14, color: color.text }}>{n.body}</Text>
            <Small tone={color.faint}>{new Date(n.created_at).toLocaleString("ko-KR")}</Small>
            {n.actions && (
              <View style={{ marginTop: 8, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {n.answered ? (
                  <Small tone={color.primaryDark}>응답: {n.actions.find((a) => a.id === n.answered)?.label}</Small>
                ) : (
                  n.actions.map((a) => <SecondaryButton key={a.id} label={a.label} onPress={() => void answer(n.id, a.id)} />)
                )}
              </View>
            )}
          </View>
        ))
      )}
    </Card>
  );
}

export function Withdraw() {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const withdraw = async () => {
    setBusy(true);
    try {
      await api("/api/me", { method: "DELETE" });
      // 서버가 Auth 계정까지 지웠으니 이 기기의 로그인 상태·메모리도 비운다
      await signOut().catch(() => {});
      router.replace("/login");
    } catch (e) {
      Alert.alert("탈퇴하지 못했어요", (e as Error).message);
      setBusy(false);
    }
  };
  return (
    <View style={{ paddingBottom: 32, alignItems: "center" }}>
      {!open ? (
        <Text accessibilityRole="button" onPress={() => setOpen(true)} style={{ fontSize: 12, color: color.faint, textDecorationLine: "underline" }}>
          회원 탈퇴
        </Text>
      ) : (
        <View style={{ alignSelf: "stretch" }}>
          <Card title="정말 탈퇴할까요?">
            <Text style={{ fontSize: 14, lineHeight: 21, color: color.text }}>
              프로필·휴대폰 번호·빈자리 알림·알림함·신청 요약·내 게시글이 <Text style={{ fontWeight: "700" }}>바로 삭제</Text>되고 되돌릴 수 없어요. 통계 기록은 회원과의 연결이 끊긴 상태로만 남아요.
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <SecondaryButton label="취소" onPress={() => setOpen(false)} />
              </View>
              <Pressable accessibilityRole="button" disabled={busy} onPress={withdraw} style={[st.danger, busy && { opacity: 0.5 }]}>
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#fff" }}>탈퇴하기</Text>
              </Pressable>
            </View>
          </Card>
        </View>
      )}
    </View>
  );
}

export function Consents({ profile }: { profile: P.ProfileView }) {
  const link = (path: string) => (
    <Text accessibilityRole="link" onPress={() => void openWeb(path)} style={{ textDecorationLine: "underline" }}>
      보기
    </Text>
  );
  return (
    <Card title="약관·동의">
      <Text style={st.li}>
        이용약관 동의 ({profile.consents.terms.version}) · {link("/terms")}
      </Text>
      <Text style={st.li}>
        개인정보 수집·이용 동의 ({profile.consents.privacy.version}) · {link("/privacy")}
      </Text>
      <Text style={st.li}>알림톡 수신: {profile.consents.notify.agreed ? "동의" : "미동의"}</Text>
      <Text style={st.li}>AI 상담 대화 내용 수집: {profile.consents.aiLog?.agreed ? "동의" : "미동의"}</Text>
    </Card>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 20, gap: 12, ...shadow.card },
  cardTitle: { fontSize: 15, fontWeight: "700", color: color.ink },
  item: { borderRadius: radius.inset, backgroundColor: color.inset, padding: 16 },
  danger: { flex: 1, height: 46, borderRadius: 14, backgroundColor: color.danger, alignItems: "center", justifyContent: "center" },
  li: { fontSize: 14, lineHeight: 22, color: color.text },
});
