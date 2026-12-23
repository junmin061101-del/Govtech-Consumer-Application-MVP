// AI 상담 탭의 '내 신청' — 웹 components/TaskPanel 과 같은 상태 문구·행동(lib/taskView)·준비 체크리스트. 모델을 쓰지 않는다.
// 제출 버튼은 공식 사이트에서 부모가 누른다. 공식 사이트 안에서 함께 채우기(Agent Browser)는 실제 사이트 자동화 보류 중이라 공식 링크만 연다.
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../../lib/api";
import { openOfficial } from "../../lib/openOfficial";
import { color, radius, shadow } from "../../lib/theme";
import { applySites as AS, taskView as TV } from "../../shared";
import { Badge } from "../ResultList";

function PlanList({ taskId }: { taskId: string }) {
  const [plan, setPlan] = useState<TV.Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<{ plan: TV.Plan }>(`/api/agent/tasks/${taskId}/plan`)
      .then((r) => setPlan(r.plan))
      .catch((e: Error) => setErr(e.message));
  }, [taskId]);
  if (err) return <Text style={{ marginTop: 8, fontSize: 12, color: color.danger }}>{err}</Text>;
  if (!plan) return <Text style={{ marginTop: 8, fontSize: 12, color: color.muted }}>준비 체크리스트를 불러오는 중…</Text>;
  return (
    <View style={st.plan}>
      {plan.steps.map((s, i) => (
        <View key={i}>
          <Text style={{ fontSize: 12, fontWeight: "700", color: "#292524" }}>
            {i + 1}. {s.title}
            {s.by === "parent" && <Text style={{ fontWeight: "600", color: color.warn }}> · 부모님이 직접</Text>}
            {!s.fromSource && s.kind !== "SUBMIT" && s.kind !== "AUTH" && <Text style={{ fontWeight: "400", color: color.faint }}> (일반 안내)</Text>}
          </Text>
          {s.items.map((it, j) => (
            <Text key={j} style={{ paddingLeft: 12, fontSize: 12, lineHeight: 18, color: color.sub }}>
              {it}
            </Text>
          ))}
        </View>
      ))}
      <Text style={{ fontSize: 11, color: color.faint }}>{plan.notice}</Text>
    </View>
  );
}

/** refreshKey: 대화가 바뀌면(신청 준비·기록 카드 등) 다시 불러온다 */
export function TaskPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [tasks, setTasks] = useState<TV.Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ tasks: TV.Task[] }>("/api/agent/tasks")
      .then((r) => setTasks(r.tasks))
      .catch(() => setTasks([]));
  }, []);
  useEffect(load, [load, refreshKey]);

  const record = async (t: TV.Task, json: Record<string, unknown>) => {
    setBusy(t.id);
    setError(null);
    try {
      await api(`/api/agent/tasks/${t.id}/record`, { method: "PUT", json });
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const act = async (t: TV.Task, event: Record<string, unknown>) => {
    setBusy(t.id);
    setError(null);
    try {
      await api(`/api/agent/tasks/${t.id}/events`, { method: "POST", json: { event, stateVersion: t.stateVersion } });
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const shown = TV.shownTasks(tasks ?? []);
  if (!shown.length) return null;
  return (
    <View accessibilityLabel="내 신청" style={st.card}>
      <Text style={st.head}>내 신청</Text>
      <View style={{ gap: 12 }}>
        {shown.slice(0, 5).map((t) => {
          const l = TV.TASK_LABEL[t.machine.state] ?? TV.TASK_LABEL.PLAN;
          const s = t.machine.state;
          const buttons = [
            ...(t.target.officialUrl ? [{ label: AS.linkTitle(t.target.linkKind, t.siteLabel), on: () => openOfficial({ url: t.target.officialUrl, site: t.target.site, name: t.target.name, task: t.id }) }] : []),
            ...TV.taskActions(s).map((a) => ({ label: a.label, on: () => void act(t, a.event) })),
            ...(TV.hasPlan(s) ? [{ label: "준비 체크리스트", on: () => setOpenPlan((o) => (o === t.id ? null : t.id)) }] : []),
            ...(TV.canCancel(s) ? [{ label: "그만두기", on: () => void act(t, { type: "CANCEL" }) }] : []),
            // Agent 2.0: 공식 사이트에서 직접 신청한 뒤 부모가 기록 (공식 접수 확인 아님)
            ...(s === "HANDED_OFF" && !t.userReport ? [{ label: "신청을 마쳤어요", on: () => void record(t, { submitted: true }) }] : []),
            ...(t.userReport ? [{ label: "기록 지우기", on: () => void record(t, { submitted: false }) }] : []),
          ];
          return (
            <View key={t.id} style={st.item}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <Text style={st.name}>{t.target.name}</Text>
                <Badge tone={l.tone}>{l.step}</Badge>
              </View>
              <Text style={st.todo}>
                {l.todo}
                {s === "REVIEW" && t.machine.review?.invalidated ? " — 검토한 뒤 내용이 바뀌어 다시 확인이 필요해요" : ""}
                {s === "COMPLETED" && t.machine.evidence?.receiptNo ? ` · 접수번호 ${t.machine.evidence.receiptNo}` : ""}
              </Text>
              <View style={st.btns}>
                {buttons.map((b) => (
                  <Pressable key={b.label} accessibilityRole="button" disabled={busy === t.id} onPress={b.on} style={[st.btn, busy === t.id && { opacity: 0.4 }]}>
                    <Text style={st.btnText}>{b.label}</Text>
                  </Pressable>
                ))}
              </View>
              {TV.reportLine(t) && <Text style={st.report}>{TV.reportLine(t)}</Text>}
              {openPlan === t.id && <PlanList taskId={t.id} />}
            </View>
          );
        })}
      </View>
      {error && <Text style={{ marginTop: 8, paddingHorizontal: 4, fontSize: 12, color: color.danger }}>{error}</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 16, ...shadow.card },
  head: { paddingHorizontal: 4, paddingBottom: 8, fontSize: 13, fontWeight: "700", color: color.muted },
  item: { borderRadius: radius.inset, backgroundColor: color.inset, padding: 12 },
  name: { flex: 1, fontSize: 14, fontWeight: "700", lineHeight: 19, color: color.ink },
  todo: { marginTop: 4, fontSize: 12, lineHeight: 18, color: color.sub },
  report: { marginTop: 6, fontSize: 12, fontWeight: "600", color: color.primaryDark },
  btns: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  btn: { height: 32, borderRadius: 10, backgroundColor: color.inset, paddingHorizontal: 12, justifyContent: "center" },
  btnText: { fontSize: 12, fontWeight: "600", color: color.text },
  plan: { marginTop: 8, gap: 8, borderRadius: 12, backgroundColor: "#fff", padding: 12 },
});
