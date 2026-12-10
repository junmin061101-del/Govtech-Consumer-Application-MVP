// CareOS 2.0 §4 자격 판별 2단계 — 규칙 엔진 (LLM 0회). 비용 문서 §6.1·§6.2: 정형 조건은 규칙으로, 모르는 것은 아는 척하지 않는다.
//
// 1) extractConditions: 정책 원문(지원대상·선정기준·지원내용·신청방법)에서 조건을 뽑는다 — 정책 본문이 같으면 결과도 같다(재사용 가능).
// 2) evaluate: 가족 정보(아이 개월 수·임신·가구·소득 구간·사는 곳)로 조건마다 MET / NOT_MET / UNKNOWN 과 근거 문장을 낸다.
// 원칙
// - 필수 조건이 하나라도 불명확하면 '충족' 확정 금지 → NEEDS_CONFIRMATION
// - 예외·단서 문구(다만·단,·예외·제외·불구)나 '등'으로 열린 목록이 있는 문장으로는 '불충족' 단정 금지 (UNKNOWN 으로)
// - '우선·가산·우대·추가'는 자격 요건이 아니라 혜택 차이 → 조건으로 보지 않는다
// - 판정은 1차 판단일 뿐, 최종 자격은 담당 기관 (FINAL_NOTICE)
import type { Verdict } from "./index";

export type CondKind = "AGE" | "PARENT_AGE" | "INCOME" | "HOUSEHOLD" | "PREGNANCY" | "RESIDENCE_LOCAL" | "RESIDENCE_REGION" | "RESIDENCE_DURATION" | "APPLY_PERIOD" | "APPLY_WINDOW" | "CHILDCARE" | "INSURED" | "CITIZEN";
/**
 * '확인 필요'의 원인
 * - INFO_MISSING: 가족 정보를 아직 안 알려 줌 (알려 주면 바로 판정됨)
 * - NOT_COLLECTED: 앱이 모으지 않는 정보 (거주 기간·부모 나이·고용보험·어린이집 이용 등) → 기관 확인
 * - COMPLEX: 복합 조건 (또는/그리고·예외·열린 목록) → 원문 확인
 * - TIMING: 신청 기간 전
 * - UNPARSED: 원문 조건을 규칙으로 읽지 못함
 */
export type CheckCause = "INFO_MISSING" | "NOT_COLLECTED" | "COMPLEX" | "TIMING" | "UNPARSED";
export type FamilyField = "child" | "income" | "household" | "pregnant" | "childcare" | "insured" | "citizen";
export type CondStatus = "MET" | "NOT_MET" | "UNKNOWN";

export interface Condition {
  kind: CondKind;
  /** 화면에 보여 줄 조건 (예: "만 0~5세") */
  label: string;
  /** 근거가 된 원문 문장 (공개 정책 원문) */
  evidence: string;
  /** 단서·예외·열린 목록이 없어 '불충족'을 말해도 되는가 */
  strict: boolean;
  minMonths?: number;
  maxMonths?: number;
  maxIncomePct?: number;
  households?: string[];
  months?: number;
  /** RESIDENCE_REGION: 원문에 적힌 지역(시도 2자리·시군구 5자리) */
  regions?: string[];
  /** CHILDCARE·INSURED: 요구하는 답 (true = 이용/가입, false = 미이용/미가입) */
  expect?: boolean;
  /** APPLY_WINDOW: 신청 기간 (YYYY-MM-DD) */
  from?: string;
  to?: string;
}

export interface CondResult extends Condition {
  status: CondStatus;
  /** UNKNOWN 일 때 물어볼 질문 (원문 근거) */
  question?: string;
  /** UNKNOWN 의 원인 */
  cause?: CheckCause;
  /** INFO_MISSING 일 때 어떤 가족 정보가 없는가 */
  missing?: FamilyField;
}

export interface FamilyContext {
  /** 아이들 현재 개월 수 (없으면 []) */
  childMonths: number[];
  pregnant: boolean | null;
  /** null = 아직 답하지 않음, [] = 해당 없음 */
  household: string[] | null;
  /** MEDIAN_0_50 … MEDIAN_200_UP | UNKNOWN */
  income: string;
  /** 사는 시군구(5자리)가 사업 지역에 들어가는가 (사업이 지역 사업일 때) */
  inServiceRegion: boolean | null;
  /** 사는 시군구 코드들 (원문 지역명 조건 판정용) */
  regionCodes?: string[];
  /** 오늘 (YYYY-MM-DD, 신청 기간 판정용) */
  today?: string;
  /** 아이가 어린이집·유치원을 이용하는가 (null = 아직 답하지 않음) */
  childcare?: boolean | null;
  /** 부모 중 고용보험 가입자가 있는가 (null = 아직 답하지 않음) */
  insured?: boolean | null;
  /** 아이가 대한민국 국적인가 (null = 아직 답하지 않음) */
  citizen?: boolean | null;
}

export interface RuleVerdict {
  verdict: Verdict;
  conditions: CondResult[];
  /** UNKNOWN 조건에서 나온 질문 (최대 2) */
  questions: string[];
  requiredDocs: string[];
  channel: { online: boolean; visit: boolean; note: string };
  /** 원문에서 조건을 하나도 못 읽었으면 true (1차 판정만으로 안내) */
  noRules: boolean;
  /** 조건으로 읽지 못한 요건 문장 (있으면 '충족' 확정 안 함) */
  uncovered: string[];
  /** '확인 필요'의 대표 원인 (INFO_MISSING > NOT_COLLECTED > COMPLEX > TIMING > UNPARSED) */
  checkCause: CheckCause | null;
  /** 알려 주면 판정이 바뀔 수 있는 가족 정보 */
  missingInfo: FamilyField[];
}

/** 정책 원문 → 규칙 묶음 (정책 버전별로 한 번 만들어 재사용: 혜택 색인에 저장) */
export interface CompiledRules {
  conds: Condition[];
  uncovered: string[];
  docs: string[];
  channel: RuleVerdict["channel"];
}

/** 원문 지역명 → 코드 사전 (서버의 전국 지역 목록으로 만든다) */
export interface RegionDict {
  /** [이름, 코드] — 긴 이름 먼저. 여러 시도에 같은 이름이 있는 시군구(중구·동구 등)는 넣지 않는다 */
  names: [string, string][];
}

export interface PolicyText {
  name: string;
  target: string;
  criteria: string;
  content: string;
  howToApply: string;
  onlineUrl?: string | null;
}

const EXCEPTION = /다만|단,|단\s|예외|제외|불구|경우에\s*한해|에\s*한함|상이할|다를\s*수|원칙|예\)|예시/;
// 혜택 차이(우선·가산·금액 구분)는 자격 요건이 아니다
const NOT_REQUIREMENT = /우선|가산|우대|추가\s*지원|추가지원|가점|차등|만\s*원|지원\s*금액|지급액|관계\s*없이|무관/;
/** 원문의 HTML 문자 참조(&#13; 등) 정리 */
const decode = (t: string) =>
  (t || "").replace(/&#(\d+);/g, (_, n) => (n === "13" || n === "10" ? "\n" : String.fromCharCode(+n))).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const sentences = (t: string) =>
  decode(t)
    .replace(/\r/g, "")
    .split(/\n|(?<=[.。])\s+|(?=○)|(?=\s-\s)|(?=\s\*\s)|(?=※)/)
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter((x) => x.length >= 3);

// --- 나이 ---
const toMonths = (n: number, unit: string, bound: "min" | "maxIncl" | "maxExcl") => {
  if (unit === "개월") return bound === "maxExcl" ? n - 1 : n;
  // '만 n세 이하' = n세 11개월까지, '만 n세 미만' = (n-1)세 11개월까지
  if (bound === "min") return n * 12;
  return bound === "maxIncl" ? n * 12 + 11 : n * 12 - 1;
};
const NUM = "(\\d{1,3})\\s*(개월|세)";
// 앞 숫자에 단위가 없으면 뒤 단위를 쓴다 ("0~5세")
const RANGE = /(?:만|생후)?\s*(\d{1,3})\s*(개월|세)?\s*(?:이상|부터)?\s*[~∼～\-–]\s*(?:만|생후)?\s*(\d{1,3})\s*(개월|세)\s*(이하|미만|까지)?/;
const MAX = new RegExp(`(?:만|생후)?\\s*${NUM}\\s*(이하|미만)`);
const MIN = new RegExp(`(?:만|생후)?\\s*${NUM}\\s*(이상|초과)`);
const AGE_CONTEXT = /아동|영유아|영아|유아|자녀|아이|어린이|출생|생후|학생/;

function ageFrom(s: string): Pick<Condition, "minMonths" | "maxMonths" | "label"> | null {
  if (!AGE_CONTEXT.test(s)) return null;
  const r = s.match(RANGE);
  if (r && !/^.{0,15}(?:주민등록|거주|전입|주소)/.test(s.slice((r.index ?? 0) + r[0].length))) {
    const min = toMonths(+r[1], r[2] ?? r[4], "min");
    const max = toMonths(+r[3], r[4], r[5] === "미만" ? "maxExcl" : "maxIncl");
    if (max >= min) return { minMonths: min, maxMonths: max, label: `${r[0].replace(/\s+/g, " ").trim()}` };
  }
  // '6개월 이상 … 주민등록·거주' 같은 거주 기간 숫자는 나이가 아니다
  const residenceAfter = (m: RegExpMatchArray | null) => Boolean(m && /^.{0,15}(?:주민등록|거주|전입|주소)/.test(s.slice((m.index ?? 0) + m[0].length)));
  const mx0 = s.match(MAX);
  const mn0 = s.match(MIN);
  const mx = residenceAfter(mx0) ? null : mx0;
  const mn = residenceAfter(mn0) ? null : mn0;
  if (!mx && !mn) return null;
  const out: Pick<Condition, "minMonths" | "maxMonths" | "label"> = { label: [mn?.[0], mx?.[0]].filter(Boolean).join(" ~ ").replace(/\s+/g, " ").trim() };
  if (mn) out.minMonths = toMonths(+mn[1], mn[2], mn[3] === "초과" ? "maxIncl" : "min") + (mn[3] === "초과" && mn[2] === "개월" ? 1 : 0);
  if (mx) out.maxMonths = toMonths(+mx[1], mx[2], mx[3] === "미만" ? "maxExcl" : "maxIncl");
  // 앞뒤가 안 맞는 범위(예: '3개월 이상 ~ 3개월 미만')는 서로 다른 대상의 숫자 → 읽지 않는다
  if (out.minMonths != null && out.maxMonths != null && out.maxMonths < out.minMonths) return null;
  return out;
}

// --- 소득 ---
const INCOME_RE = /(?:기준\s*)?중위\s*소득\s*(\d{2,3})\s*%\s*(이하|미만)/;
const INCOME_FREE = /소득\s*(?:과|에)?\s*(?:관계\s*없이|무관)|소득\s*기준\s*없음|소득\s*조건\s*없/;
const BRACKET: Record<string, [number, number]> = {
  MEDIAN_0_50: [0, 50],
  MEDIAN_51_75: [51, 75],
  MEDIAN_76_100: [76, 100],
  MEDIAN_101_200: [101, 200],
  MEDIAN_200_UP: [201, 10_000],
};

// --- 가구 ---
const HOUSEHOLD_WORDS: [RegExp, string, string][] = [
  [/맞벌이/, "DUAL_INCOME", "맞벌이"],
  [/한부모|조손|미혼모/, "SINGLE_PARENT", "한부모·조손"],
  [/다자녀|셋째|넷째|세\s*자녀|[23]\s*자녀|[23]\s*명\s*이상의?\s*자녀|자녀가?\s*[23]\s*명\s*이상/, "MULTI_CHILD", "다자녀"],
  [/장애/, "DISABLED", "장애"],
  [/다문화|결혼이민/, "MULTICULTURAL", "다문화"],
  [/북한이탈|탈북/, "NORTH_DEFECTOR", "북한이탈주민"],
  [/기초생활|수급자|차상위|저소득/, "LOW_INCOME", "기초생활·차상위"],
  [/보훈|국가유공/, "VETERAN", "보훈"],
];
const HOUSEHOLD_UNIT = /가정|가구|세대|가족|부모|자녀|아동/;

/** 정책 원문 → 조건 목록 (지원대상·선정기준 우선, 지원대상이 비면 지원내용에서 나이만) */
export function extractConditions(p: PolicyText): Condition[] {
  const out: Condition[] = [];
  const req = [...sentences(p.target), ...sentences(p.criteria)].filter((s) => !/해당\s*없음/.test(s));
  // 지원대상·선정기준 어디에든 단서·예외가 있으면 어떤 조건으로도 '불충족' 단정 안 함
  const anyException = EXCEPTION.test(`${p.target} ${p.criteria}`);
  const pools = req.length ? req : sentences(p.content).slice(0, 6);

  // 나이: 처음 나온 요건 문장 하나 (지원 한도·이용 유형 괄호 안 범위는 지원내용이라 제외됨)
  for (const s of pools) {
    if (NOT_REQUIREMENT.test(s) && !/대상/.test(s)) continue;
    // 동반 아이 나이('만 10세 이상 남자아동을 동반')는 신청 대상 나이가 아니다
    if (/동반/.test(s)) continue;
    const a = ageFrom(s);
    if (a) {
      // 만 15세 넘는 나이 범위는 아이가 아니라 부모(임산부·청년 등) 나이 → 앱이 모르는 정보라 확인 질문으로만
      if ((a.minMonths ?? 0) >= 15 * 12) {
        out.push({ kind: "PARENT_AGE", label: a.label, evidence: s.slice(0, 160), strict: false });
        break;
      }
      // 임산부와 아이가 함께 대상이면 '또는' 관계가 흔하다 → 아이 나이로 불충족 단정 안 함
      const orPregnancy = /임산부|임신|산모/.test(`${p.target} ${p.criteria}`);
      // 나이를 바꿀 수 있는 예외(나이·출생 또는 장애·다자녀 등 특수 가구가 걸린 '단·제외' 문장)가 있을 때만 단정하지 않는다
      const ageException = req.some((x) => EXCEPTION.test(x) && /세|개월|연령|나이|출생|생년|취학|장애|다자녀|다둥이|쌍둥이|한부모|조손|미숙|조산|입양|위탁/.test(x));
      out.push({ kind: "AGE", ...a, evidence: s.slice(0, 160), strict: !ageException && !/등\s/.test(s) && !orPregnancy && !/전\s*국민|누구나|일반인|모든\s*(?:국민|주민|시민)/.test(`${p.target} ${p.criteria}`) });
      break;
    }
  }
  // 아이 말이 없는 문장의 어른 나이(가임기 여성·청년 부부 등) → 부모 나이 조건(확인 질문만)
  if (!out.some((c) => c.kind === "AGE" || c.kind === "PARENT_AGE")) {
    for (const s of pools) {
      if (!/여성|남성|부부|임산부|임신부|산모|청년|신청인|본인|부\s*또는\s*모/.test(s)) continue;
      const r = s.match(RANGE) ?? s.match(MAX) ?? s.match(MIN);
      if (r && /세/.test(r[0]) && +r[1] >= 15) {
        out.push({ kind: "PARENT_AGE", label: r[0].replace(/\s+/g, " ").trim(), evidence: s.slice(0, 160), strict: false });
        break;
      }
    }
  }
  // 소득
  const all = [...req, ...sentences(p.content)];
  if (!all.some((s) => INCOME_FREE.test(s))) {
    for (const s of all) {
      const m = s.match(INCOME_RE);
      if (m) {
        const pct = +m[1] - (m[2] === "미만" ? 1 : 0);
        out.push({ kind: "INCOME", label: `기준 중위소득 ${m[1]}% ${m[2]}`, maxIncomePct: pct, evidence: s.slice(0, 160), strict: !anyException && !EXCEPTION.test(s) });
        break;
      }
    }
  }
  // 가구 요건: 요건 문장에서만, '우선·가산'은 제외. 여러 가구가 '등'으로 나열되면 열린 목록(UNKNOWN 만)
  for (const s of req) {
    if (NOT_REQUIREMENT.test(s) || !HOUSEHOLD_UNIT.test(s)) continue;
    const hit = HOUSEHOLD_WORDS.filter(([re]) => re.test(s));
    if (!hit.length) continue;
    const open = /등\s*(?:양육|돌봄|가정|가구|$)|등\s|예\)|예시/.test(s) || hit.length > 1;
    out.push({
      kind: "HOUSEHOLD",
      label: hit.map((h) => h[2]).join("·") + (open ? " 등" : ""),
      households: hit.map((h) => h[1]),
      evidence: s.slice(0, 160),
      // 대상 무리가 여러 줄로 나열되면(유공자·장애인·수급자 …) 그중 하나라도 해당하면 되는 '또는' 목록 → 한 줄만 보고 불충족 단정 안 함
      strict: !open && !anyException && !hasOtherGroup(req, s, hit.map((h) => h[1])),
    });
    break;
  }
  // 임신 (요건 문장에 임신·임산부)
  const preg = req.find((s) => /임신\s*중|임산부|임신한/.test(s) && !NOT_REQUIREMENT.test(s));
  if (preg) out.push({ kind: "PREGNANCY", label: "임신 중", evidence: preg.slice(0, 160), strict: false });
  // 거주
  const dur = req.map((s) => [s, s.match(/(\d{1,2})\s*(개월|년)\s*이상\s*(?:계속\s*)?(?:거주|주민등록)/)] as const).find(([, m]) => m);
  if (dur) {
    const m = dur[1]!;
    out.push({ kind: "RESIDENCE_DURATION", label: `${m[1]}${m[2]} 이상 거주`, months: m[2] === "년" ? +m[1] * 12 : +m[1], evidence: dur[0].slice(0, 160), strict: false });
  }
  const local = req.find((s) => /관내|주민등록.*거주|거주하는|거주\s*중인/.test(s) && !/거주\s*불명/.test(s) && !dur?.[0].includes(s));
  if (local) out.push({ kind: "RESIDENCE_LOCAL", label: "해당 지역 거주", evidence: local.slice(0, 160), strict: false });
  // 신청 기한 (출생일 기준)
  const period = [...req, ...sentences(p.howToApply), ...sentences(p.content)]
    .map((s) => [s, s.match(/출생\s*(?:일|신고일)?\s*(?:로부터|부터)?\s*(\d{1,3})\s*(일|개월|년)\s*이내/)] as const)
    .find(([, m]) => m);
  if (period) {
    const m = period[1]!;
    const months = m[2] === "일" ? Math.ceil(+m[1] / 30) : m[2] === "년" ? +m[1] * 12 : +m[1];
    out.push({ kind: "APPLY_PERIOD", label: `출생 후 ${m[1]}${m[2]} 이내 신청`, months, evidence: period[0].slice(0, 160), strict: !EXCEPTION.test(period[0]) });
  }
  // 가족 단위로 한 번 묻는 사실: 어린이집·유치원 이용, 고용보험 가입
  const care = req.find((s) => /(?:어린이집|유치원)[^.]{0,12}(?:이용하지\s*않|미이용|다니지\s*않)|가정\s*양육(?!\s*수당)|미취원/.test(s));
  const careYes = !care && req.find((s) => /(?:어린이집|유치원)[^.]{0,6}(?:을\s*)?(?:이용\s*(?:중|하는)|재원|다니는)/.test(s) && !NOT_REQUIREMENT.test(s));
  if (care) out.push({ kind: "CHILDCARE", label: "어린이집·유치원 이용 안 함", expect: false, evidence: care.slice(0, 160), strict: !EXCEPTION.test(care) });
  else if (careYes) out.push({ kind: "CHILDCARE", label: "어린이집·유치원 이용 중", expect: true, evidence: careYes.slice(0, 160), strict: !EXCEPTION.test(careYes) });
  const insNo = req.find((s) => /고용보험\s*(?:미적용|미가입|가입하지\s*않|적용\s*(?:을\s*)?받지\s*못)/.test(s));
  const insYes = !insNo && req.find((s) => /고용보험\s*(?:피보험자|가입|적용)|피보험\s*단위\s*기간|피보험자/.test(s) && !NOT_REQUIREMENT.test(s));
  const cit = req.find((s) => /대한민국\s*국적|한국\s*국적|국적을\s*(?:보유|소지|가진|취득)/.test(s) && !NOT_REQUIREMENT.test(s));
  if (cit) {
    // 외국인·난민 특례가 함께 있으면 한국 국적이 아니어도 대상일 수 있다 → 불충족 단정 안 함
    const foreignOk = req.some((s) => /난민|외국인|특별기여자|영주|결혼\s*이민/.test(s));
    out.push({ kind: "CITIZEN", label: "대한민국 국적", expect: true, evidence: cit.slice(0, 160), strict: !foreignOk && !EXCEPTION.test(cit) });
  }
  if (insNo) out.push({ kind: "INSURED", label: "고용보험 미적용", expect: false, evidence: insNo.slice(0, 160), strict: !EXCEPTION.test(insNo) });
  else if (insYes) out.push({ kind: "INSURED", label: "고용보험 가입", expect: true, evidence: insYes.slice(0, 160), strict: !EXCEPTION.test(insYes) });
  return out;
}

/**
 * 규칙으로 읽지 못하는 특수 요건 낱말 → 그 요건을 덮는 조건 종류(없으면 '못 읽음').
 * 원문에 이런 낱말이 있는데 해당 조건을 못 뽑았으면 '충족' 확정 금지.
 */
/** 대상 무리 (여러 줄에 서로 다른 무리가 나열되면 '또는' 목록) */
const ALT_GROUPS: [RegExp, string][] = [
  [/유공자|보훈/, "VETERAN"],
  [/노인|어르신|65세/, "ELDER"],
  [/장애/, "DISABLED"],
  [/수급자|차상위|저소득|기초생활/, "LOW_INCOME"],
  [/다자녀|자녀가?\s*[23]\s*(?:인|명)/, "MULTI_CHILD"],
  [/한부모|한\s*부모|조손/, "SINGLE_PARENT"],
  [/다문화/, "MULTICULTURAL"],
  [/탈북|북한이탈/, "NORTH_DEFECTOR"],
  [/외국인|난민/, "FOREIGN"],
  [/피해자/, "VICTIM"],
];
/** 요건 줄들 중 이 가구 무리와 다른 대상 무리를 말하는 줄이 있는가 */
const hasOtherGroup = (lines: string[], self: string, mine: string[]) =>
  lines.some((x) => x !== self && ALT_GROUPS.some(([re, id]) => re.test(x) && !mine.includes(id)));

const QUALIFIERS: [RegExp, (c: Condition[]) => boolean][] = [
  [/채권|채무|양육비를\s*(?:받지|지급받지)/, () => false],
  [/난임|체외수정|인공수정|시술/, () => false],
  [/보호대상|위탁|학대|피해|미등록|입양|시설\s*입소|쉼터|보호\s*종료|자립/, () => false],
  // 국적 요건과 외국인·난민 특례는 '아이 국적' 한 질문으로 (한국 국적이면 특례 문장은 상관없음)
  [/국적|난민|외국인|특별기여자/, (c) => c.some((x) => x.kind === "CITIZEN")],
  [/결혼\s*이주|이주민/, () => false],
  [/어린이집\s*(?:을\s*)?(?:이용|재원|다니)|유치원\s*(?:이용|재원|다니)|미취원|재원/, (c) => c.some((x) => x.kind === "CHILDCARE")],
  [/이용\s*(?:중인|하는|아동|하지\s*않|안\s*하)|이용자|미이용|신청\s*가정|이용\s*가정/, (c) => c.some((x) => x.kind === "CHILDCARE")],
  [/(?:양육수당|부모급여|아동수당)[^.,]{0,8}(?:받|수급|지원받)|수당\s*수급/, () => false],
  [/피보험|고용보험/, (c) => c.some((x) => x.kind === "INSURED")],
  [/직장인|근로|사업주|재직|취업|자영업|농업인|어업인|농어업|질병|부재|양육\s*공백/, () => false],
  [/출산\s*가정|출산한|출산\s*가구|출생아|신생아|산모|분만|해산/, (c) => c.some((x) => x.kind === "APPLY_PERIOD")],
  [/위기|긴급/, () => false],
  [/조부모|손주|손자녀/, () => false],
  [/초등학생|중학생|고등학생|재학|입학|학교|학생|신입생|초\s*[·.]?\s*중|중\s*[·.]?\s*고|청소년|장학/, () => false],
  [/혼인|결혼|대출|주택|전세|임대/, () => false],
  // 임신 주수·거주 시작 시점처럼 앱이 모르는 정보
  [/\d+\s*주\s*(?:이상|이내|이후|미만|~|부터)|임신\s*주수|\d+\s*~\s*\d+\s*주/, () => false],
  [/전부터[^.]{0,20}(?:주민등록|주소|거주)|계속\s*(?:하여\s*)?(?:거주|주민등록)|이상\s*주소/, (c) => c.some((x) => x.kind === "RESIDENCE_DURATION")],
  [/교육급여|체험학습|급식/, () => false],
  [/결식|소년\s*[·.]?\s*소녀\s*가정|독거|노인|어르신/, () => false],
  [/출생\s*순위|첫째|둘째|셋째|넷째|다자녀|[23]\s*명\s*이상의?\s*(?:\(손\))?자녀|자녀가?\s*[23]\s*명|\d\s*\(손\)\s*자녀/, (c) => c.some((x) => x.kind === "HOUSEHOLD" && x.households?.includes("MULTI_CHILD"))],
  [/한부모|미혼|조손/, (c) => c.some((x) => x.kind === "HOUSEHOLD" && x.households?.includes("SINGLE_PARENT"))],
  [/장애/, (c) => c.some((x) => x.kind === "HOUSEHOLD" && x.households?.includes("DISABLED"))],
  [/다문화/, (c) => c.some((x) => x.kind === "HOUSEHOLD" && x.households?.includes("MULTICULTURAL"))],
  [/수급자|수급권|차상위|기초생활|저소득|생계\s*곤란/, (c) => c.some((x) => (x.kind === "HOUSEHOLD" && x.households?.includes("LOW_INCOME")) || x.kind === "INCOME")],
  [/소득\s*인정액|건강보험료|재산|자산/, (c) => c.some((x) => x.kind === "INCOME")],
  [/임산부|임신부|임신\s*중/, (c) => c.some((x) => x.kind === "PREGNANCY")],
  [/농어촌|읍[·.]?\s*면\s*지역|도서\s*지역/, () => false],
  [/보훈|국가유공|탈북|북한이탈|군인|군\s*복무/, () => false],
];

/** 원문 지원대상·선정기준에서 규칙으로 덮지 못한 특수 요건 (있으면 '충족' 확정 금지) */
export function uncoveredRequirements(p: PolicyText, conds: Condition[]): string[] {
  const req = [...sentences(p.target), ...sentences(p.criteria)].filter(
    (x) =>
      !/해당\s*없음|지원\s*대상과\s*동일|제한\s*없음|기준\s*없음|누구나/.test(x) &&
      // '「국적법」에 따른 복수국적자 포함'처럼 대상을 넓히는 줄
      !/포함\s*(?:\([^)]*\))?\s*$/.test(x) &&
      // 대상을 넓히는 문장('외국인도 … 지원 가능')과 예시 줄('예) …')은 요건이 아니다
      !/도\s[^.]{0,30}(?:지원|신청|이용)\s*(?:이\s*)?가능/.test(x) &&
      !/^\s*예\s*\)/.test(x) &&
      !NOT_REQUIREMENT.test(x),
  );
  const out: string[] = [];
  for (const x of req) for (const [re, covered] of QUALIFIERS) if (re.test(x) && !covered(conds)) out.push(x);
  // 서비스 이름에 드러나는 대상(시설·출산·조부모 등)도 같은 기준으로
  const NAME_ONLY = /어린이집|유치원|급간식|보육교직원|교사|시설\s*운영|산모|출산|신생아|출생|조부모|손주|난임|위탁|입양|한부모|장애|다문화|장학|학생|소년|소녀|교복|급식|결혼|대출/;
  if (NAME_ONLY.test(p.name)) for (const [re, covered] of QUALIFIERS) if (re.test(p.name) && !covered(conds)) out.push(`(서비스 이름) ${p.name}`);
  if (/어린이집|유치원|급간식|보육교직원|교사/.test(p.name)) out.push(`(서비스 이름) ${p.name}`);
  return [...new Set(out)];
}

/** 구비서류 (신청방법의 '구비서류:' 부분 또는 '제출서류' 문장) */
export function extractDocs(p: PolicyText): string[] {
  const text = (p.howToApply || "").replace(/\r/g, "");
  const seg = text.match(/(?:구비\s*서류|제출\s*서류|준비\s*서류)\s*[:：]?\s*([\s\S]{0,600})/);
  if (!seg) return [];
  return [
    ...new Set(
      seg[1]
        .split(/\n|,|·|;|\(\s*[ⅰ-ⅹivx\d]+\s*\)|[ⅰ-ⅹ]\)|\d\)|○|-\s/)
        .map((x) => x.replace(/^[\s*※]+|[\s.]+$/g, "").replace(/\s+/g, " "))
        .filter((x) => x.length >= 2 && x.length <= 40 && !/해당\s*없음|신청\s*방법/.test(x)),
    ),
  ].slice(0, 8);
}

export function applyChannel(p: PolicyText): RuleVerdict["channel"] {
  const t = `${p.howToApply} ${p.content}`;
  const online = Boolean(p.onlineUrl) || /온라인|복지로|정부24|인터넷|홈페이지|누리집/.test(t);
  const visit = /방문|주민센터|행정복지센터|읍[·.]?면[·.]?동|구청|시청/.test(t);
  return { online, visit, note: online && visit ? "온라인 또는 방문" : online ? "온라인" : visit ? "방문" : "담당 기관 문의" };
}

// --- 원문 지역명 (주소·주민등록·거주와 함께 쓰인 것만) ---
const REGION_CUE = /주소|주민등록|거주|관내|전입|살고/;
function regionConds(p: PolicyText, dict?: RegionDict): Condition[] {
  if (!dict) return [];
  const req = [...sentences(p.target), ...sentences(p.criteria)];
  for (const s of req) {
    if (!REGION_CUE.test(s)) continue;
    const found: string[] = [];
    let rest = s;
    for (const [name, code] of dict.names) {
      if (rest.includes(name)) {
        found.push(code);
        rest = rest.split(name).join(" ");
      }
    }
    if (found.length) {
      // 시도+시군구가 함께 나오면 시군구(더 좁은 것)만
      const codes = [...new Set(found)].filter((c) => !found.some((o) => o !== c && o.startsWith(c)));
      return [{ kind: "RESIDENCE_REGION", label: "원문 지역 거주", regions: codes, evidence: s.slice(0, 160), strict: !EXCEPTION.test(s) && !/등\s|인근|주변|포함/.test(s) }];
    }
  }
  return [];
}

// --- 신청 기간 (YYYY. M. D. ~ YYYY. M. D.) ---
const DATE = "(20\\d{2})\\s*[.\\-/년]\\s*(\\d{1,2})\\s*[.\\-/월]\\s*(\\d{1,2})\\s*일?\\.?";
const WINDOW = new RegExp(`${DATE}\\s*(?:\\([^)]*\\))?\\s*[~∼～\\-–]\\s*(?:(20\\d{2})\\s*[.\\-/년]\\s*)?(\\d{1,2})\\s*[.\\-/월]\\s*(\\d{1,2})`);
const ymd = (y: string, m: string, d: string) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
function windowConds(p: PolicyText): Condition[] {
  // 날짜의 '.' 에서 문장이 잘리지 않도록 줄 단위로 본다
  const lines = [p.target, p.criteria, p.howToApply, p.content].flatMap((t) => (t || "").replace(/\r/g, "").split(/\n|(?=○)|(?=※)/)).map((x) => x.replace(/\s+/g, " ").trim());
  for (const s of lines) {
    if (!/신청|접수|모집/.test(s) || /출생|태어난|출산일|혼인|입양일/.test(s) || /상시|연중|수시/.test(s)) continue;
    const m = s.match(WINDOW);
    if (!m) continue;
    const from = ymd(m[1], m[2], m[3]);
    const to = ymd(m[4] ?? m[1], m[5], m[6]);
    if (to < from) continue;
    return [{ kind: "APPLY_WINDOW", label: `신청 기간 ${from} ~ ${to}`, from, to, evidence: s.slice(0, 160), strict: !EXCEPTION.test(s) && !/예정|변경|연장/.test(s) }];
  }
  return [];
}

/** 정책 원문 → 규칙 묶음 (정책 본문이 같으면 결과도 같다) */
export function compilePolicy(p: PolicyText, dict?: RegionDict): CompiledRules {
  const conds = [...extractConditions(p), ...regionConds(p, dict), ...windowConds(p)];
  return { conds, uncovered: uncoveredRequirements(p, conds), docs: extractDocs(p), channel: applyChannel(p) };
}

/** 색인에 넣을 만큼 줄인 규칙 묶음 (근거 문장·목록을 짧게) */
export function compactRules(r: CompiledRules): CompiledRules {
  return {
    conds: r.conds.map((c) => ({ ...c, evidence: c.evidence.slice(0, 90) })),
    uncovered: r.uncovered.slice(0, 2).map((x) => x.slice(0, 80)),
    docs: r.docs.slice(0, 5),
    channel: r.channel,
  };
}

const q = (c: Condition): string => {
  switch (c.kind) {
    case "INCOME":
      return `'${c.label}' 조건이 있어요. 가구 소득이 이 기준 안에 드시나요?`;
    case "HOUSEHOLD":
      return `'${c.label}' 가정이 대상이라고 적혀 있어요. 해당되시나요?`;
    case "PREGNANCY":
      return "임신 중인 분이 대상이라고 적혀 있어요. 해당되시나요?";
    case "RESIDENCE_DURATION":
      return `'${c.label}' 조건이 있어요. 해당되시나요?`;
    case "RESIDENCE_LOCAL":
      return "해당 지역에 주민등록하고 사시는 분이 대상이에요. 해당되시나요?";
    case "AGE":
      return `'${c.label}' 아이가 대상이에요. 아이 나이를 알려 주시겠어요?`;
    case "PARENT_AGE":
      return `신청하는 분의 나이 조건('${c.label}')이 있어요. 해당되시나요?`;
    case "APPLY_PERIOD":
      return `'${c.label}'이라고 적혀 있어요. 신청 기한 안이신가요?`;
    case "RESIDENCE_REGION":
      return "원문에 적힌 지역에 주민등록하고 사시나요?";
    case "APPLY_WINDOW":
      return `${c.label}이에요. 신청할 수 있는 때인지 확인해 주세요.`;
    case "CHILDCARE":
      return "아이가 어린이집·유치원에 다니나요?";
    case "INSURED":
      return "부모님 중 고용보험에 가입된 분이 있나요?";
    case "CITIZEN":
      return "아이가 대한민국 국적인가요?";
  }
};

/** 조건 하나 판정 (UNKNOWN 이면 원인·빠진 가족 정보도) */
function judge(c: Condition, f: FamilyContext): CondResult {
  const r = (status: CondStatus, cause?: CheckCause, missing?: FamilyField): CondResult => {
    const downgraded = status === "NOT_MET" && !c.strict;
    const st: CondStatus = downgraded ? "UNKNOWN" : status;
    return {
      ...c,
      status: st,
      ...(st !== "MET" ? { question: q(c) } : {}),
      ...(st === "UNKNOWN" ? { cause: downgraded ? "COMPLEX" : (cause ?? "COMPLEX"), ...(missing && !downgraded ? { missing } : {}) } : {}),
    };
  };
  switch (c.kind) {
    case "AGE": {
      if (!f.childMonths.length) return r("UNKNOWN", "INFO_MISSING", "child");
      const ok = f.childMonths.some((m) => (c.minMonths ?? 0) <= m && m <= (c.maxMonths ?? Infinity));
      return r(ok ? "MET" : "NOT_MET");
    }
    case "INCOME": {
      const b = BRACKET[f.income];
      if (!b || c.maxIncomePct == null) return r("UNKNOWN", "INFO_MISSING", "income");
      if (b[1] <= c.maxIncomePct) return r("MET");
      if (b[0] > c.maxIncomePct) return r("NOT_MET");
      return r("UNKNOWN", "NOT_COLLECTED"); // 구간이 기준선에 걸침 → 정확한 소득 인정액은 기관이 조회
    }
    case "HOUSEHOLD": {
      if (f.household == null) return r("UNKNOWN", "INFO_MISSING", "household");
      const have = c.households!.filter((h) => f.household!.includes(h));
      // 여러 가구가 함께 나오면 '또는'인지 '그리고'(예: 저소득 한부모)인지 문장만으로 알 수 없다 → 전부 해당할 때만 충족
      if (have.length === c.households!.length) return r("MET");
      if (have.length) return r("UNKNOWN", "COMPLEX");
      return r("NOT_MET");
    }
    case "PREGNANCY":
      return f.pregnant == null ? r("UNKNOWN", "INFO_MISSING", "pregnant") : r(f.pregnant ? "MET" : "NOT_MET");
    case "RESIDENCE_LOCAL":
      // 지역 사업이면 사는 곳이 사업 지역인지로. 전국 사업의 '주민등록·거주' 문장(관내·지역명 없음)은 국내 거주 뜻 → 충족
      if (f.inServiceRegion == null && !/관내|해당\s*지역|시\s*\S*에|군에|구에/.test(c.evidence)) return r("MET");
      return r(f.inServiceRegion === true ? "MET" : f.inServiceRegion === false && c.strict ? "NOT_MET" : "UNKNOWN", "NOT_COLLECTED");
    case "RESIDENCE_REGION": {
      const mine = f.regionCodes ?? [];
      if (!mine.length) return r("UNKNOWN", "NOT_COLLECTED");
      const ok = c.regions!.some((g) => mine.some((m) => m === g || m.startsWith(g)));
      return r(ok ? "MET" : "NOT_MET");
    }
    case "RESIDENCE_DURATION":
    case "PARENT_AGE":
      return r("UNKNOWN", "NOT_COLLECTED");
    case "APPLY_PERIOD": {
      if (!f.childMonths.length || c.months == null) return r("UNKNOWN", "INFO_MISSING", "child");
      // 가장 어린 아이 기준. 개월 수가 대략값이라 경계 1개월은 확인 필요로
      const youngest = Math.min(...f.childMonths);
      if (youngest < c.months) return r("MET");
      if (youngest > c.months + 1) return r("NOT_MET");
      return r("UNKNOWN", "COMPLEX");
    }
    case "CHILDCARE":
      if (f.childcare == null) return r("UNKNOWN", "INFO_MISSING", "childcare");
      return r(f.childcare === c.expect ? "MET" : "NOT_MET");
    case "CITIZEN":
      if (f.citizen == null) return r("UNKNOWN", "INFO_MISSING", "citizen");
      return r(f.citizen === c.expect ? "MET" : "NOT_MET");
    case "INSURED":
      if (f.insured == null) return r("UNKNOWN", "INFO_MISSING", "insured");
      return r(f.insured === c.expect ? "MET" : "NOT_MET");
    case "APPLY_WINDOW": {
      if (!f.today) return r("UNKNOWN", "TIMING");
      if (f.today > c.to!) return r("NOT_MET"); // 신청 기간 지남
      if (f.today < c.from!) return r("UNKNOWN", "TIMING"); // 아직 시작 전
      return r("MET");
    }
  }
}

const CAUSE_ORDER: CheckCause[] = ["INFO_MISSING", "NOT_COLLECTED", "COMPLEX", "TIMING", "UNPARSED"];

/** 규칙 묶음 × 가족 정보 → 2단계 판정 (모델 호출 없음) */
export function evaluateRules(rules: CompiledRules, f: FamilyContext): RuleVerdict {
  const raw = [...rules.conds];
  // 지역 사업(공공데이터 지역 정보)인데 사는 곳이 그 지역 밖이면 거주 조건 불충족
  if (f.inServiceRegion === false && !raw.some((c) => c.kind === "RESIDENCE_LOCAL"))
    raw.push({ kind: "RESIDENCE_LOCAL", label: "사업 지역 거주", evidence: "사업 대상 지역(공공데이터 지역 정보)", strict: true });
  const conditions = raw.map((c) => judge(c, f));
  const notMet = conditions.some((c) => c.status === "NOT_MET");
  const unknown = conditions.filter((c) => c.status === "UNKNOWN");
  // 읽지 못한 요건 문장이 있으면(고용보험 가입·한부모·어린이집 미이용 등) '충족' 확정 금지
  const uncovered = rules.uncovered;
  const noRules = conditions.length === 0;
  const verdict: Verdict = notMet ? "INELIGIBLE" : conditions.length && !unknown.length && !uncovered.length ? "ELIGIBLE" : "NEEDS_CONFIRMATION";
  const extra = !notMet && uncovered.length ? [`원문의 다른 조건('${uncovered[0].slice(0, 40)}${uncovered[0].length > 40 ? "…" : ""}')에도 해당되시나요?`] : [];
  const causes = new Set<CheckCause>([...unknown.map((c) => c.cause!), ...(uncovered.length ? (["NOT_COLLECTED"] as CheckCause[]) : []), ...(noRules ? (["UNPARSED"] as CheckCause[]) : [])]);
  return {
    verdict,
    conditions,
    uncovered: uncovered.map((x) => x.slice(0, 120)).slice(0, 3),
    // 정책 하나에 대한 질문 (목록 화면은 가족 단위로 모아 한 번만 묻는다: listBenefits.familyQuestions)
    questions: [...new Set([...unknown.map((c) => c.question!).filter(Boolean), ...extra])].slice(0, 2),
    requiredDocs: rules.docs,
    channel: rules.channel,
    noRules,
    checkCause: verdict === "NEEDS_CONFIRMATION" ? (CAUSE_ORDER.find((c) => causes.has(c)) ?? "UNPARSED") : null,
    missingInfo: [...new Set(unknown.map((c) => c.missing).filter((m): m is FamilyField => Boolean(m)))],
  };
}

/** 정책 1건 × 가족 정보 → 2단계 판정 (LLM 0회) */
export function evaluatePolicy(p: PolicyText, f: FamilyContext, dict?: RegionDict): RuleVerdict {
  return evaluateRules(compilePolicy(p, dict), f);
}

/** 불충족 조건 → 신청 작업의 자격 불충족 사유 (B2G 분류) */
export function ineligibleReason(v: RuleVerdict): "AGE" | "INCOME" | "HOUSEHOLD" | "RESIDENCY" | "PERIOD_CLOSED" | undefined {
  const c = v.conditions.find((x) => x.status === "NOT_MET");
  if (!c) return undefined;
  if (c.kind === "APPLY_WINDOW") return "PERIOD_CLOSED";
  if (c.kind === "AGE" || c.kind === "APPLY_PERIOD") return "AGE";
  if (c.kind === "INCOME") return "INCOME";
  if (c.kind === "HOUSEHOLD" || c.kind === "PREGNANCY") return "HOUSEHOLD";
  return "RESIDENCY";
}
