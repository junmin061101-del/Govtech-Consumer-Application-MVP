// 빈자리 알림 받기 — 웹 components/AlertSheet 와 같은 확인 시트·문구·규칙 (시설 알림 / 조건 알림은 행정동 단위, 계정당 3개·90일).
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { color, font, radius } from "../lib/theme";
import { Note, PrimaryButton, SecondaryButton } from "../ui";
import { Sheet } from "../ui/Sheet";
import { kinds as K, type types as T } from "../shared";
import { DongPicker } from "./DongPicker";

export type AlertDraft =
  | { type: "facility"; facilityId: string; facilityName: string }
  | { type: "condition"; center: { lat: number; lng: number } | null; day: T.Day; start: string; end: string; age: number | null; kinds: T.FacilityKind[]; fallbackDong: string | null };

const DAY: Record<T.Day, string> = { weekday: "평일", sat: "토요일", sun: "일요일" };

export function AlertSheet({ draft, onClose }: { draft: AlertDraft; onClose: () => void }) {
  const [dong, setDong] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // 조건 알림: 선호 위치 좌표 → 행정동 (서버 변환). 실패하면 관심 지역 첫 동
  useEffect(() => {
    if (draft.type !== "condition") return;
    const fallback = draft.fallbackDong ? [draft.fallbackDong] : [];
    if (!draft.center) return setDong(fallback);
    api<{ emdCode: string }>(`/api/regions/locate?lat=${draft.center.lat}&lng=${draft.center.lng}`)
      .then((r) => setDong([r.emdCode]))
      .catch(() => setDong(fallback));
  }, [draft]);

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const target =
        draft.type === "facility" ? draft : { type: "condition", emdCode: dong[0], day: draft.day, start: draft.start, end: draft.end, age: draft.age, kinds: draft.kinds };
      await api("/api/alerts", { method: "POST", json: { target } });
      setDone(true);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet onClose={onClose} label="빈자리 알림 받기">
      <View style={{ gap: 16, paddingHorizontal: 20, paddingBottom: 20, paddingTop: 8 }}>
        <Text style={st.h}>빈자리 알림 받기</Text>
        {done ? (
          <>
            <Text style={st.body}>
              등록했어요. 매일 공개자료의 정원·현원 변화를 확인해 자리가 생겼을 수 있으면 하루 한 번까지 알려 드려요. 알림은 90일 동안 받을 수 있고 언제든 해지할 수 있어요.
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <SecondaryButton
                  label="내 알림 보기"
                  onPress={() => {
                    onClose();
                    router.push("/me/alerts");
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="확인" onPress={onClose} />
              </View>
            </View>
          </>
        ) : (
          <>
            {draft.type === "facility" ? (
              <Text style={st.body}>
                <Text style={{ fontWeight: "700" }}>{draft.facilityName}</Text>에 자리가 생겼을 수 있으면 알려 드려요.
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={st.body}>
                  <Text style={{ fontWeight: "700" }}>
                    {DAY[draft.day]} {draft.start}~{draft.end}
                    {draft.age !== null ? ` · 만 ${draft.age}세` : ""}
                    {draft.kinds.length ? ` · ${draft.kinds.map((k) => K.KIND_META[k].label).join("·")}` : ""}
                  </Text>{" "}
                  조건에 맞는 시설에 자리가 생기면 알려 드려요.
                </Text>
                <Text style={{ fontSize: 12, color: color.muted }}>알림 받을 동</Text>
                <DongPicker value={dong} onChange={setDong} />
              </View>
            )}
            <Text style={st.inset}>
              계정당 3개까지 · 90일 동안 · 알림톡 수신 동의와 휴대폰 인증을 했다면 알림톡으로, 아니면 앱 알림함으로 보내요. 공개자료 기준이라 자리 여부는 시설에 꼭 확인해 주세요.
            </Text>
            {msg && <Note tone="err" text={msg} />}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <SecondaryButton label="취소" onPress={onClose} />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton label="알림 받기" busy={busy} disabled={busy || (draft.type === "condition" && dong.length === 0)} onPress={submit} />
              </View>
            </View>
          </>
        )}
      </View>
    </Sheet>
  );
}

const st = StyleSheet.create({
  h: { fontSize: font.heading, fontWeight: "700", color: color.ink },
  body: { fontSize: font.body, lineHeight: 21, color: color.text },
  inset: { backgroundColor: color.inset, borderRadius: radius.inset, padding: 12, fontSize: 12, lineHeight: 18, color: color.sub, overflow: "hidden" },
});
