// Agent 2.0 코파일럿 카드 (예시 UI STEP 2·4) — 서버 도구 결과(show_apply_link·record_application)로만 그린다.
// 신청 준비: 준비 항목 + '공식 신청 페이지 ›' → 허용된 사이트는 '신청 진행 중' 화면(공식 사이트 + 상담), 아니면 공식 브라우저.
// 신청 기록: 부모가 확인한 신청 완료(공식 접수 확인 아님) · 신청일 기록 · 결과 확인 알림 설정 · 내 신청에서 관리.
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Icon, IconText } from "../../ui/icons";
import { api } from "../../lib/api";
import { openOfficial } from "../../lib/openOfficial";
import { color, radius } from "../../lib/theme";
import { Select } from "../../ui/Select";
import { applySites as AS } from "../../shared";
import { bubble } from "./Cards";

const MARK = { ok: "checkCircle", check: "circle", info: "file" } as const;

/** 공식 신청 페이지 열기: AI 상담 안 '신청 진행 중' 화면 (서버가 브라우저로 정한 사이트만 예외) */
export function openApply(card: AS.ApplyCard) {
  openOfficial({ url: card.official_url, site: card.site, name: card.target.name, task: card.task_id, embeddable: card.embeddable });
}

export function ApplyCardView({ card }: { card: AS.ApplyCard }) {
  return (
    <View style={[bubble, { gap: 10 }]}>
      <View style={st.box}>
        <Text style={st.boxTitle}>신청 준비</Text>
        {card.prep.map((p) => (
          <IconText key={p.label} icon={MARK[p.status]} size={18} gap={8} tint={p.status === "ok" ? color.primaryDark : color.muted} textStyle={st.item}>
            {p.label}
          </IconText>
        ))}
        {card.official_url ? (
          <Pressable accessibilityRole="link" accessibilityHint={card.embeddable ? "AI 상담 안에서 공식 사이트와 상담을 함께 열어요" : "공식 사이트를 브라우저로 열어요"} onPress={() => openApply(card)} style={st.link}>
            <Icon name="globe" tint={color.primaryDark} />
            <View style={{ flex: 1 }}>
              <Text style={st.linkTitle}>{AS.linkTitle(card.link_kind ?? "apply", card.site_label)}</Text>
              <Text style={st.linkSub}>
                {card.site_label}
                {card.embeddable ? " · 상담과 함께 열려요" : " · 브라우저로 열려요"}
              </Text>
            </View>
            <Icon name="chevronRight" size={18} />
          </Pressable>
        ) : (
          <Text style={st.linkSub}>바로 여는 신청 주소가 없어요. {card.how ? "아래 방법으로 신청해 주세요." : "담당 기관에 문의해 주세요."}</Text>
        )}
        {AS.linkHint(card.link_kind) ? <Text style={st.linkSub}>{AS.linkHint(card.link_kind)}</Text> : null}
        {card.how ? <Text style={st.linkSub}>신청 방법: {card.how}</Text> : null}
      </View>
      <Text style={st.fine}>로그인·입력·본인인증·제출은 공식 사이트에서 직접 해 주세요. CareOS 는 공식 사이트 화면을 보거나 입력하지 않아요.</Text>
    </View>
  );
}

const today = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

export function RecordCardView({ card, onManage, onChanged }: { card: AS.RecordCard; onManage?: () => void; onChanged?: () => void }) {
  const [appliedOn, setAppliedOn] = useState(card.applied_on);
  const [followUpOn, setFollowUpOn] = useState(card.follow_up_on);
  const [msg, setMsg] = useState<string | null>(null);
  const put = async (json: Record<string, unknown>) => {
    setMsg(null);
    try {
      const r = await api<{ task: { userReport: { appliedOn: string | null } | null; followUp: { on: string } | null } }>(`/api/agent/tasks/${card.task_id}/record`, { method: "PUT", json });
      setAppliedOn(r.task.userReport?.appliedOn ?? null);
      setFollowUpOn(r.task.followUp?.on ?? null);
      onChanged?.();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const base = appliedOn ?? today();
  const dayOptions = Array.from({ length: 8 }, (_, i) => AS.addDays(today(), -i)).map((d, i) => ({ value: d, label: i === 0 ? `오늘 (${d.slice(5).replace("-", ".")})` : `${i}일 전 (${d.slice(5).replace("-", ".")})` }));
  const followOptions = [
    ...AS.FOLLOW_UP_DAYS.map((n) => ({ value: AS.addDays(base, n) < today() ? AS.addDays(today(), n) : AS.addDays(base, n), label: `${n}일 뒤` })),
    ...(followUpOn ? [{ value: "", label: "알림 끄기" }] : []),
  ];
  return (
    <View style={[bubble, { gap: 10 }]}>
      <View style={st.box}>
        <IconText icon="clipboard" size={20} gap={8} tint={color.primaryDark} textStyle={st.boxTitle}>
          {card.name}
        </IconText>
        <Text style={st.linkSub}>{card.verified ? "공식 접수가 확인됐어요" : "사용자가 신청 완료를 확인함 · 공식 접수는 아직 확인 전"}</Text>
        <View style={st.sep} />
        <View style={st.actRow}>
          <IconText icon="calendar" size={18} gap={8} style={{ flex: 1 }} textStyle={st.actLabel}>
            신청일 기록
          </IconText>
          <Select label="신청일" value={appliedOn ?? ""} placeholder="날짜 고르기" options={dayOptions} onChange={(v) => void put({ appliedOn: v })} style={st.select} />
        </View>
        <View style={st.actRow}>
          <IconText icon="bell" size={18} gap={8} style={{ flex: 1 }} textStyle={st.actLabel}>
            결과 확인 알림 설정
          </IconText>
          <Select
            label="결과 확인 알림"
            value={followUpOn ?? ""}
            placeholder="알림 받을 날"
            options={followOptions.some((o) => o.value === followUpOn) || !followUpOn ? followOptions : [{ value: followUpOn, label: followUpOn }, ...followOptions]}
            onChange={(v) => void put({ followUpOn: v || null })}
            style={st.select}
          />
        </View>
        <Pressable accessibilityRole="button" onPress={() => (onManage ? onManage() : router.push("/agent"))} style={st.actRow}>
          <IconText icon="list" size={18} gap={8} style={{ flex: 1 }} textStyle={st.actLabel}>
            내 신청에서 관리
          </IconText>
          <Text style={{ color: color.faint }}>›</Text>
        </Pressable>
        {followUpOn && <Text style={st.fine}>{followUpOn.slice(5).replace("-", ".")}에 알림함(앱 알림을 켰다면 푸시)으로 결과 확인을 알려 드려요.</Text>}
        {msg && <Text style={{ fontSize: 12, color: color.danger }}>{msg}</Text>}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  box: { gap: 8, borderRadius: radius.inset, borderWidth: 1, borderColor: color.line, padding: 14 },
  boxTitle: { fontSize: 15, fontWeight: "700", color: color.ink },
  item: { fontSize: 14, color: color.text },
  link: { marginTop: 4, flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: color.inset, paddingTop: 10 },
  linkTitle: { fontSize: 15, fontWeight: "700", color: color.ink },
  linkSub: { fontSize: 12, color: color.muted },
  fine: { fontSize: 11, lineHeight: 15, color: color.faint },
  sep: { height: 1, backgroundColor: color.inset },
  actRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 },
  actLabel: { fontSize: 14, color: color.text },
  select: { height: 36, minWidth: 128 },
});
