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

export type CondKind = "AGE" | "INCOME" | "HOUSEHOLD" | "PREGNANCY" | "RESIDENCE_LOCAL" | "RESIDENCE_DURATION" | "APPLY_PERIOD";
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
}

export interface CondResult extends Condition {
  status: CondStatus;
  /** UNKNOWN 일 때 물어볼 질문 (원문 근거) */
  question?: string;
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
}

export interface PolicyText {
  name: string;
  target: string;
  criteria: string;
  content: string;
  howToApply: string;
  onlineUrl?: string | null;
}

const EXCEPTION = /다만|단,|단\s|예외|제외|불구|경우에\s*한해|에\s*한함/;
const NOT_REQUIREMENT = /우선|가산|우대|추가\s*지원|추가지원|가점|차등/;
const sentences = (t: string) =>
  (t || "")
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
  if (r) {
    const min = toMonths(+r[1], r[2] ?? r[4], "min");
    const max = toMonths(+r[3], r[4], r[5] === "미만" ? "maxExcl" : "maxIncl");
    if (max >= min) return { minMonths: min, maxMonths: max, label: `${r[0].replace(/\s+/g, " ").trim()}` };
  }
  const mx = s.match(MAX);
  const mn = s.match(MIN);
  if (!mx && !mn) return null;
  const out: Pick<Condition, "minMonths" | "maxMonths" | "label"> = { label: [mn?.[0], mx?.[0]].filter(Boolean).join(" ~ ").replace(/\s+/g, " ").trim() };
  if (mn) out.minMonths = toMonths(+mn[1], mn[2], mn[3] === "초과" ? "maxIncl" : "min") + (mn[3] === "초과" && mn[2] === "개월" ? 1 : 0);
  if (mx) out.maxMonths = toMonths(+mx[1], mx[2], mx[3] === "미만" ? "maxExcl" : "maxIncl");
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
  [/다자녀|셋째|세\s*자녀|3자녀/, "MULTI_CHILD", "다자녀"],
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
    const a = ageFrom(s);
    if (a) {
      out.push({ kind: "AGE", ...a, evidence: s.slice(0, 160), strict: !anyException && !/등\s/.test(s) });
      break;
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
    const open = /등\s*(?:양육|돌봄|가정|가구|$)|등\s/.test(s) || hit.length > 1;
    out.push({
      kind: "HOUSEHOLD",
      label: hit.map((h) => h[2]).join("·") + (open ? " 등" : ""),
      households: hit.map((h) => h[1]),
      evidence: s.slice(0, 160),
      strict: !open && !anyException,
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
  const local = req.find((s) => /관내|주민등록.*거주|거주하는|거주\s*중인/.test(s) && !dur?.[0].includes(s));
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
  return out;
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
    case "APPLY_PERIOD":
      return `'${c.label}'이라고 적혀 있어요. 신청 기한 안이신가요?`;
  }
};

/** 조건 하나 판정 */
function judge(c: Condition, f: FamilyContext): CondResult {
  const r = (status: CondStatus): CondResult => ({ ...c, status: status === "NOT_MET" && !c.strict ? "UNKNOWN" : status, ...(status !== "MET" ? { question: q(c) } : {}) });
  switch (c.kind) {
    case "AGE": {
      if (!f.childMonths.length) return r("UNKNOWN");
      const ok = f.childMonths.some((m) => (c.minMonths ?? 0) <= m && m <= (c.maxMonths ?? Infinity));
      return r(ok ? "MET" : "NOT_MET");
    }
    case "INCOME": {
      const b = BRACKET[f.income];
      if (!b || c.maxIncomePct == null) return r("UNKNOWN");
      if (b[1] <= c.maxIncomePct) return r("MET");
      if (b[0] > c.maxIncomePct) return r("NOT_MET");
      return r("UNKNOWN"); // 구간이 기준선에 걸침
    }
    case "HOUSEHOLD": {
      if (f.household == null) return r("UNKNOWN");
      if (c.households!.some((h) => f.household!.includes(h))) return r("MET");
      return r("NOT_MET");
    }
    case "PREGNANCY":
      return r(f.pregnant == null ? "UNKNOWN" : f.pregnant ? "MET" : "NOT_MET");
    case "RESIDENCE_LOCAL":
      return r(f.inServiceRegion === true ? "MET" : "UNKNOWN");
    case "RESIDENCE_DURATION":
      return r("UNKNOWN");
    case "APPLY_PERIOD": {
      if (!f.childMonths.length || c.months == null) return r("UNKNOWN");
      // 가장 어린 아이 기준. 개월 수가 대략값이라 경계 1개월은 확인 필요로
      const youngest = Math.min(...f.childMonths);
      if (youngest < c.months) return r("MET");
      if (youngest > c.months + 1) return r("NOT_MET");
      return r("UNKNOWN");
    }
  }
}

/** 정책 1건 × 가족 정보 → 2단계 판정 (LLM 0회) */
export function evaluatePolicy(p: PolicyText, f: FamilyContext): RuleVerdict {
  const conditions = extractConditions(p).map((c) => judge(c, f));
  const notMet = conditions.some((c) => c.status === "NOT_MET");
  const unknown = conditions.filter((c) => c.status === "UNKNOWN");
  const verdict: Verdict = notMet ? "INELIGIBLE" : conditions.length && !unknown.length ? "ELIGIBLE" : "NEEDS_CONFIRMATION";
  return {
    verdict,
    conditions,
    questions: [...new Set(unknown.map((c) => c.question!).filter(Boolean))].slice(0, 2),
    requiredDocs: extractDocs(p),
    channel: applyChannel(p),
    noRules: conditions.length === 0,
  };
}

/** 불충족 조건 → 신청 작업의 자격 불충족 사유 (B2G 분류) */
export function ineligibleReason(v: RuleVerdict): "AGE" | "INCOME" | "HOUSEHOLD" | "RESIDENCY" | undefined {
  const c = v.conditions.find((x) => x.status === "NOT_MET");
  if (!c) return undefined;
  if (c.kind === "AGE" || c.kind === "APPLY_PERIOD") return "AGE";
  if (c.kind === "INCOME") return "INCOME";
  if (c.kind === "HOUSEHOLD" || c.kind === "PREGNANCY") return "HOUSEHOLD";
  return "RESIDENCY";
}
