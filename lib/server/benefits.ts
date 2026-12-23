// 혜택 탭 서버: (1) 수집 배치가 만든 services 를 가벼운 색인으로 묶어 두고 (2) 회원의 선택 정보로 1차 후보를 고른다.
// 회원이 알려 준 가구·소득·임신 정보는 benefit_profiles/{uid} 에 볼트(KMS 봉투 암호화)로만 저장한다.
import { aadFor, decryptField, encryptField, type EncryptedField } from "@/crypto/vault";
import { FINAL_NOTICE } from "@/eligibility";
import { compactRules, compilePolicy, evaluateRules, type CompiledRules, type FamilyContext, type FamilyField, type RuleVerdict } from "@/eligibility/rules";
import { regionDict } from "./regionDict";
import {
  EMPTY_BENEFIT_PROFILE,
  HOUSEHOLD_OPTIONS,
  validateBenefitProfile,
  type BenefitDetail,
  type BenefitItem,
  type BenefitProfile,
  type BenefitsResponse,
  type OnceAnswers,
} from "@/lib/benefits";
import { currentMonths } from "@/lib/profile";
import { cleanUrl } from "./benefitLink";
import { HttpError } from "./http";
import { SERVICES, sourceAsOf, type StoredService } from "./services";
import { store } from "./store";
import { getProfile } from "./users";
import { serverVault, userScope } from "./vault";

export const BENEFIT_PROFILES = "benefit_profiles";
const INDEX = "services_index";
const CHUNK = 400;

/** 색인 한 줄 (목록·판정에 필요한 값만) */
export interface IndexItem {
  id: string;
  source: BenefitItem["source"];
  name: string;
  agency: string;
  summary: string;
  field: string;
  regionCodes: string[];
  /** 같은 사업의 지역 변형들이 걸친 시군구 (보조금24) */
  variantRegions: string[];
  ageMin: number | null;
  ageMax: number | null;
  householdTags: string[];
  incomeBrackets: string[];
  asOf: string;
  registeredYmd: string;
  firstSeenAt: string;
  /** 2단계 규칙 묶음 (정책 원문에서 한 번 뽑아 둔 것). 예전 색인에는 없다 → 1차 판정만 */
  rules?: CompiledRules;
}

// --- 영유아 부모에게 해당하는 사업만 (보육·교육 분야에는 대학 장학금 등도 섞여 있다) ---
const CHILD = /영유아|영아|유아|아동|어린이|아이|자녀|보육|육아|양육|출산|출생|임신|임산부|산모|신생아|돌봄|유치원|어린이집|다자녀|난임|입양|한부모|초등|가정양육|첫만남|부모급여/;
const NOT_CHILD = /대학|대학생|중학|고등학|고교|청소년|학자금|평생교육|노인|어르신|청년|군인|농업인|어업인/;
export function isForYoungFamilies(s: Pick<StoredService, "name" | "target" | "field">): boolean {
  const head = `${s.name} ${s.field}`;
  const text = `${head} ${s.target}`;
  if (!CHILD.test(text)) return false;
  // 시설·사업주·종사자 대상 (원천에서 '개인'으로 잘못 분류된 것)
  if (/설치\s?지원|운영비|인건비|시설개선|환경개선|종사자|보육교사|교직원|원장|사업주|기관 평가/.test(s.name)) return false;
  // 이름·분야가 확실히 다른 대상이고, 이름에 아이 관련 말이 없으면 뺀다
  return !(NOT_CHILD.test(s.name) && !CHILD.test(s.name));
}

const clip = (t: string, n: number) => {
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

// 보조금24 지원조건은 '해당되는 대상' 표시다. 보편 사업은 소득 5구간 전부·특수 가구 유형 여러 개에 Y 가 붙는다.
const ALL_INCOME = ["MEDIAN_0_50", "MEDIAN_51_75", "MEDIAN_76_100", "MEDIAN_101_200", "MEDIAN_200_UP"];
const GENERIC_HOUSEHOLD = new Set(["WORKER", "JOB_SEEKER"]);
/** 소득 5구간이 모두면 '조건 없음' */
export const effectiveIncome = (b: string[]) => (ALL_INCOME.every((x) => b.includes(x)) ? [] : b);
/** 특수 가구 유형이 1~3개일 때만 '그 가구 한정' 사업으로 본다 (근로자·구직자 표시는 제한으로 보지 않는다) */
export const effectiveHousehold = (t: string[]) => {
  const special = t.filter((x) => !GENERIC_HOUSEHOLD.has(x));
  return special.length >= 1 && special.length <= 3 ? special : [];
};

export function toIndexItem(s: StoredService & { id?: string; firstSeenAt?: string; registeredYmd?: string; regionLabel?: string | null }): IndexItem {
  return {
    id: s.id ?? `${s.source}_${s.serviceId}`,
    source: s.source,
    name: s.name,
    agency: s.agency,
    summary: clip(s.content || s.target, 110),
    field: s.field,
    regionCodes: s.regionCodes,
    variantRegions: [...new Set((s.variants ?? []).flatMap((v) => v.regionCodes))],
    ageMin: s.ageMinMonths,
    ageMax: s.ageMaxMonths,
    householdTags: effectiveHousehold(s.householdTags),
    incomeBrackets: effectiveIncome(s.incomeBrackets),
    asOf: sourceAsOf(s),
    registeredYmd: s.registeredYmd ?? "",
    firstSeenAt: s.firstSeenAt ?? s.collectedAt,
    rules: compactRules(compilePolicy({ name: s.name, target: s.target, criteria: s.criteria, content: s.content, howToApply: s.howToApply, onlineUrl: s.onlineUrl ?? null }, regionDict())),
  };
}

/** 수집 배치 끝에 부른다: 부모 대상·영유아 관련 사업만 400개씩 묶어 저장 */
export async function buildBenefitIndex(now = new Date()): Promise<{ items: number; chunks: number }> {
  const s = store();
  const all = (await s.list<StoredService & { id: string }>(SERVICES)).filter((x) => x.audience !== "PROVIDER" && isForYoungFamilies(x));
  const items = all.map(toIndexItem).sort((a, b) => a.id.localeCompare(b.id));
  const prevMeta = await s.get<{ chunks: number; firstSyncAt?: string }>(INDEX, "meta");
  const chunks = Math.ceil(items.length / CHUNK);
  await s.setMany(
    INDEX,
    Array.from({ length: chunks }, (_, i) => [`chunk_${i}`, { items: items.slice(i * CHUNK, (i + 1) * CHUNK) }] as [string, Record<string, unknown>]),
  );
  for (let i = chunks; i < (prevMeta?.chunks ?? 0); i++) await s.delete(INDEX, `chunk_${i}`);
  await s.set(INDEX, "meta", { chunks, count: items.length, builtAt: now.toISOString(), firstSyncAt: prevMeta?.firstSyncAt ?? now.toISOString() });
  cache = null;
  return { items: items.length, chunks };
}

let cache: { at: number; items: IndexItem[]; firstSyncAt: string; builtAt: string; complete: boolean } | null = null;
export function resetBenefitIndexCacheForTests() {
  cache = null;
}
/** complete=false: 색인이 아직 없거나 묶음 일부를 읽지 못함 → '찾는 이름이 없다'고 말하면 안 된다 (이때는 캐시하지 않는다) */
export async function loadBenefitIndex(now = Date.now()) {
  if (cache && now - cache.at < 10 * 60_000) return cache;
  const meta = await store().get<{ chunks: number; count?: number; firstSyncAt: string; builtAt: string }>(INDEX, "meta");
  if (!meta) return { at: now, items: [] as IndexItem[], firstSyncAt: "", builtAt: "", complete: false };
  const docs = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => store().get<{ items: IndexItem[] }>(INDEX, `chunk_${i}`)));
  const loaded = { at: now, items: docs.flatMap((d) => d?.items ?? []), firstSyncAt: meta.firstSyncAt, builtAt: meta.builtAt, complete: docs.every(Boolean) };
  if (loaded.complete) cache = loaded;
  return loaded;
}

// --- 판정 ---
export interface MatchContext {
  regionCodes: string[];
  childMonths: number[];
  profile: BenefitProfile;
  now: Date;
  firstSyncAt: string;
  /** 이번 조회에만 쓰는 1회성 답 (저장 안 함) */
  answers?: OnceAnswers;
}

const PREGNANCY = /임신|출산|산모|임산부|난임|태아|산후/;
const SCHOOL = /초등|학생|방과후|늘봄/;
/** 이름에 특정 가구가 드러나는 사업 → 그 가구 상황을 골랐을 때만 '신청 가능' */
const NAMED_TARGETS: [RegExp, string][] = [
  [/한부모|미혼모|조손/, "SINGLE_PARENT"],
  [/장애/, "DISABLED"],
  [/다문화|결혼이민/, "MULTICULTURAL"],
  [/북한이탈|탈북/, "NORTH_DEFECTOR"],
  [/결식|저소득|차상위|기초생활|수급/, "LOW_INCOME"],
  [/보훈|국가유공/, "VETERAN"],
  [/다자녀|셋째|넷째/, "MULTI_CHILD"],
];
/** 가구 선택지로 가릴 수 없는 특수 대상 (위탁·보호 아동 등) → 늘 원문 확인 */
const SPECIAL_TARGET = /위탁|학대|보호대상|요보호|아동보호|보호비|시설아동|쉼터|자립|입양|보호종료/;
/** 이름만 봐도 영유아 가정 혜택인 것 */
const CHILD_NAME = /아동|영유아|영아|유아|보육|양육|육아|출산|임신|아이|어린이|부모급여|첫만남|다자녀|돌봄|산모|신생아/;
/** 부모가 신청하는 육아 사업 이름 */
const PARENTING_NAME = /육아|양육|한부모|출산|임신/;
/** 돈·서비스 혜택 말 */
const BENEFIT_NAME = /수당|급여|지원금|바우처|보육료|감면|할인|이용권|장려금|지원/;
/** 견학·행사·공모처럼 혜택보다 프로그램에 가까운 것 */
const PROGRAM_NAME = /견학|체험|축제|행사|공모|대회|캠프|강좌|강연|교육과정|전시|투어/;
const ymdDays = (ymd: string, now: Date) => (/^\d{8}$/.test(ymd) ? (now.getTime() - Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))) / 86_400_000 : Infinity);

/** 판정용 가족 정보 (목록·상세·신청 작업이 같은 값을 쓴다) */
export function familyContext(ctx: Pick<MatchContext, "regionCodes" | "childMonths" | "profile" | "now" | "answers">, inServiceRegion: boolean | null): FamilyContext {
  const p = ctx.profile;
  return {
    childMonths: ctx.childMonths,
    pregnant: p.pregnant,
    household: p.household,
    // 1차 판정과 같게: 기초생활·차상위를 골랐는데 소득을 모르면 50% 이하로 본다
    income: p.income === "UNKNOWN" && p.household?.includes("LOW_INCOME") ? "MEDIAN_0_50" : p.income,
    inServiceRegion,
    regionCodes: ctx.regionCodes,
    today: new Date(ctx.now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10),
    childcare: ctx.answers?.childcare ?? null,
    insured: ctx.answers?.insured ?? null,
    citizen: ctx.answers?.citizen ?? null,
  };
}

/** 1차 후보 판정. null = 해당 없음 (목록에서 뺀다) */
export function classify(it: IndexItem, ctx: MatchContext): BenefitItem | null {
  const { profile: p, childMonths } = ctx;
  const checks: string[] = [];

  // 지역: 전국 사업이거나, 내 시군구(또는 지역 변형)가 들어 있어야 한다
  const inRegion = (codes: string[]) => codes.some((c) => ctx.regionCodes.includes(c));
  const local = it.regionCodes.length > 0 && inRegion(it.regionCodes);
  const variantLocal = inRegion(it.variantRegions);
  if (it.regionCodes.length > 0 && !local && !variantLocal) return null;
  // 시군구 몇 개에만 걸친 사업 = 우리 동네, 시·도 전체처럼 넓으면 우리 시·도
  const scope: BenefitItem["scope"] = variantLocal || (local && it.regionCodes.length <= 5) ? "SIGUNGU" : local ? "SIDO" : "NATIONAL";

  // 학령기(초등·학생) 사업은 만 6세(72개월) 이상 아이가 있을 때만
  if (SCHOOL.test(it.name) && childMonths.length > 0 && !childMonths.some((m) => m >= 72)) return null;

  // 연령 (개월). 보조금24 의 만 18세 이상 표시는 아이가 아니라 신청하는 부모의 나이다 (출산지원금·첫만남이용권·육아휴직급여).
  // 임신·출산·육아 사업이면 아이 나이로 거르지 않는다. 그 밖(장학금·직업훈련 등)은 지금처럼 뺀다
  const parentAge = it.ageMin !== null && it.ageMin >= 216 && !/장학|대학|학점/.test(it.name) && (PREGNANCY.test(`${it.name} ${it.field}`) || PARENTING_NAME.test(it.name));
  if (it.ageMin !== null && !parentAge) {
    const fits = childMonths.some((m) => it.ageMin! <= m && m <= (it.ageMax ?? Infinity));
    if (!fits && !(p.pregnant && it.ageMin === 0)) {
      if (childMonths.length > 0 || p.pregnant === false) return null;
      checks.push("아이 나이");
    }
  }

  // 임신·출산 사업: 임신 중이거나 24개월 이하 아이가 있을 때
  if (PREGNANCY.test(`${it.name} ${it.field}`)) {
    const young = childMonths.some((m) => m <= 24);
    if (!p.pregnant && !young) {
      if (p.pregnant === null && childMonths.length === 0) checks.push("임신 여부");
      else return null;
    }
  }

  // 가구 조건 (조건이 있는 사업만)
  if (it.householdTags.length > 0) {
    if (p.household === null) checks.push("가구 상황");
    else {
      const mine = p.household.flatMap((h) => HOUSEHOLD_OPTIONS.find((o) => o.id === h)?.tags ?? []);
      if (!it.householdTags.some((t) => (mine as string[]).includes(t))) return null;
    }
  }

  // 이름에 드러난 대상 가구
  const named = NAMED_TARGETS.filter(([re]) => re.test(it.name)).map(([, tag]) => tag);
  if (named.length > 0) {
    if (p.household === null) checks.push("대상 가구");
    else if (!named.some((t) => (p.household as string[]).includes(t))) return null;
  }
  if (SPECIAL_TARGET.test(it.name)) checks.push("대상 조건");

  // 소득 조건 (기초생활·차상위를 골랐는데 소득을 모르면 50% 이하로 본다)
  if (it.incomeBrackets.length > 0) {
    const income = p.income === "UNKNOWN" && p.household?.includes("LOW_INCOME") ? "MEDIAN_0_50" : p.income;
    if (income === "UNKNOWN") checks.push("소득 구간");
    else if (!it.incomeBrackets.includes(income)) return null;
  }

  const registeredNew = ymdDays(it.registeredYmd, ctx.now) <= 60;
  const seenNew = !!ctx.firstSyncAt && Date.parse(it.firstSeenAt) > Date.parse(ctx.firstSyncAt) + 86_400_000 && ctx.now.getTime() - Date.parse(it.firstSeenAt) <= 30 * 86_400_000;

  const base: BenefitItem = {
    id: it.id,
    source: it.source,
    name: it.name,
    agency: it.agency,
    summary: it.summary,
    local: local || variantLocal,
    scope,
    status: checks.length ? "CHECK" : "ELIGIBLE",
    checks,
    isNew: registeredNew || seenNew,
    asOf: it.asOf,
  };
  if (!it.rules) return base; // 예전 색인: 1차 판정만
  // 2단계(정책 원문 조건)와 합친다: 불충족이면 '조건 안 맞음', 1·2단계 모두 충족일 때만 '신청 가능'
  const v = evaluateRules(it.rules, familyContext(ctx, it.regionCodes.length ? local || variantLocal : null));
  const stage1Missing: FamilyField[] = checks.flatMap((c) => (c === "소득 구간" ? ["income" as const] : c === "가구 상황" || c === "대상 가구" ? ["household" as const] : c === "임신 여부" ? ["pregnant" as const] : c === "아이 나이" ? ["child" as const] : []));
  const missingInfo = [...new Set([...stage1Missing, ...v.missingInfo])];
  if (v.verdict === "INELIGIBLE")
    return { ...base, status: "INELIGIBLE", notMet: v.conditions.filter((c) => c.status === "NOT_MET").map((c) => c.label), missingInfo: [], checkCause: null };
  const eligible = base.status === "ELIGIBLE" && v.verdict === "ELIGIBLE";
  return {
    ...base,
    status: eligible ? "ELIGIBLE" : "CHECK",
    checks: eligible ? [] : [...new Set([...checks, ...v.conditions.filter((c) => c.status === "UNKNOWN").map((c) => c.label)])].slice(0, 4),
    checkCause: eligible ? null : missingInfo.length ? "INFO_MISSING" : (v.checkCause ?? (base.status === "CHECK" ? "COMPLEX" : "UNPARSED")),
    missingInfo,
  };
}

/** 원천이 달라도 같은 사업이면 하나만 (예: 보조금24 "가정양육수당 지원" = 복지로 "가정양육수당 지원사업") */
export const sameBenefitKey = (name: string) =>
  name
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .replace(/\s등\s/g, " ")
    .replace(/지원사업|지원|사업|지급|운영|제공|서비스/g, "")
    .replace(/[\s·.,-]/g, "");

export function dedupe(items: BenefitItem[]): BenefitItem[] {
  const seen = new Set<string>();
  return items.filter((b) => {
    const k = `${sameBenefitKey(b.name)}|${b.scope}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function rank(items: BenefitItem[]): BenefitItem[] {
  const score = (b: BenefitItem) =>
    (b.status === "ELIGIBLE" ? 16 : 0) +
    (CHILD_NAME.test(b.name) ? 6 : 0) +
    (BENEFIT_NAME.test(b.name) ? 2 : 0) -
    (PROGRAM_NAME.test(b.name) ? 6 : 0) +
    (b.scope === "SIGUNGU" ? 3 : b.scope === "SIDO" ? 1 : 0) +
    // 국적만 확인하면 되는 보편 혜택(부모급여·아동수당)은 '신청 가능' 바로 다음
    (b.status === "CHECK" && CHILD_NAME.test(b.name) && b.checks.length > 0 && b.checks.every((c) => c === "대한민국 국적") ? 7 : 0) -
    // 특정 가구·위탁 아동 등 해당 여부를 모르는 사업은 뒤로 (목록에서 빼지는 않는다)
    (b.checks.some((c) => c === "대상 가구" || c === "대상 조건") ? 7 : 0) +
    (b.isNew ? 2 : 0);
  // 같은 점수면 보조금24(상세·온라인 신청 정보가 더 많다)를 먼저 → 중복 제거 때 남는다
  const src = (b: BenefitItem) => (b.source === "GOV24" ? 0 : 1);
  return [...items].sort((a, b) => score(b) - score(a) || src(a) - src(b) || a.name.localeCompare(b.name, "ko"));
}

// --- 회원 선택 정보 (볼트 암호화) ---
const aad = (uid: string) => aadFor("benefit_profiles", "profile", uid);

export async function getBenefitProfile(uid: string): Promise<BenefitProfile> {
  const doc = await store().get<{ enc: EncryptedField<BenefitProfile>; updatedAt: string }>(BENEFIT_PROFILES, uid);
  if (!doc?.enc) return { ...EMPTY_BENEFIT_PROFILE };
  const key = await (await serverVault()).keyFor(userScope(uid));
  return { ...validateBenefitProfile(await decryptField(doc.enc, key, aad(uid))), updatedAt: doc.updatedAt };
}

export async function saveBenefitProfile(uid: string, input: unknown): Promise<BenefitProfile> {
  const p = validateBenefitProfile(input);
  const key = await (await serverVault()).keyFor(userScope(uid));
  const updatedAt = new Date().toISOString();
  await store().set(BENEFIT_PROFILES, uid, { enc: await encryptField(p, key, aad(uid)), updatedAt });
  return { ...p, updatedAt };
}

export async function clearBenefitProfile(uid: string): Promise<void> {
  await store().delete(BENEFIT_PROFILES, uid);
}

/** 관심 동네(행정동 10자리) → 시군구 5자리 */
const sigunguOf = (dongs: string[]) => [...new Set(dongs.map((d) => d.slice(0, 5)).filter((c) => /^\d{5}$/.test(c)))];

/** 부모의 지역 (혜택 탭에서 고른 시군구, 없으면 관심 동네의 시군구) */
export async function myRegionCodes(uid: string): Promise<string[]> {
  const member = await getProfile(uid);
  if (!member) return [];
  const profile = await getBenefitProfile(uid).catch(() => null);
  return profile?.regionCode ? [profile.regionCode] : sigunguOf(member.interestDongs);
}

export async function listBenefits(uid: string, now = new Date(), answers: OnceAnswers = {}): Promise<BenefitsResponse> {
  const member = await getProfile(uid);
  if (!member) throw new HttpError(404, "회원 정보가 없어요");
  const profile = await getBenefitProfile(uid);
  const regionCodes = profile.regionCode ? [profile.regionCode] : sigunguOf(member.interestDongs);
  const childMonths = member.children.map((c) => currentMonths(c, now));
  const idx = await loadBenefitIndex(now.getTime());
  const ctx: MatchContext = { regionCodes, childMonths, profile, now, firstSyncAt: idx.firstSyncAt, answers };
  const all = dedupe(rank(idx.items.flatMap((it) => classify(it, ctx) ?? [])));
  // 원문 조건이 확실히 안 맞는 혜택은 목록에서 빼되 따로 볼 수 있게 (불충족도 근거와 함께)
  const items = all.filter((i) => i.status !== "INELIGIBLE");
  const notMatched = all.filter((i) => i.status === "INELIGIBLE");
  // 같은 가족 정보를 정책마다 묻지 않도록: 어떤 정보를 알려 주면 몇 개 혜택이 판정되는지 한 번에
  const askCount = new Map<FamilyField, number>();
  for (const i of items) for (const f of i.missingInfo ?? []) askCount.set(f, (askCount.get(f) ?? 0) + 1);
  const familyQuestions = [...askCount.entries()].sort((a, b) => b[1] - a[1]).map(([field, count]) => ({ field, count }));
  const run = await store().get<{ lastSuccessAt?: string | null }>("sync_runs", "services");
  return {
    profile,
    used: { regionCodes, childMonths },
    counts: {
      eligible: items.filter((i) => i.status === "ELIGIBLE").length,
      check: items.filter((i) => i.status === "CHECK").length,
      new: items.filter((i) => i.isNew).length,
      notMatched: notMatched.length,
    },
    items,
    notMatched,
    familyQuestions,
    asOf: run?.lastSuccessAt ?? null,
  };
}

/**
 * 자격 판별 2단계 (규칙 엔진, LLM 0회): 정책 원문 조건 × 이 가족 → 조건별 충족·불충족·확인 필요 + 근거·질문·구비서류·신청 경로.
 * 가족 정보는 기본 프로필(아이 개월 수·관심 동네) + 혜택 탭 선택 정보(암호화 저장). 결과는 저장하지 않는다.
 */
export async function eligibilityFor(uid: string, id: string, now = new Date(), answers: OnceAnswers = {}): Promise<RuleVerdict & { name: string; asOf: string }> {
  if (!/^(GOV24|BOKJIRO_CENTRAL|BOKJIRO_LOCAL)_[\w-]{1,40}$/.test(id)) throw new HttpError(400, "잘못된 혜택이에요");
  const s = await store().get<StoredService>(SERVICES, id);
  if (!s) throw new HttpError(404, "혜택을 찾을 수 없어요");
  const member = await getProfile(uid);
  if (!member) throw new HttpError(404, "회원 정보가 없어요");
  const profile = await getBenefitProfile(uid);
  const myRegions = profile.regionCode ? [profile.regionCode] : sigunguOf(member.interestDongs);
  const regions = s.regionCodes ?? [];
  // 목록(classify)과 같은 지역 판정: 사업 지역 또는 지역 변형(variants)에 내 시군구가 있으면 사업 지역 안
  const variantRegions = (s.variants ?? []).flatMap((x) => x.regionCodes ?? []);
  // 목록과 같은 규칙(원문 → 규칙 묶음)과 같은 가족 정보로 판정 → 목록·상세가 같은 결과
  const rules = compilePolicy({ name: s.name, target: s.target, criteria: s.criteria, content: s.content, howToApply: s.howToApply, onlineUrl: s.onlineUrl ?? null }, regionDict());
  const inRegion = (codes: string[]) => codes.some((c) => myRegions.includes(c));
  const inServiceRegion = regions.length ? inRegion(regions) || inRegion(variantRegions) : null;
  const v = evaluateRules(rules, familyContext({ regionCodes: myRegions, childMonths: member.children.map((c) => currentMonths(c, now)), profile, now, answers }, inServiceRegion));
  return { ...v, name: s.name, asOf: sourceAsOf(s) };
}

export async function benefitDetail(uid: string, id: string, now = new Date(), answers: OnceAnswers = {}): Promise<BenefitDetail> {
  if (!/^(GOV24|BOKJIRO_CENTRAL|BOKJIRO_LOCAL)_[\w-]{1,40}$/.test(id)) throw new HttpError(400, "잘못된 혜택이에요");
  const s = await store().get<StoredService & { firstSeenAt?: string; registeredYmd?: string }>(SERVICES, id);
  if (!s) throw new HttpError(404, "혜택을 찾을 수 없어요");
  const { items, notMatched } = await listBenefits(uid, now, answers);
  const base = [...items, ...(notMatched ?? [])].find((i) => i.id === id) ?? {
    ...toBenefitFallback(s, id),
  };
  return {
    ...base,
    target: s.target,
    criteria: s.criteria,
    content: s.content,
    howToApply: s.howToApply,
    sourceUrl: cleanUrl(s.citation?.sourceUrl),
    onlineUrl: cleanUrl(s.onlineUrl) || null,
    notice: FINAL_NOTICE,
    eligibility: await eligibilityFor(uid, id, now, answers).catch(() => null),
  };
}

function toBenefitFallback(s: StoredService, id: string): BenefitItem {
  return { id, source: s.source, name: s.name, agency: s.agency, summary: clip(s.content || s.target, 110), local: false, scope: "NATIONAL", status: "CHECK", checks: ["자격 조건"], isNew: false, asOf: sourceAsOf(s) };
}
