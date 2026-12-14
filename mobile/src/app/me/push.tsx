// 내 정보 > 앱 알림 (앱에만 있는 설정): 이 기기로 푸시 받기 + 종류별 켜기·끄기. 알림은 꺼도 앱 알림함에는 그대로 남는다.
import { useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { Card } from "../../components/me/sections";
import { api } from "../../lib/api";
import { disablePushOnDevice, enablePushOnDevice } from "../../lib/push";
import { color } from "../../lib/theme";
import { Note } from "../../ui";
import { PageShell } from "../../ui/PageShell";
import { pushKinds as PK } from "../../shared";

export default function MePush() {
  const [prefs, setPrefs] = useState<PK.PushPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "err" | "plain" } | null>(null);
  useEffect(() => {
    api<{ prefs: PK.PushPrefs }>("/api/me/push")
      .then((r) => setPrefs(r.prefs))
      .catch((e: Error) => setMsg({ text: e.message, tone: "err" }));
  }, []);

  const save = async (next: PK.PushPrefs) => {
    setBusy(true);
    setMsg(null);
    try {
      if (next.enabled && !prefs?.enabled) {
        const r = await enablePushOnDevice();
        if (!r.ok) {
          setMsg({ text: r.reason, tone: "err" });
          return;
        }
      }
      if (!next.enabled && prefs?.enabled) await disablePushOnDevice();
      setPrefs((await api<{ prefs: PK.PushPrefs }>("/api/me/push", { method: "PUT", json: next })).prefs);
    } catch (e) {
      setMsg({ text: (e as Error).message, tone: "err" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title="앱 알림" back>
      {!prefs ? (
        <Text style={{ color: color.muted }}>불러오는 중…</Text>
      ) : (
        <>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: color.ink }}>이 휴대폰으로 알림 받기</Text>
                <Text style={{ marginTop: 2, fontSize: 12, lineHeight: 18, color: color.muted }}>알림을 꺼도 앱 알림함에는 그대로 남아요. 알림톡에 동의하고 번호를 인증했다면 알림톡이 먼저 가요.</Text>
              </View>
              <Switch accessibilityLabel="이 휴대폰으로 알림 받기" value={prefs.enabled} disabled={busy} onValueChange={(v) => void save({ ...prefs, enabled: v })} trackColor={{ true: color.primary }} />
            </View>
          </Card>
          <Card title="받을 알림">
            {PK.PUSH_KINDS.map((k) => (
              <View key={k.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, opacity: prefs.enabled ? 1 : 0.5 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: color.ink }}>{k.label}</Text>
                  <Text style={{ fontSize: 12, color: color.muted }}>{k.sub}</Text>
                </View>
                <Switch
                  accessibilityLabel={k.label}
                  value={prefs.kinds[k.id]}
                  disabled={busy || !prefs.enabled}
                  onValueChange={(v) => void save({ ...prefs, kinds: { ...prefs.kinds, [k.id]: v } })}
                  trackColor={{ true: color.primary }}
                />
              </View>
            ))}
          </Card>
          <Text style={{ paddingHorizontal: 8, fontSize: 12, lineHeight: 18, color: color.faint }}>
            알림을 보내려고 이 휴대폰의 알림 주소(기기 토큰)를 저장해요. 로그아웃하면 이 휴대폰의 주소를 지우고, 탈퇴하면 모두 지워요.
          </Text>
          {msg && <Note text={msg.text} tone={msg.tone} />}
        </>
      )}
    </PageShell>
  );
}
