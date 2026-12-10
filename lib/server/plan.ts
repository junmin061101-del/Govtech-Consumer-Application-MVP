// 신청 계획 (명세 §2.2-2: 공식 출처·가족 프로필 기준 신청 계획·자격 확인·필수 정보·준비 서류). 모델 호출 없음.
// 기존 것 재사용: 혜택 = 자격 판별 2단계(eligibilityFor: 조건·구비서류·신청 경로), 어린이집 = 아이사랑 안내(isarangGuide).
// 원칙: 본인인증·최종 제출은 부모 직접, 접수 확인 전에는 완료 아님, 원문에 없는 서류·조건을 지어내지 않는다(일반 안내는 '일반' 표시).
import { isarangGuide } from "@/lib/isarang";
import { HttpError } from "./http";
import { SITE_LABEL, type Site } from "./sites";

export type PlanStepKind = "CHECK" | "DOCS" | "INPUTS" | "CHANNEL" | "AUTH" | "REVIEW" | "SUBMIT" | "VERIFY";
export interface PlanStep {
  kind: PlanStepKind;
  title: string;
  /** 체크리스트 항목 */
  items: string[];
  /** 누가 하는가 — 제출·인증은 늘 부모 */
  by: "parent" | "careos" | "both";
  /** 원문 근거가 있는 항목인가 (false = 일반 안내) */
  fromSource: boolean;
}
export interface ApplicationPlan {
  target: { type: "facility" | "benefit"; id: string; name: string };
  site: string;
  officialUrl: string;
  eligibility: { verdict: string; ask: string[] } | null;
  steps: PlanStep[];
  notice: string;
}

/** 지원 형태에 따라 흔히 필요한 입력 정보 (원문 아님 — 일반 안내) */
function commonInputs(text: string): string[] {
  const out = ["신청인(보호자) 정보", "아동 정보(이름·생년월일)"];
  if (/수당|지원금|급여|장려금|축하금|현금|지급/.test(text)) out.push("받을 계좌(신청인 명의)");
  if (/바우처|카드|이용권/.test(text)) out.push("바우처 받을 카드(국민행복카드 등)");
  if (/소득|재산|중위소득/.test(text)) out.push("소득·재산 조사 동의(사회보장정보 조회)");
  out.push("연락처");
  return out;
}

export async function buildPlan(uid: string, type: "facility" | "benefit", id: string): Promise<ApplicationPlan> {
  const notice = "본인인증과 최종 제출 버튼은 부모님이 직접 해요. 공식 접수를 확인하기 전에는 완료가 아니에요. 최종 자격은 담당 기관이 정해요.";
  if (type === "benefit") {
    const { eligibilityFor } = await import("./benefits");
    const { store } = await import("./store");
    const s = await store().get<{ name: string; source: string; content: string; howToApply: string; onlineUrl?: string | null; citation?: { sourceUrl?: string } }>("services", id);
    if (!s) throw new HttpError(404, "혜택을 찾을 수 없어요");
    const v = await eligibilityFor(uid, id).catch(() => null);
    const site: Site = s.source === "GOV24" ? "gov24" : s.source.startsWith("BOKJIRO") ? "bokjiro" : "other";
    const online = v?.channel.online ?? Boolean(s.onlineUrl);
    const statusWhere = site === "gov24" ? "정부24 '나의 정부24 > 신청내역'" : site === "bokjiro" ? "복지로 '마이페이지 > 신청내역'" : "신청한 기관";
    const steps: PlanStep[] = [
      {
        kind: "CHECK",
        title: "자격 확인",
        items: v
          ? [
              ...v.conditions.map((c) => `${c.status === "MET" ? "✓" : c.status === "NOT_MET" ? "✕" : "?"} ${c.label}`),
              ...v.questions.map((q) => `확인: ${q}`),
            ]
          : ["원문의 지원 대상·선정 기준을 확인해요"],
        by: "both",
        fromSource: Boolean(v && !v.noRules),
      },
      v?.requiredDocs.length
        ? { kind: "DOCS", title: "준비 서류 (원문)", items: v.requiredDocs, by: "parent", fromSource: true }
        : { kind: "DOCS", title: "준비 서류", items: ["원문에 구비서류가 따로 적혀 있지 않아요. 신청 화면이나 담당 기관에서 확인해요"], by: "parent", fromSource: false },
      { kind: "INPUTS", title: "입력할 정보 (일반)", items: commonInputs(`${s.name} ${s.content} ${s.howToApply}`), by: "parent", fromSource: false },
      { kind: "CHANNEL", title: "신청 경로", items: [v?.channel.note ?? (online ? "온라인" : "담당 기관 문의"), ...(s.onlineUrl ? [`온라인 신청: ${SITE_LABEL[site]}`] : [])], by: "parent", fromSource: Boolean(v) },
      ...(online ? [{ kind: "AUTH" as const, title: "본인인증", items: ["공식 사이트에서 간편인증·인증서로 부모님이 직접"], by: "parent" as const, fromSource: false }] : []),
      { kind: "REVIEW", title: "입력 내용 확인", items: ["제출 전에 입력한 내용을 함께 확인해요"], by: "both", fromSource: false },
      { kind: "SUBMIT", title: "제출", items: ["공식 사이트의 제출 버튼은 부모님이 직접 눌러요"], by: "parent", fromSource: false },
      { kind: "VERIFY", title: "접수 확인", items: [`접수번호를 확인하고, ${statusWhere}에서 접수 상태를 확인해요`], by: "both", fromSource: false },
    ];
    return {
      target: { type, id, name: s.name },
      site: SITE_LABEL[site],
      officialUrl: s.onlineUrl || s.citation?.sourceUrl || "",
      eligibility: v ? { verdict: v.verdict, ask: v.questions } : null,
      steps,
      notice,
    };
  }
  // 어린이집 입소대기 (아이사랑)
  const { facilityById } = await import("./facilities");
  const f = await facilityById(id);
  if (!f) throw new HttpError(404, "시설을 찾을 수 없어요");
  if (f.kind !== "daycare") {
    return {
      target: { type, id, name: f.name },
      site: SITE_LABEL.other,
      officialUrl: f.homepage || "",
      eligibility: null,
      steps: [{ kind: "CHANNEL", title: "신청 경로", items: ["시설 또는 기관 누리집에 신청 방법을 문의해요"], by: "parent", fromSource: false }],
      notice,
    };
  }
  const g = isarangGuide("apply", f.name)!;
  return {
    target: { type, id, name: f.name },
    site: SITE_LABEL.isarang,
    officialUrl: "https://www.childcare.go.kr/?menuno=175",
    eligibility: null,
    steps: [
      { kind: "CHECK", title: "자리·조건 확인", items: [`${f.name}의 빈자리(추정)와 운영 시간은 지도에서, 입소 가능 여부는 시설에 확인해요`], by: "both", fromSource: false },
      { kind: "DOCS", title: "우선순위 증빙 (해당 시)", items: ["맞벌이·다자녀 등 입소 우선순위에 해당하면 재직·가족관계 증빙이 필요할 수 있어요 (AI 상담에서 최신 안내 확인)"], by: "parent", fromSource: false },
      { kind: "INPUTS", title: "입력할 정보 (일반)", items: ["아동 정보(아동등록)", "희망 어린이집", "입소 희망일", "우선순위 항목"], by: "parent", fromSource: false },
      { kind: "AUTH", title: "로그인·본인인증", items: ["아이사랑에서 부모님이 직접 (간편인증·인증서)"], by: "parent", fromSource: false },
      { kind: "CHANNEL", title: "신청 순서 (아이사랑)", items: g.steps, by: "parent", fromSource: true },
      { kind: "SUBMIT", title: "제출", items: ["'신청' 버튼은 부모님이 직접 눌러요"], by: "parent", fromSource: false },
      { kind: "VERIFY", title: "접수 확인", items: ["등록대기 신청현황(아이사랑)에서 대기 순번을 확인해요"], by: "both", fromSource: false },
    ],
    notice,
  };
}
