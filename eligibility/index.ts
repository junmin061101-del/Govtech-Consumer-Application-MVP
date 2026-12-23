// CareOS 2.0 §4 자격 판별 — 2단계 퍼널. 태그로 1차 컷 → 산문 판정 + 추가 질문으로 확정.
// 원천은 자체 DB(§3.5). API 의 cond 필터는 신뢰하지 않는다. 모르는 것을 아는 척하지 않는다(3값 고정).
import { z } from "zod";

export type IncomeBracket = "MEDIAN_0_50" | "MEDIAN_51_75" | "MEDIAN_76_100" | "MEDIAN_101_200" | "MEDIAN_200_UP";
export type Household = "DUAL_INCOME" | "SINGLE_INCOME" | "SINGLE_PARENT" | "MULTI_CHILD" | "MULTICULTURAL" | "DISABLED" | "ONE_PERSON";

/** §4.1 온보딩 4문항 결과 (L1 필드는 저장 시 crypto/vault 로 암호화) */
export interface FamilyProfile {
  regionCode: string; // 시군구 5자리
  dongCode?: string | null;
  childBirthYm?: string | null; // YYYY-MM
  pregnancyWeek?: number | null;
  childOrder?: number | null;
  household: Household[];
  incomeBracket: IncomeBracket | "UNKNOWN";
}

export interface Citation {
  source: "GOV24" | "BOKJIRO_CENTRAL" | "BOKJIRO_LOCAL";
  serviceId: string; // gov24: svcId / 복지로: servId
  lastModYmd: string; // YYYYMMDD
  /** 복지로 중앙부처 상세의 기준연도 YYYY. 이 원천의 lastModYmd 는 최초 등록일이라 기준일로 쓰지 않는다 */
  refYear?: string;
  sourceUrl: string; // 복지로 servDtlLink / gov24 온라인신청사이트URL(없으면 상세 URL)
}

/** 판정에 넣는 서비스 (원천 공통형) */
export interface CandidateService {
  serviceId: string;
  name: string;
  agency: string;
  audience: "PARENT" | "PROVIDER" | "MIXED";
  regionCodes: string[]; // 비면 전국
  ageMinMonths: number | null;
  ageMaxMonths: number | null;
  householdTags: string[]; // 비면 가구 조건 없음
  incomeBrackets: string[]; // 비면 소득 조건 없음
  target: string; // 지원대상
  criteria: string; // 선정기준
  content: string; // 지원내용
  howToApply: string; // 신청방법
  citation: Citation | null;
}

export const FINAL_NOTICE = "최종 자격은 담당 기관 판정입니다.";
export const MAX_CANDIDATES = 30;
export const STALE_DAYS = 90;

/** 가구 형태 → 원천 태그 (보조금24 JA 코드 매핑과 같은 이름) */
const HOUSEHOLD_TAGS: Record<Household, string[]> = {
  DUAL_INCOME: ["WORKER", "DUAL_INCOME"],
  SINGLE_INCOME: ["WORKER"],
  SINGLE_PARENT: ["SINGLE_PARENT"],
  MULTI_CHILD: ["MULTI_CHILD"],
  MULTICULTURAL: ["MULTICULTURAL"],
  DISABLED: ["DISABLED"],
  ONE_PERSON: ["ONE_PERSON"],
};

export function childAgeMonths(p: FamilyProfile, now = new Date()): number | null {
  if (!p.childBirthYm) return null;
  const [y, m] = p.childBirthYm.split("-").map(Number);
  if (!y || !m) return null;
  return (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
}

const intersects = (a: string[], b: string[]) => a.some((x) => b.includes(x));

/**
 * Step 1 — 태그 1차 컷 (§4.1 코드).
 * 가정: 서비스 쪽 태그가 비어 있으면 '조건 없음'으로 본다 (스펙 코드 그대로면 가구·소득 조건이 없는 사업이 모두 빠진다).
 */
export function step1(services: CandidateService[], p: FamilyProfile, now = new Date()) {
  const age = childAgeMonths(p, now);
  const want = p.household.flatMap((h) => HOUSEHOLD_TAGS[h] ?? [h]);
  const pass = (s: CandidateService) =>
    s.audience === "PARENT" &&
    (s.regionCodes.length === 0 || s.regionCodes.includes(p.regionCode)) &&
    (age == null || s.ageMinMonths == null || (s.ageMinMonths <= age && age <= (s.ageMaxMonths ?? Infinity))) &&
    (p.household.length === 0 || s.householdTags.length === 0 || intersects(s.householdTags, want)) &&
    (p.incomeBracket === "UNKNOWN" || s.incomeBrackets.length === 0 || s.incomeBrackets.includes(p.incomeBracket));
  let list = services.filter((s) => pass(s));
  let narrowing: { question: string; options: string[] } | null = null;
  if (list.length > MAX_CANDIDATES) {
    // 지역 > 연령 > 소득 순으로 '명시적으로 맞는' 사업을 앞에 둔다
    const score = (s: CandidateService) =>
      (s.regionCodes.includes(p.regionCode) ? 4 : 0) + (age != null && s.ageMinMonths != null ? 2 : 0) + (p.incomeBracket !== "UNKNOWN" && s.incomeBrackets.includes(p.incomeBracket) ? 1 : 0);
    list = [...list].sort((a, b) => score(b) - score(a));
    const strictCount = list.filter((s) => score(s) > 0).length;
    if (strictCount > MAX_CANDIDATES || strictCount === 0) {
      narrowing = { question: "어떤 도움이 가장 급하세요?", options: ["보육료·양육수당", "아이돌봄·시간제보육", "임신·출산", "어린이집 입소"] };
    }
    list = list.slice(0, MAX_CANDIDATES);
  }
  return { candidates: list, narrowing };
}

// --- Step 2: LLM 산문 판정 ---
export const VERDICTS = ["ELIGIBLE", "INELIGIBLE", "NEEDS_CONFIRMATION"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** LLM 이 돌려줄 형식 (citation 은 LLM 이 아니라 자체 DB 에서 붙인다) */
export const LlmVerdict = z.object({
  serviceId: z.string(),
  verdict: z.enum(VERDICTS),
  reason: z.string().max(400),
  evidenceQuote: z.string().max(400).default(""),
  unknownConditions: z
    .array(z.object({ question: z.string().max(200), answerType: z.enum(["YES_NO", "SELECT", "DATE"]), options: z.array(z.string()).optional() }))
    .default([]),
  requiredDocs: z.array(z.string().max(80)).default([]),
  applyChannel: z.object({ type: z.enum(["ONLINE", "VISIT", "MAIL"]), url: z.string().nullable(), note: z.string().max(200) }),
});
export const LlmVerdicts = z.object({ results: z.array(LlmVerdict) });

export interface EligibilityResult extends z.infer<typeof LlmVerdict> {
  citation: Citation | null;
  /** citation 이 없으면 UI 에서 응답을 막는다 (§3.4) */
  blocked: boolean;
  /** lastModYmd 90일 초과 → '정보 오래됨' 배지 */
  stale: boolean;
  /** 판정 근거가 원문에 없어 강등됐는가 */
  downgraded: boolean;
  notice: typeof FINAL_NOTICE;
}

const squash = (t: string) => t.replace(/\s+/g, "").replace(/[“”"'‘’]/g, "");
const ymdToDate = (ymd: string) => (/^\d{8}$/.test(ymd) ? new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T00:00:00+09:00`) : null);

/** LLM 결과를 검증·강등한다: 인용이 원문에 없으면 NEEDS_CONFIRMATION, 질문 최대 2개, citation 은 DB 에서 */
export function finalize(raw: unknown, services: CandidateService[], now = new Date()): EligibilityResult[] {
  const parsed = LlmVerdicts.safeParse(raw);
  const byId = new Map(services.map((s) => [s.serviceId, s]));
  const got = new Map<string, z.infer<typeof LlmVerdict>>();
  if (parsed.success) for (const r of parsed.data.results) if (byId.has(r.serviceId) && !got.has(r.serviceId)) got.set(r.serviceId, r);

  return services.map((s) => {
    const r: z.infer<typeof LlmVerdict> = got.get(s.serviceId) ?? {
      serviceId: s.serviceId,
      verdict: "NEEDS_CONFIRMATION",
      reason: "판정 결과를 받지 못했어요",
      evidenceQuote: "",
      unknownConditions: [],
      requiredDocs: [],
      applyChannel: { type: "VISIT", url: null, note: "담당 기관에 문의" },
    };
    const source = squash([s.target, s.criteria, s.content, s.howToApply].join(" "));
    const quoted = r.evidenceQuote.trim().length >= 4 && source.includes(squash(r.evidenceQuote));
    const downgraded = r.verdict !== "NEEDS_CONFIRMATION" && !quoted;
    const mod = s.citation ? ymdToDate(s.citation.refYear ? `${s.citation.refYear}0101` : s.citation.lastModYmd) : null;
    return {
      ...r,
      verdict: downgraded || !s.citation ? "NEEDS_CONFIRMATION" : r.verdict,
      evidenceQuote: quoted ? r.evidenceQuote : "",
      unknownConditions: r.unknownConditions.slice(0, 2),
      citation: s.citation,
      blocked: !s.citation,
      stale: mod ? (now.getTime() - mod.getTime()) / 86_400_000 > STALE_DAYS : true,
      downgraded,
      notice: FINAL_NOTICE,
    };
  });
}

/** LLM 에 보낼 판정 요청. 서비스 원문은 공개 정보이고, 가족 정보는 태그만 (이름·주소 없음, §6.3) */
export function buildPrompt(services: CandidateService[], p: FamilyProfile, now = new Date()): string {
  const profile = {
    지역코드: p.regionCode,
    아이_개월수: childAgeMonths(p, now),
    임신주차: p.pregnancyWeek ?? null,
    출생순위: p.childOrder ?? null,
    가구형태: p.household,
    소득구간: p.incomeBracket,
  };
  return [
    "너는 복지·보육 사업 자격 판정 보조다. 아래 각 사업의 원문(지원대상·선정기준·지원내용·신청방법)만 근거로 판정한다.",
    "규칙: verdict 는 ELIGIBLE·INELIGIBLE·NEEDS_CONFIRMATION 셋 중 하나. 원문에 없는 조건을 만들지 않는다.",
    "evidenceQuote 에는 판단 근거가 된 원문 문장을 글자 그대로 옮긴다(없으면 NEEDS_CONFIRMATION).",
    "모르는 조건은 unknownConditions 에 원문을 근거로 한 질문으로 최대 2개('…라고 적혀 있는데 해당되시나요?').",
    "선정기준이 '해당 없음'이면 지원내용·신청방법 산문에서 조건과 구비서류를 찾아 requiredDocs 로 정리한다.",
    `가족 정보(태그): ${JSON.stringify(profile)}`,
    "사업 목록:",
    ...services.map((s) =>
      JSON.stringify({ serviceId: s.serviceId, 서비스명: s.name, 소관: s.agency, 지원대상: s.target, 선정기준: s.criteria, 지원내용: s.content, 신청방법: s.howToApply }),
    ),
  ].join("\n");
}

/** 판정 실행. llm 은 JSON 을 돌려주는 함수 (Gemini 등). 응답이 깨져도 전부 NEEDS_CONFIRMATION 으로 안전하게 */
export async function step2(services: CandidateService[], p: FamilyProfile, llm: (prompt: string) => Promise<unknown>, now = new Date()): Promise<EligibilityResult[]> {
  let raw: unknown = null;
  try {
    raw = await llm(buildPrompt(services, p, now));
  } catch {
    raw = null;
  }
  return finalize(raw, services, now);
}
