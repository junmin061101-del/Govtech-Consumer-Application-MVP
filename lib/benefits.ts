// 혜택 탭 공용 타입·선택지 (화면·서버 공통). 회원이 '선택'으로 알려 준 가족 상황으로 받을 수 있는 혜택을 고른다.
// 판정은 1차 후보(조건 태그 비교)까지다. 최종 자격은 담당 기관이 정한다.

export const HOUSEHOLD_OPTIONS = [
  { id: "DUAL_INCOME", label: "맞벌이", tags: ["WORKER", "DUAL_INCOME"] },
  { id: "SINGLE_PARENT", label: "한부모·조손", tags: ["SINGLE_PARENT"] },
  { id: "MULTI_CHILD", label: "다자녀", tags: ["MULTI_CHILD"] },
  { id: "DISABLED", label: "장애", tags: ["DISABLED"] },
  { id: "MULTICULTURAL", label: "다문화", tags: ["MULTICULTURAL"] },
  { id: "NORTH_DEFECTOR", label: "북한이탈주민", tags: ["NORTH_DEFECTOR"] },
  { id: "LOW_INCOME", label: "기초생활·차상위", tags: ["LOW_INCOME"] },
  { id: "VETERAN", label: "보훈", tags: ["VETERAN"] },
] as const;
export type HouseholdId = (typeof HOUSEHOLD_OPTIONS)[number]["id"];

export const INCOME_OPTIONS = [
  { id: "UNKNOWN", label: "잘 모르겠어요" },
  { id: "MEDIAN_0_50", label: "기준 중위소득 50% 이하" },
  { id: "MEDIAN_51_75", label: "51~75%" },
  { id: "MEDIAN_76_100", label: "76~100%" },
  { id: "MEDIAN_101_200", label: "101~200%" },
  { id: "MEDIAN_200_UP", label: "200% 초과" },
] as const;
export type IncomeId = (typeof INCOME_OPTIONS)[number]["id"];

/** 회원이 선택으로 알려 주는 정보. null = 아직 답하지 않음 (→ '확인 필요') */
export interface BenefitProfile {
  /** 사는 시군구 5자리. null 이면 관심 동네의 시군구를 쓴다 */
  regionCode: string | null;
  pregnant: boolean | null;
  /** [] = '해당 없음'으로 답함 */
  household: HouseholdId[] | null;
  income: IncomeId;
  updatedAt?: string;
}

export const EMPTY_BENEFIT_PROFILE: BenefitProfile = { regionCode: null, pregnant: null, household: null, income: "UNKNOWN" };

export function validateBenefitProfile(v: unknown): BenefitProfile {
  const o = (v ?? {}) as Record<string, unknown>;
  const regionCode = typeof o.regionCode === "string" && /^\d{5}$/.test(o.regionCode) ? o.regionCode : null;
  const pregnant = typeof o.pregnant === "boolean" ? o.pregnant : null;
  const ids = new Set<string>(HOUSEHOLD_OPTIONS.map((h) => h.id));
  const household = Array.isArray(o.household) ? ([...new Set(o.household.filter((h): h is HouseholdId => typeof h === "string" && ids.has(h)))] as HouseholdId[]) : null;
  const income = INCOME_OPTIONS.some((i) => i.id === o.income) ? (o.income as IncomeId) : "UNKNOWN";
  return { regionCode, pregnant, household, income };
}

export type BenefitStatus = "ELIGIBLE" | "CHECK";
export type BenefitFilter = "ALL" | "ELIGIBLE" | "CHECK" | "NEW";

export interface BenefitItem {
  /** services 문서 ID (원천_서비스ID) */
  id: string;
  source: "GOV24" | "BOKJIRO_CENTRAL" | "BOKJIRO_LOCAL";
  name: string;
  agency: string;
  summary: string;
  /** "우리 지역" 사업이면 true (지자체 사업 중 내 시군구에 해당) */
  local: boolean;
  /** 적용 범위: 우리 시군구 / 우리 시·도 / 전국 */
  scope: "SIGUNGU" | "SIDO" | "NATIONAL";
  status: BenefitStatus;
  /** 확인이 더 필요한 항목 (예: "소득 구간") */
  checks: string[];
  isNew: boolean;
  /** 원문 기준일 YYYYMMDD */
  asOf: string;
}

/** 자격 판별 2단계 결과 (eligibility/rules.ts RuleVerdict 와 같은 모양, 화면용) */
export interface BenefitEligibility {
  verdict: "ELIGIBLE" | "INELIGIBLE" | "NEEDS_CONFIRMATION";
  conditions: { kind: string; label: string; evidence: string; status: "MET" | "NOT_MET" | "UNKNOWN"; question?: string }[];
  questions: string[];
  requiredDocs: string[];
  channel: { online: boolean; visit: boolean; note: string };
  noRules: boolean;
  /** 조건으로 읽지 못한 요건 문장 */
  uncovered?: string[];
}

export interface BenefitDetail extends BenefitItem {
  target: string;
  criteria: string;
  content: string;
  howToApply: string;
  sourceUrl: string;
  onlineUrl: string | null;
  notice: string;
  /** 2단계 판정 (원문 조건별). 계산 못 하면 null */
  eligibility?: BenefitEligibility | null;
}

export interface BenefitsResponse {
  profile: BenefitProfile;
  /** 판정에 쓴 값 (화면 안내용) */
  used: { regionCodes: string[]; childMonths: number[] };
  counts: { eligible: number; check: number; new: number };
  items: BenefitItem[];
  /** 마지막 수집 시각 */
  asOf: string | null;
}

export const SCOPE_LABEL: Record<BenefitItem["scope"], string> = { SIGUNGU: "우리 동네", SIDO: "우리 시·도", NATIONAL: "전국" };

export const SOURCE_LABEL: Record<BenefitItem["source"], string> = {
  GOV24: "보조금24",
  BOKJIRO_CENTRAL: "복지로",
  BOKJIRO_LOCAL: "복지로 지자체",
};

/** 지도·혜택 → AI 상담 핸드오프 (5탭 구조: /agent?targetType=…&targetId=…&action=…&name=…). 공개 정보(대상 ID·이름)만 */
export type AgentTopic = { targetType: "benefit" | "facility"; targetId: string; name: string; action: "apply" | "check" };
export const agentHref = (t: AgentTopic) =>
  `/agent?${new URLSearchParams({ targetType: t.targetType, targetId: t.targetId, action: t.action, name: t.name.slice(0, 60) })}`;

/** URL 에서 핸드오프 대상을 읽는다 (형식이 맞지 않으면 null) */
export function readAgentTopic(search: string): AgentTopic | null {
  const q = new URLSearchParams(search);
  const targetType = q.get("targetType");
  const targetId = q.get("targetId") ?? "";
  const action = q.get("action");
  const name = (q.get("name") ?? "").replace(/[\[\]\n\r]/g, " ").trim().slice(0, 60);
  if ((targetType !== "benefit" && targetType !== "facility") || !/^[\w:-]{1,80}$/.test(targetId) || (action !== "apply" && action !== "check")) return null;
  return { targetType, targetId, action, name: name || "선택한 대상" };
}
