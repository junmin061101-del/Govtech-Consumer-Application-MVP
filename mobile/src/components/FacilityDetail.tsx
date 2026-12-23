// 시설 상세 — 웹 components/ResultPanel 의 FacilityDetail 과 같은 순서·문구:
// 요약 헤더(빈자리·요청 시간대·알림) → 시설 정보 표(더보기) → 이렇게 신청해요(단계·서류) → AI와 함께 신청·공식 신청·전화·홈페이지·길찾기 → 후기·평판 → 리뷰.
import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon, IconText } from "../ui/icons";
import { openWeb } from "../lib/openWeb";
import { color, font, radius, shadow } from "../lib/theme";
import { PrimaryButton, SecondaryButton } from "../ui";
import { facilityFacts as FF, kinds as K, reviewLinks as RL, type types as T } from "../shared";
import { BlogPosts } from "./BlogPosts";
import { toAgent } from "./HomeBenefits";
import { Badge, CompareToggle, StatusBadge, type CompareState } from "./ResultList";
import { Reviews } from "./Reviews";

const BASIC = ["kind", "features", "capacity", "hours", "ages"];

export function FacilityDetail({ match, age, onClose, onAlert, compare }: { match: T.Match; age: number | null; onClose: () => void; onAlert: (() => void) | null; compare?: CompareState }) {
  const [more, setMore] = useState(false);
  const { facility: f, hours } = match;
  const meta = K.KIND_META[f.kind];
  const dial = f.phone.replace(/[^0-9+]/g, "");
  const guide = FF.applySteps(f);
  const links = [
    ...(dial ? [{ label: "전화 문의", sub: f.phone, icon: "phone" as const, open: () => Linking.openURL(`tel:${dial}`) }] : []),
    ...(f.homepage ? [{ label: "시설 홈페이지", sub: null, icon: "home" as const, open: () => openWeb(f.homepage) }] : []),
    { label: "길찾기", sub: "카카오맵", icon: "route" as const, open: () => openWeb(`https://map.kakao.com/link/to/${encodeURIComponent(f.name)},${f.lat},${f.lng}`) },
  ];

  return (
    <View style={{ padding: 16, gap: 12 }}>
      {/* 요약 헤더 카드 */}
      <View style={[st.card, { borderRadius: 22 }]}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={st.badges}>
              <Text style={[st.kind, { backgroundColor: meta.color }]}>{meta.label}</Text>
              {f.kind === "daycare" && f.type ? <Badge>{f.type}</Badge> : null}
              <StatusBadge facility={f} />
            </View>
            <Text style={st.name}>{f.name}</Text>
            <Text selectable style={st.addr}>
              {f.address.replace("서울특별시 ", "")}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <CompareToggle id={f.id} compare={compare} />
            <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={onClose} style={st.close}>
              <Icon name="close" tint={color.muted} />
            </Pressable>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
          <View style={st.stat}>
            <Text style={st.statLabel}>빈자리{f.vacancy !== null ? "(추정)" : ""}</Text>
            {f.vacancy !== null ? (
              <>
                <Text style={st.vacancy}>
                  {f.vacancy}
                  <Text style={{ fontSize: 15, fontWeight: "700" }}>명</Text>
                </Text>
                <Text style={st.statSub}>
                  정원 {f.capacity} · 현원 {f.enrolled}
                </Text>
              </>
            ) : (
              <>
                <Text style={{ fontSize: 17, fontWeight: "700", color: color.text }}>정보 없음</Text>
                <Text style={st.statSub}>시설에 직접 문의</Text>
              </>
            )}
          </View>
          <View style={st.stat}>
            <Text style={st.statLabel}>요청 시간대</Text>
            {hours.confidence === "needs-check" ? (
              <IconText icon="alert" gap={4} tint={color.warn} textStyle={[st.hours, { color: color.warn }]}>
                {hours.label}
              </IconText>
            ) : (
              <Text style={st.hours}>{hours.label}</Text>
            )}
            <Text style={st.statSub}>{age !== null ? `만 ${age}세 이용 가능` : `대상 만 ${meta.ages[0]}~${meta.ages[1]}세`}</Text>
          </View>
        </View>
        {onAlert && (
          <View style={{ marginTop: 12 }}>
            <SecondaryButton icon="bell" label="이 시설 빈자리 알림 받기" onPress={onAlert} />
          </View>
        )}
      </View>

      {/* 정보·운영시간 표 */}
      <View style={st.card}>
        <Text style={st.h3}>시설 정보</Text>
        <View style={st.facts}>
          {FF.facts(match)
            .filter((x) => more || BASIC.includes(x.key))
            .map((x, i) => (
              <View key={x.key} style={[st.fact, i > 0 && { borderTopWidth: 1, borderTopColor: "#fff" }]}>
                <Text style={st.factLabel}>{x.label}</Text>
                <Text selectable style={st.factValue}>
                  {x.value}
                </Text>
              </View>
            ))}
        </View>
        <Pressable accessibilityRole="button" onPress={() => setMore((v) => !v)} style={{ paddingVertical: 6, marginTop: 8 }}>
          <Text style={{ textAlign: "center", fontSize: 13, fontWeight: "600", color: color.muted }}>{more ? "정보 접기 ▴" : "정보 더보기 ▾"}</Text>
        </Pressable>
        <Text style={st.fine}>
          {f.vacancy !== null
            ? `빈자리는 정원과 현원 차이로 계산한 추정치예요(기준일 ${f.asOf || "-"}). 연령별 정원·대기 순번에 따라 실제 입소는 다를 수 있으니 신청 전 시설에 확인해 주세요.`
            : "이 시설은 정원·빈자리 공개 정보가 없어요. 이용 가능 여부와 운영 시간은 시설에 확인해 주세요."}
          {f.kind === "localcenter" ? " 지역아동센터는 이용 대상 기준이 있을 수 있어 시설에 먼저 문의해 주세요." : ""}
          {f.source === "childcare-sheet" ? " 이 시설은 월 1회 공개 자료라 현원이 최근과 다를 수 있고, 연령별 반·입소대기 정보는 아직 없어요." : ""}
        </Text>
      </View>

      {/* 단계별 신청 가이드 */}
      <View style={st.card}>
        <Text style={[st.h3, { marginBottom: 16 }]}>이렇게 신청해요</Text>
        <View style={{ gap: 16 }}>
          {guide.steps.map((step, i) => (
            <View key={step} style={{ flexDirection: "row", gap: 12 }}>
              {i < guide.steps.length - 1 && <View style={st.stepLine} />}
              <View style={st.stepNum}>
                <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>{i + 1}</Text>
              </View>
              <Text style={st.stepText}>{step}</Text>
            </View>
          ))}
        </View>
        <View style={st.docs}>
          <Text style={{ marginBottom: 8, fontSize: 13, fontWeight: "700", color: color.text }}>준비 서류</Text>
          {guide.docs.map((d) => (
            <Text key={d} style={{ fontSize: 13, color: color.sub, marginBottom: 4 }}>
              · {d}
            </Text>
          ))}
        </View>
      </View>

      {/* AI 와 함께 신청 + 공식 링크 */}
      <View style={{ gap: 8 }}>
        <PrimaryButton label="AI와 함께 신청하기" onPress={() => toAgent({ targetType: "facility", targetId: f.id, name: f.name, action: "apply" })} />
        {meta.apply && <SecondaryButton label={meta.apply.label} onPress={() => openWeb(meta.apply!.url)} />}
        <View style={st.cardList}>
          {links.map((l, i) => (
            <Pressable key={l.label} accessibilityRole="link" onPress={l.open} style={[st.link, i < links.length - 1 && { borderBottomWidth: 1, borderBottomColor: color.inset }]}>
              <View style={st.linkIcon}>
                <Icon name={l.icon} tint={color.sub} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "600", color: color.ink }}>{l.label}</Text>
                {l.sub && <Text style={{ fontSize: 12, color: color.faint }}>{l.sub}</Text>}
              </View>
              <Text style={{ color: "#d6d3d1", fontSize: 16 }}>›</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* 후기·평판 */}
      <View style={[st.card, { gap: 10 }]}>
        <Text style={st.h3}>후기·평판</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {RL.reviewLinks(f).map((l) => (
            <Pressable key={l.id} accessibilityRole="link" onPress={() => openWeb(l.url)} style={st.extLink}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: color.sub }}>{l.label}</Text>
            </Pressable>
          ))}
        </View>
        <BlogPosts key={f.id} name={f.name} address={f.address} />
        <Text style={{ fontSize: 11, lineHeight: 15, color: color.faint }}>외부 사이트로 이동해요. 블로그 후기는 개인 의견이며 협찬 글이 섞여 있을 수 있어요.</Text>
      </View>

      <Reviews facilityId={f.id} />
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 20, ...shadow.card },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  kind: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, color: "#fff", fontSize: font.badge, fontWeight: "600", overflow: "hidden" },
  name: { marginTop: 8, fontSize: 22, fontWeight: "800", color: color.ink },
  addr: { marginTop: 4, fontSize: font.body, color: color.muted },
  close: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", marginRight: -8 },
  stat: { flex: 1, backgroundColor: color.inset, borderRadius: radius.inset, padding: 14 },
  statLabel: { fontSize: 12, color: color.muted },
  vacancy: { fontSize: 28, fontWeight: "800", color: color.primaryDark },
  statSub: { fontSize: 12, color: color.muted },
  hours: { fontSize: 15, fontWeight: "700", color: color.ink, lineHeight: 20 },
  h3: { fontSize: 15, fontWeight: "700", color: color.ink, marginBottom: 12 },
  facts: { backgroundColor: color.inset, borderRadius: radius.inset, overflow: "hidden" },
  fact: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  factLabel: { width: 104, fontSize: 13, color: color.muted },
  factValue: { flex: 1, fontSize: 13, fontWeight: "600", color: "#292524" },
  fine: { fontSize: 12, lineHeight: 18, color: color.faint },
  stepLine: { position: "absolute", left: 13, top: 28, bottom: -20, width: 2, backgroundColor: color.inset },
  stepNum: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.ink, alignItems: "center", justifyContent: "center" },
  stepText: { flex: 1, paddingTop: 4, fontSize: 14, lineHeight: 19, color: "#292524" },
  docs: { marginTop: 16, backgroundColor: color.inset, borderRadius: radius.inset, padding: 16 },
  cardList: { backgroundColor: color.card, borderRadius: radius.card, paddingHorizontal: 16, ...shadow.card },
  link: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  linkIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: color.inset, alignItems: "center", justifyContent: "center" },
  extLink: { flex: 1, height: 32, borderRadius: 999, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
});
