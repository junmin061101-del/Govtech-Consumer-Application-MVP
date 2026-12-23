// 혜택 탭 — 웹 app/benefits/page.tsx 와 같은 /api/benefits·판정·순서·문구:
// 요약(신청 가능·확인 필요·신규) → 판정에 쓴 정보·선택 정보 입력 → 한 번에 답하기 → 필터 → 혜택 목록(더 보기) → 자세히·자격 2단계 → AI 상담.
// 최종 자격은 담당 기관 판정. 1회성 답은 앱 메모리에만(저장 안 함).
import SIGUNGU from "@careos/data/regions/sigungu-kr.json";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Icon, IconText } from "../../ui/icons";
import { useAuth } from "../../auth/AuthProvider";
import { toAgent } from "../../components/HomeBenefits";
import { api } from "../../lib/api";
import { useOnceAnswers, writeOnceAnswers } from "../../lib/onceAnswers";
import { openOfficial } from "../../lib/openOfficial";
import { openWeb } from "../../lib/openWeb";
import { color, font, radius, shadow } from "../../lib/theme";
import { Chip, PrimaryButton } from "../../ui";
import { PageShell } from "../../ui/PageShell";
import { Select } from "../../ui/Select";
import { Sheet } from "../../ui/Sheet";
import { applySites as AS, benefits as B, profile as PR, regions as RG } from "../../shared";

const PAGE = 30;
const SG = SIGUNGU as Record<string, string>;
const regionName = RG.sigunguShortName(SG);
const SIGUNGU_OPTIONS = RG.sidoGroups(SG).flatMap((g) => g.list.map((s) => ({ value: s.code, label: `${g.sido} ${s.name}` })));

const FILTERS: { id: B.BenefitFilter; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "ELIGIBLE", label: "신청 가능" },
  { id: "CHECK", label: "확인 필요" },
  { id: "NEW", label: "신규" },
  { id: "NOT_MATCHED", label: "맞지 않음" },
];
const ONCE_QUESTION: Record<(typeof B.ONCE_FIELDS)[number], string> = {
  childcare: "아이가 어린이집·유치원에 다니나요?",
  insured: "부모님 중 고용보험에 가입된 분이 있나요?",
  citizen: "아이가 대한민국 국적인가요?",
};
const actionOf = (b: B.BenefitItem) => (b.status === "ELIGIBLE" ? "apply" : "check");

export default function BenefitsTab() {
  const { profile: member, loading } = useAuth();
  const answers = useOnceAnswers();
  const [data, setData] = useState<B.BenefitsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<B.BenefitFilter>("ALL");
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    setError(null);
    return api<B.BenefitsResponse>("/api/benefits", { headers: B.onceAnswersHeaders(answers) })
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [answers]);
  const answer = (k: keyof B.OnceAnswers, v: boolean | undefined) => {
    const next = { ...answers, [k]: v };
    if (v === undefined) delete next[k];
    writeOnceAnswers(next);
  };
  useEffect(() => {
    if (member) void load();
  }, [member, load]);

  const list = useMemo(() => {
    const items = data?.items ?? [];
    if (filter === "ELIGIBLE") return items.filter((i) => i.status === "ELIGIBLE");
    if (filter === "CHECK") return items.filter((i) => i.status === "CHECK");
    if (filter === "NEW") return items.filter((i) => i.isNew);
    if (filter === "NOT_MATCHED") return data?.notMatched ?? [];
    return items;
  }, [data, filter]);

  if (loading || !member) {
    return (
      <PageShell title="혜택">
        <Text style={st.muted}>불러오는 중…</Text>
      </PageShell>
    );
  }
  const pick = (f: B.BenefitFilter) => {
    setFilter(f);
    setShown(PAGE);
  };
  const p = data?.profile;
  const missing = p ? [p.household === null && "가구 상황", p.income === "UNKNOWN" && "소득 구간", p.pregnant === null && "임신 여부"].filter(Boolean) : [];

  return (
    <PageShell
      title="혜택"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load().finally(() => setRefreshing(false));
      }}
    >
      <Text style={[st.muted, { paddingHorizontal: 4 }]}>우리 가족 정보로 고른 공공 혜택이에요. 최종 자격은 담당 기관이 정해요.</Text>

      {/* 상단 요약 */}
      <View accessibilityLabel="혜택 요약" style={[st.card, st.summary]}>
        {(
          [
            ["ELIGIBLE", "신청 가능", data?.counts.eligible, color.primaryDark],
            ["CHECK", "확인 필요", data?.counts.check, color.ink],
            ["NEW", "신규 혜택", data?.counts.new, color.ink],
          ] as const
        ).map(([id, label, n, tone], i) => (
          <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: filter === id }} onPress={() => pick(id)} style={[st.sumCell, i > 0 && st.sumLine]}>
            <Text style={[st.sumNum, { color: tone }]}>{n ?? "–"}</Text>
            <Text style={[st.sumLabel, filter === id && { color: color.ink }]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {/* 판정에 쓴 정보 + 선택 정보 입력 */}
      <Pressable accessibilityRole="button" onPress={() => setEditing(true)} style={[st.card, st.used]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.usedMain}>
            {data ? data.used.regionCodes.map(regionName).join("·") || "지역 미설정" : "…"}
            <Text style={{ color: color.faint, fontWeight: "600" }}> · </Text>
            {member.children.length ? data?.used.childMonths.map(PR.ageText).join(", ") : "아이 정보 없음"}
          </Text>
          <Text numberOfLines={1} style={st.usedSub}>
            {missing.length ? `${missing.join("·")}을 알려 주면 '확인 필요'가 줄어요` : "선택 정보까지 반영했어요 · 눌러서 수정"}
          </Text>
        </View>
        <Text style={st.usedAct}>{missing.length ? "정보 입력" : "수정"}</Text>
        <Text style={{ color: "#d6d3d1" }}>›</Text>
      </Pressable>

      <OnceQuestions data={data} answers={answers} onAnswer={answer} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel="혜택 필터" contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
        {FILTERS.map((f) => (
          <Chip key={f.id} sm label={f.label} on={filter === f.id} onPress={() => pick(f.id)} />
        ))}
      </ScrollView>

      {error && (
        <View style={[st.card, { padding: 16 }]}>
          <Text style={{ fontSize: 14, color: color.sub }}>
            {error}{" "}
            <Text onPress={() => void load()} style={{ fontWeight: "600", color: color.primaryDark }}>
              다시 시도
            </Text>
          </Text>
        </View>
      )}

      {data && list.length === 0 && (
        <View style={[st.card, { padding: 24 }]}>
          <Text style={[st.muted, { textAlign: "center" }]}>{data.items.length === 0 ? "아직 불러온 혜택이 없어요. 공공 혜택은 매일 새벽에 새로 모아요." : "이 조건에 맞는 혜택이 없어요."}</Text>
        </View>
      )}

      {list.length > 0 && (
        <>
          <View style={st.sect}>
            <Text style={st.sectText}>
              {FILTERS.find((f) => f.id === filter)?.label} {list.length}건
            </Text>
            {data?.asOf && <Text style={[st.sectText, { fontWeight: "500" }]}>{data.asOf.slice(5, 10).replace("-", ".")} 기준</Text>}
          </View>
          <View style={st.cardList}>
            {list.slice(0, shown).map((b, i) => (
              <BenefitRow key={b.id} b={b} first={i === 0} onOpen={() => setOpenId(b.id)} />
            ))}
          </View>
          {shown < list.length && (
            <Pressable accessibilityRole="button" onPress={() => setShown((n) => n + PAGE)} style={st.more}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: color.sub }}>더 보기 ({list.length - shown}건)</Text>
            </Pressable>
          )}
        </>
      )}

      {editing && p && (
        <ProfileSheet
          initial={p}
          defaultRegion={data?.used.regionCodes ?? []}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
        />
      )}
      {openId && <DetailSheet id={openId} answers={answers} onClose={() => setOpenId(null)} />}
    </PageShell>
  );
}

/** 여러 혜택이 같이 기다리는 가족 사실은 한 번만 묻는다 */
function OnceQuestions({ data, answers, onAnswer }: { data: B.BenefitsResponse | null; answers: B.OnceAnswers; onAnswer: (k: keyof B.OnceAnswers, v: boolean | undefined) => void }) {
  const waiting = new Map((data?.familyQuestions ?? []).map((q) => [q.field, q.count]));
  const fields = B.ONCE_FIELDS.filter((k) => waiting.has(k) || typeof answers[k] === "boolean");
  const profileAsks = (data?.familyQuestions ?? []).filter((q) => !(B.ONCE_FIELDS as readonly string[]).includes(q.field));
  if (!fields.length && !profileAsks.length) return null;
  return (
    <View accessibilityLabel="한 번에 답하기" style={[st.card, { padding: 16 }]}>
      <Text style={{ fontSize: 14, fontWeight: "700", color: color.ink }}>한 번 답하면 여러 혜택이 함께 판정돼요</Text>
      <Text style={{ marginTop: 2, fontSize: 12, color: color.muted }}>답은 이 화면에서만 쓰고 저장하지 않아요. 앱을 닫으면 지워져요.</Text>
      {fields.map((k) => (
        <View key={k} style={{ marginTop: 12 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: "#292524" }}>
            {ONCE_QUESTION[k]}
            {waiting.get(k) ? <Text style={{ fontWeight: "500", color: color.faint }}> · 혜택 {waiting.get(k)}개</Text> : null}
          </Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
            {(
              [
                [true, "예"],
                [false, "아니오"],
                [undefined, "모름"],
              ] as const
            ).map(([v, label]) => (
              <Chip key={label} sm label={label} on={answers[k] === v} onPress={() => onAnswer(k, v)} />
            ))}
          </View>
        </View>
      ))}
      {profileAsks.length > 0 && (
        <Text style={{ marginTop: 12, fontSize: 12, color: color.muted }}>
          위 &apos;정보 입력&apos;에서 {profileAsks.map((q) => `${B.FAMILY_FIELD_LABEL[q.field]}(${q.count})`).join(" · ")}를 알려 주면 더 판정돼요.
        </Text>
      )}
    </View>
  );
}

function Badge({ tone, label }: { tone: "ok" | "warn" | "plain"; label: string }) {
  const bg = tone === "ok" ? color.primarySoft : tone === "warn" ? color.warnSoft : color.inset;
  const fg = tone === "ok" ? color.primaryDark : tone === "warn" ? color.warn : color.sub;
  return <Text style={[st.badge, { backgroundColor: bg, color: fg }]}>{label}</Text>;
}
function StatusBadges({ b }: { b: B.BenefitItem }) {
  return (
    <View style={{ flexDirection: "row", gap: 4 }}>
      {b.isNew && <Badge tone="plain" label="신규" />}
      <Badge tone={b.status === "ELIGIBLE" ? "ok" : "warn"} label={b.status === "ELIGIBLE" ? "신청 가능" : b.status === "INELIGIBLE" ? "맞지 않음" : "확인 필요"} />
    </View>
  );
}

function BenefitRow({ b, first, onOpen }: { b: B.BenefitItem; first: boolean; onOpen: () => void }) {
  return (
    <View style={[{ paddingVertical: 16 }, !first && { borderTopWidth: 1, borderTopColor: color.inset }]}>
      <Pressable accessibilityRole="button" onPress={onOpen}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <Text style={st.bName}>{b.name}</Text>
          <StatusBadges b={b} />
        </View>
        <Text style={st.bMeta}>
          {b.agency} · {B.SCOPE_LABEL[b.scope]} · {B.SOURCE_LABEL[b.source]}
        </Text>
        <Text numberOfLines={2} style={st.bSummary}>
          {b.summary}
        </Text>
        {b.status === "INELIGIBLE" && b.notMet?.length ? (
          <Text style={[st.bNote, { color: color.muted }]}>원문 조건과 맞지 않아요: {b.notMet.join(" · ")}</Text>
        ) : (
          b.checks.length > 0 && <Text style={[st.bNote, { color: color.warn }]}>확인할 것: {b.checks.join(" · ")}</Text>
        )}
        {b.status === "CHECK" && b.checkCause && <Text style={{ marginTop: 4, fontSize: 12, color: color.muted }}>{B.CHECK_CAUSE_LABEL[b.checkCause]}</Text>}
      </Pressable>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => toAgent({ targetType: "benefit", targetId: b.id, name: b.name, action: actionOf(b) })}
          style={[st.smallBtn, { backgroundColor: b.status === "ELIGIBLE" ? color.primary : color.ink }]}
        >
          <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>{b.status === "ELIGIBLE" ? "AI와 함께 신청하기" : "AI로 자격 확인하기"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onOpen} style={[st.smallBtn, { backgroundColor: color.inset }]}>
          <Text style={{ color: color.text, fontSize: 13, fontWeight: "600" }}>자세히</Text>
        </Pressable>
      </View>
    </View>
  );
}

function DetailSheet({ id, answers, onClose }: { id: string; answers: B.OnceAnswers; onClose: () => void }) {
  const [d, setD] = useState<B.BenefitDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ benefit: B.BenefitDetail }>(`/api/benefits/${encodeURIComponent(id)}`, { headers: B.onceAnswersHeaders(answers) })
      .then((r) => setD(r.benefit))
      .catch((e: Error) => setError(e.message));
  }, [id, answers]);
  const ymd = d?.asOf && /^\d{8}$/.test(d.asOf) ? `${d.asOf.slice(0, 4)}.${d.asOf.slice(4, 6)}.${d.asOf.slice(6)}` : "";

  return (
    <Sheet onClose={onClose} label="혜택 자세히">
      <View style={st.sheetHead}>
        <Text style={st.sheetTitle}>{d?.name ?? "불러오는 중…"}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} style={st.close}>
          <Icon name="close" tint={color.muted} />
        </Pressable>
      </View>
      <View style={{ gap: 12, paddingHorizontal: 20, paddingBottom: 20 }}>
        {error && <Text style={{ fontSize: 14, color: color.sub }}>{error}</Text>}
        {d && (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <StatusBadges b={d} />
              <Text style={{ fontSize: 12, color: color.muted }}>
                {d.agency} · {B.SCOPE_LABEL[d.scope]}
              </Text>
            </View>
            {d.eligibility && !d.eligibility.noRules ? (
              <EligibilityCard e={d.eligibility} />
            ) : (
              d.checks.length > 0 && <Text style={st.checkBox}>확인할 것: {d.checks.join(" · ")}</Text>
            )}
            {(
              [
                ["지원 대상", d.target],
                ["선정 기준", d.criteria],
                ["지원 내용", d.content],
                ["신청 방법", d.howToApply],
              ] as const
            )
              .filter(([, v]) => v?.trim())
              .map(([k, v]) => (
                <View key={k}>
                  <Text style={st.secH}>{k}</Text>
                  <Text selectable style={st.secBody}>
                    {v}
                  </Text>
                </View>
              ))}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {d.sourceUrl ? (
                <Pressable accessibilityRole="link" onPress={() => openWeb(d.sourceUrl)} style={[st.smallBtn, { backgroundColor: color.inset }]}>
                  <IconText icon="link" tint={color.text} textStyle={{ fontSize: 13, fontWeight: "600", color: color.text }}>
                    {B.SOURCE_LABEL[d.source]} 원문
                  </IconText>
                </Pressable>
              ) : null}
              {d.onlineUrl && d.onlineUrl !== d.sourceUrl ? (
                <Pressable accessibilityRole="link" onPress={() => {
                    onClose();
                    openOfficial({ url: d.onlineUrl!, name: d.name });
                  }} style={[st.smallBtn, { backgroundColor: color.inset }]}>
                  <IconText icon="link" tint={color.text} textStyle={{ fontSize: 13, fontWeight: "600", color: color.text }}>
                    {AS.isHomeUrl(d.onlineUrl) ? "기관 누리집 열기" : "온라인 신청 페이지"}
                  </IconText>
                </Pressable>
              ) : null}
            </View>
            <Text style={{ paddingHorizontal: 4, fontSize: 12, color: color.faint }}>
              {ymd ? `원문 ${ymd} 기준 · ` : ""}
              {d.notice}
            </Text>
            <PrimaryButton
              label={d.status === "ELIGIBLE" ? "AI와 함께 신청하기" : "AI로 자격 확인하기"}
              onPress={() => {
                onClose();
                toAgent({ targetType: "benefit", targetId: d.id, name: d.name, action: actionOf(d) });
              }}
            />
          </>
        )}
      </View>
    </Sheet>
  );
}

const COND_MARK = { MET: ["✓", color.primaryDark], NOT_MET: ["✕", color.danger], UNKNOWN: ["?", color.warn] } as const;
const VERDICT_TEXT = {
  ELIGIBLE: ["원문 조건에 맞아 보여요", color.primarySoft, "#065f46"],
  INELIGIBLE: ["원문 조건에 맞지 않는 항목이 있어요", "#fef2f2", "#b91c1c"],
  NEEDS_CONFIRMATION: ["확인이 더 필요해요", color.warnSoft, "#92400e"],
} as const;

/** 자격 판별 2단계(원문 조건별) — 1차 판단일 뿐, 최종 자격은 기관 */
function EligibilityCard({ e }: { e: NonNullable<B.BenefitDetail["eligibility"]> }) {
  const [text, bg, fg] = VERDICT_TEXT[e.verdict];
  return (
    <View accessibilityLabel="자격 조건 확인" style={[st.inset, { gap: 8, paddingHorizontal: 16, paddingVertical: 12 }]}>
      <Text style={{ marginHorizontal: -4, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13, fontWeight: "700", backgroundColor: bg, color: fg, overflow: "hidden" }}>{text}</Text>
      {e.conditions.map((c, i) => {
        const [mark, tone] = COND_MARK[c.status];
        return (
          <View key={i}>
            <Text style={{ fontSize: 13 }}>
              <Text style={{ fontWeight: "700", color: tone }}>{mark} </Text>
              <Text style={{ fontWeight: "600", color: "#292524" }}>{c.label}</Text>
            </Text>
            <Text style={{ paddingLeft: 18, fontSize: 12, color: color.muted }}>원문: {c.evidence}</Text>
          </View>
        );
      })}
      {e.questions.length > 0 && <Text style={st.eNote}>확인할 것: {e.questions.join(" / ")}</Text>}
      {e.requiredDocs.length > 0 && (
        <Text style={st.eNote}>
          <Text style={{ fontWeight: "600", color: color.text }}>준비 서류</Text> {e.requiredDocs.join(" · ")}
        </Text>
      )}
      <Text style={st.eNote}>
        <Text style={{ fontWeight: "600", color: color.text }}>신청</Text> {e.channel.note}
      </Text>
    </View>
  );
}

function ProfileSheet({ initial, defaultRegion, onClose, onSaved }: { initial: B.BenefitProfile; defaultRegion: string[]; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<B.BenefitProfile>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<B.BenefitProfile>) => setDraft((d) => ({ ...d, ...patch }));
  const toggleHousehold = (id: B.HouseholdId) => {
    const cur = draft.household ?? [];
    set({ household: cur.includes(id) ? cur.filter((h) => h !== id) : [...cur, id] });
  };
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const interestLabel = defaultRegion.length && !initial.regionCode ? defaultRegion.map(regionName).join("·") : "관심 동네";

  return (
    <Sheet onClose={onClose} label="혜택 판별 정보">
      <View style={st.sheetHead}>
        <View style={{ flex: 1 }}>
          <Text style={st.sheetTitle}>우리 가족 상황</Text>
          <Text style={{ marginTop: 4, fontSize: 13, color: color.muted }}>모두 선택 사항이에요. 알려 준 만큼 더 정확하게 골라 드려요.</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} style={st.close}>
          <Icon name="close" tint={color.muted} />
        </Pressable>
      </View>
      <View style={{ gap: 20, paddingHorizontal: 20, paddingBottom: 16, paddingTop: 12 }}>
        <View>
          <Text style={st.pH}>사는 곳</Text>
          <Select
            label="사는 시군구"
            value={draft.regionCode ?? ""}
            options={[{ value: "", label: `${interestLabel} 기준 (관심 동네)` }, ...SIGUNGU_OPTIONS]}
            onChange={(v) => set({ regionCode: v || null })}
          />
          <Text style={{ marginTop: 6, fontSize: 12, color: color.faint }}>지자체 혜택은 주민등록 주소 기준이에요.</Text>
        </View>
        <View>
          <Text style={st.pH}>임신 중이신가요?</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(
              [
                [true, "네"],
                [false, "아니요"],
              ] as const
            ).map(([v, label]) => (
              <Chip key={label} sm label={label} on={draft.pregnant === v} onPress={() => set({ pregnant: draft.pregnant === v ? null : v })} />
            ))}
          </View>
        </View>
        <View>
          <Text style={st.pH}>해당하는 가구 상황 (여러 개)</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {B.HOUSEHOLD_OPTIONS.map((h) => (
              <Chip key={h.id} sm label={h.label} on={!!draft.household?.includes(h.id)} onPress={() => toggleHousehold(h.id)} />
            ))}
            <Chip sm label="해당 없음" on={draft.household?.length === 0} onPress={() => set({ household: draft.household?.length === 0 ? null : [] })} />
          </View>
        </View>
        <View>
          <Text style={st.pH}>가구 소득 (기준 중위소득 대비)</Text>
          <Select label="소득 구간" value={draft.income} options={B.INCOME_OPTIONS.map((o) => ({ value: o.id, label: o.label }))} onChange={(v) => set({ income: v as B.BenefitProfile["income"] })} />
        </View>
        <Text style={[st.inset, { paddingHorizontal: 16, paddingVertical: 12, fontSize: 12, lineHeight: 18, color: color.muted }]}>
          이 정보는 암호화해 저장하고 혜택을 고르는 데만 써요. 다른 회원이나 구청에는 보이지 않아요. 아이 나이는 내 정보에서 바꿀 수 있어요.
        </Text>
        {error && <Text style={{ fontSize: 13, color: color.danger }}>{error}</Text>}
        <PrimaryButton label="저장하고 다시 고르기" busy={busy} disabled={busy} onPress={() => run(() => api("/api/me/benefit-profile", { method: "PUT", json: draft }))} />
        {initial.updatedAt && (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => run(() => api("/api/me/benefit-profile", { method: "DELETE" }))} style={{ height: 40, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: color.muted }}>입력한 정보 지우기</Text>
          </Pressable>
        )}
      </View>
    </Sheet>
  );
}

const st = StyleSheet.create({
  muted: { fontSize: font.body, color: color.muted },
  card: { backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  summary: { flexDirection: "row", paddingVertical: 16 },
  sumCell: { flex: 1, alignItems: "center", gap: 2, paddingHorizontal: 8 },
  sumLine: { borderLeftWidth: 1, borderLeftColor: color.inset },
  sumNum: { fontSize: 24, fontWeight: "800", letterSpacing: -0.7 },
  sumLabel: { fontSize: 12, fontWeight: "600", color: color.muted },
  used: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  usedMain: { fontSize: 15, fontWeight: "700", color: color.ink },
  usedSub: { marginTop: 2, fontSize: 13, color: color.muted },
  usedAct: { fontSize: 13, fontWeight: "600", color: color.primaryDark },
  sect: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 4, paddingTop: 20, paddingBottom: 10 },
  sectText: { fontSize: 13, fontWeight: "700", color: color.muted },
  cardList: { backgroundColor: color.card, borderRadius: radius.card, paddingHorizontal: 16, ...shadow.card },
  more: { height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  badge: { height: 22, lineHeight: 22, borderRadius: radius.badge, paddingHorizontal: 8, fontSize: font.badge, fontWeight: "700", overflow: "hidden" },
  bName: { flex: 1, fontSize: 15, fontWeight: "700", lineHeight: 20, color: color.ink },
  bMeta: { marginTop: 4, fontSize: 12, color: color.muted },
  bSummary: { marginTop: 6, fontSize: 13, lineHeight: 20, color: color.sub },
  bNote: { marginTop: 6, fontSize: 12, fontWeight: "600" },
  smallBtn: { height: 36, borderRadius: 12, paddingHorizontal: 14, justifyContent: "center" },
  sheetHead: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
  sheetTitle: { flex: 1, fontSize: 19, fontWeight: "800", letterSpacing: -0.4, color: color.ink },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  checkBox: { borderRadius: radius.inset, backgroundColor: color.warnSoft, paddingHorizontal: 16, paddingVertical: 12, fontSize: 13, fontWeight: "600", color: "#92400e", overflow: "hidden" },
  secH: { paddingHorizontal: 4, paddingBottom: 6, fontSize: 13, fontWeight: "700", color: color.muted },
  secBody: { borderRadius: radius.inset, backgroundColor: color.inset, paddingHorizontal: 16, paddingVertical: 12, fontSize: 14, lineHeight: 21, color: "#292524", overflow: "hidden" },
  inset: { borderRadius: radius.inset, backgroundColor: color.inset, overflow: "hidden" },
  eNote: { fontSize: 12, lineHeight: 18, color: color.sub },
  pH: { paddingBottom: 8, fontSize: 14, fontWeight: "700", color: color.ink },
});
