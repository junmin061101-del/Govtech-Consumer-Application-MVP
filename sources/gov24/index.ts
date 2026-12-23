// 보조금24 수집·정규화 (§3.1). 앱은 요청 때 원천 API 를 부르지 않고, 일 1회 배치가 채운 자체 DB 만 본다 (§3.5).
// 실측 함정: cond[필드::EQ] 필터가 무시되고 전체를 돌려준다 → perPage 1000 으로 전 페이지(11쪽)를 받아 서버에서 거른다.
import SIGUNGU_KR from "@/data/regions/sigungu-kr.json";
import { COND, CARE_FIELDS, F, GOV24_BASE, GOV24_ENDPOINTS, GOV24_PER_PAGE } from "./fields";

export type Gov24Row = Record<string, unknown>;
export type Audience = "PARENT" | "PROVIDER" | "MIXED";
export type IncomeBracket = (typeof COND.income)[keyof typeof COND.income];
export type HouseholdTag = (typeof COND.household)[keyof typeof COND.household] | "DUAL_INCOME";

/** 자체 DB 에 적재하는 서비스 (원천 무관 공통형은 eligibility 에서 쓴다) */
export interface Gov24Service {
  source: "GOV24";
  serviceId: string;
  name: string;
  agency: string;
  field: string;
  audience: Audience;
  /** 시군구 5자리. 비면 전국 사업(또는 지역 정규화 실패 → 전국으로만 노출, §3.1) */
  regionCodes: string[];
  regionLabel: string | null;
  target: string;
  criteria: string;
  content: string;
  howToApply: string;
  detailUrl: string | null;
  onlineUrl: string | null;
  lastModYmd: string; // YYYYMMDD
  /** 등록일 YYYYMMDD (신규 혜택 표시용) */
  registeredYmd: string;
  /** 같은 국가사업의 지자체 변형 (상위 1건 + '우리 지역 변형' 배지) */
  variants: { serviceId: string; regionCodes: string[]; regionLabel: string | null; content: string }[];
  // supportConditions 에서 채운다
  ageMinMonths: number | null;
  ageMaxMonths: number | null;
  incomeBrackets: IncomeBracket[];
  householdTags: HouseholdTag[];
}

const s = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

type Fetcher = typeof fetch;

/** 전 페이지 수집. totalCount 를 보고 끝까지 받는다 (보통 11쪽) */
export async function collectAll(serviceKey: string, endpoint: keyof typeof GOV24_ENDPOINTS = "list", f: Fetcher = fetch): Promise<{ rows: Gov24Row[]; pages: number; totalCount: number }> {
  const rows: Gov24Row[] = [];
  let totalCount = 0;
  let page = 1;
  for (; ; page++) {
    const q = new URLSearchParams({ page: String(page), perPage: String(GOV24_PER_PAGE), serviceKey });
    const res = await f(`${GOV24_BASE}/${GOV24_ENDPOINTS[endpoint]}?${q}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`gov24 ${endpoint} ${res.status}`);
    const j = (await res.json()) as { data?: Gov24Row[]; totalCount?: number; matchCount?: number };
    totalCount = Number(j.totalCount ?? j.matchCount ?? 0);
    rows.push(...(j.data ?? []));
    if (!j.data?.length || rows.length >= totalCount || page > 50) break;
  }
  if (rows.length < totalCount) throw new Error(`gov24 일부만 받음 (${rows.length}/${totalCount})`);
  return { rows, pages: page, totalCount };
}

/** 돌봄 관련 분야만 (서버 필터) */
export const isCareField = (r: Gov24Row) => CARE_FIELDS.some((f) => s(r[F.field]).includes(f));

// --- 대상 분류: 기관 대상 사업은 부모 화면에서 뺀다 ---
const PROVIDER_RE = /시설\s*(개선|개보수|환경|공사|운영비|설치)|인건비|취사원|조리원|보육교직원|교사\s*(처우|수당|인건)|종사자|원장|기관보육료|운영\s*지원금|법인|단체\s*지원|어린이집\s*(운영|지원사업|환경)|사업자|교재교구|차량\s*지원/;
const PARENT_RE = /부모|보호자|가정|양육|아동|영아|유아|자녀|출산|임산부|임신|산모|신생아|아이|가구|한부모|다자녀/;

export function classifyAudience(r: Gov24Row): Audience {
  const user = s(r[F.userType]);
  const personal = /개인|가구/.test(user);
  const org = /법인|시설|단체|기관|소상공인/.test(user);
  if (personal && !org) return "PARENT";
  if (org && !personal) return "PROVIDER";
  const text = [r[F.name], r[F.target], r[F.content]].map(s).join(" ");
  const prov = PROVIDER_RE.test(text);
  const par = PARENT_RE.test(s(r[F.target]));
  if (prov && !par) return "PROVIDER";
  if (prov && par) return "MIXED";
  return "PARENT";
}

// --- 지역 정규화 (전국 시군구 표: data/regions/sigungu-kr.json, scripts/build-sigungu.mjs) ---
/** 시도 이름 → 코드 앞 2자리. 표에서 만들고(전남광주통합특별시 등 새 시도 자동 반영), 옛 이름·줄임말을 덧붙인다 */
function buildSido(table: Record<string, string>): Record<string, string> {
  const m: Record<string, string> = {};
  for (const [k, code] of Object.entries(table)) m[k.split(" ")[0]] ??= code.slice(0, 2);
  const alias: Record<string, string> = {
    강원도: "강원특별자치도",
    전라북도: "전북특별자치도",
    광주광역시: "전남광주통합특별시",
    전라남도: "전남광주통합특별시",
    서울: "서울특별시",
    부산: "부산광역시",
    대구: "대구광역시",
    인천: "인천광역시",
    대전: "대전광역시",
    울산: "울산광역시",
    세종: "세종특별자치시",
    경기: "경기도",
    강원: "강원특별자치도",
    충북: "충청북도",
    충남: "충청남도",
    전북: "전북특별자치도",
    전남: "전남광주통합특별시",
    경북: "경상북도",
    경남: "경상남도",
    제주: "제주특별자치도",
    경상북도: "경상북도",
  };
  for (const [a, full] of Object.entries(alias)) if (m[full]) m[a] ??= m[full];
  return m;
}
const SIDO = buildSido(SIGUNGU_KR as Record<string, string>);
const SIDO_FULL = Object.keys(SIDO).filter((k) => k.length > 2).sort((a, b) => b.length - a.length);
const SIDO_SHORT = Object.keys(SIDO).filter((k) => k.length === 2);

export type SigunguTable = Record<string, string>;

const sidoCodes = (prefix: string, table: SigunguTable) => [...new Set(Object.values(table).filter((c) => c.startsWith(prefix)))].sort();

/** 기관 이름 안에 든 시군구 이름(전국에서 하나뿐인 것) → 코드. "달성군"·"달성" 처럼 끝 글자(시·군·구)를 뗀 2자 이상 이름도 본다 */
function uniqueGuInside(agency: string, table: SigunguTable): string | null {
  const byName = new Map<string, Set<string>>();
  for (const [k, code] of Object.entries(table)) {
    const gu = k.split(" ").slice(1).join("");
    for (const name of [gu, gu.replace(/(시|군|구)$/, "")]) {
      // '제주'·'세종'은 시도 줄임말이기도 하다 → 시군구로 보지 않는다 ("(재)제주…진흥원" = 제주도 전체)
      if (name.length >= 2 && !SIDO[name]) byName.set(name, (byName.get(name) ?? new Set()).add(code));
    }
  }
  const hits = [...byName.entries()].filter(([gu, codes]) => codes.size === 1 && agency.includes(gu)).sort((a, b) => b[0].length - a[0].length);
  return hits[0] ? [...hits[0][1]][0] : null;
}
export const DEFAULT_SIGUNGU: SigunguTable = SIGUNGU_KR as SigunguTable;

/**
 * 소관기관명 → 시군구 5자리 목록.
 *  - "서울특별시 종로구" / "경기도 수원시 장안구" → 그 시군구 1개
 *  - "경기도 수원시" (구가 있는 시) → 시 코드(앞 4자리+0) 와 그 아래 구들
 *  - "서울특별시" (광역시도 사업) → 그 시도의 모든 시군구
 *  - 중앙부처·공공기관 → [] (전국)
 * 정규화 실패면 regionCodes=[] (§3.1: 전국으로만 노출) + regionLabel 에 원문을 남긴다.
 */
export function normalizeRegion(r: Gov24Row, table: SigunguTable = DEFAULT_SIGUNGU): { regionCodes: string[]; regionLabel: string | null; local: boolean } {
  const agency = s(r[F.agency]).replace(/\s+/g, " ");
  const type = s(r[F.agencyType]);
  const parts = agency.split(" ");
  let sido = SIDO[parts[0]] ? parts[0] : null;
  const local = /시군구|광역시도|교육청|지방/.test(type) || Boolean(sido);
  if (local && !sido) {
    // "서울특별시교육청" 처럼 시도 이름이 붙어 있으면 시도 사업
    const bare = agency.replace(/\s/g, "").replace(/^(재단법인|사단법인|\(재\)|\(사\))/, "");
    // 시도 정식 이름으로 시작하면 그 뒤에서, 그 시도 안의 시군구만 찾는다 ("경상북도안동의료원" → 안동시).
    // 전체에서 찾으면 "전남광주통합특별시교육청"의 '광주'가 경기도 광주시로 잡힌다
    const full = SIDO_FULL.find((k) => bare.startsWith(k));
    const code = full
      ? uniqueGuInside(bare.slice(full.length), Object.fromEntries(Object.entries(table).filter(([, c]) => c.startsWith(SIDO[full]))))
      : // "재단법인영등포구미래교육재단"·"(재)달성교육재단" 처럼 시군구 이름이 들어 있고 전국에 하나뿐이면 그 시군구
        uniqueGuInside(bare, table);
    if (code) return { regionCodes: [code], regionLabel: agency, local: true };
    // "서울특별시교육청"·"(재)인천인재평생교육진흥원" 처럼 시도 이름(줄임말 포함)으로 시작하면 시도 사업
    const glued = full ?? SIDO_SHORT.find((k) => bare.startsWith(k));
    if (glued) return { regionCodes: sidoCodes(SIDO[glued], table), regionLabel: agency, local: true };
  }
  if (!local || !sido) return { regionCodes: [], regionLabel: local ? agency || null : null, local };
  const rest = parts.slice(1);
  const all = Object.values(table);
  if (rest.length === 0) return { regionCodes: sidoCodes(SIDO[sido], table), regionLabel: agency, local: true };
  const tryKeys = [`${sido} ${rest.join("")}`, `${sido} ${rest.join(" ")}`, `${sido} ${rest[0]}`];
  const code = tryKeys.map((k) => table[k]).find(Boolean) ?? (sido === "세종특별자치시" ? "36110" : null);
  if (!code) return { regionCodes: [], regionLabel: agency, local: true };
  const kids = code.endsWith("0") && rest.length === 1 ? all.filter((c) => c !== code && c.slice(0, 4) === code.slice(0, 4)) : [];
  return { regionCodes: [...new Set([code, ...kids])].sort(), regionLabel: agency, local: true };
}

// --- 지자체 변형 통합 ---
const REGION_WORD = /(서울특별시|[가-힣]+광역시|[가-힣]+특별자치시|[가-힣]+특별자치도|[가-힣]+도|[가-힣]{1,4}(시|군|구))\s*/g;
/** 이름에서 지역명·괄호·공백을 빼 같은 사업끼리 묶을 키를 만든다 */
export function baseNameKey(name: string): string {
  return name
    .replace(/\([^)]*\)|\[[^\]]*\]/g, "")
    .replace(REGION_WORD, "")
    .replace(/\s+/g, "")
    .trim();
}

/** supportConditions 한 행 → 판정 태그 */
export function conditionsToTags(c: Gov24Row): Pick<Gov24Service, "ageMinMonths" | "ageMaxMonths" | "incomeBrackets" | "householdTags"> {
  const yes = (k: string) => s(c[k]) === "Y";
  const num = (k: string) => {
    const v = Number(s(c[k]));
    return s(c[k]) !== "" && Number.isFinite(v) ? v : null;
  };
  // 연령은 '세' 단위로 들어온다 (가정 — 첫 수집 때 확인) → 개월로 바꾼다. 종료 연령은 그 해 끝(×12+11)
  const from = num(COND.ageFrom);
  const to = num(COND.ageTo);
  const incomeBrackets = Object.entries(COND.income)
    .filter(([k]) => yes(k))
    .map(([, v]) => v);
  const householdTags = Object.entries(COND.household)
    .filter(([k]) => yes(k))
    .map(([, v]) => v);
  return {
    ageMinMonths: from === null ? null : from * 12,
    ageMaxMonths: to === null ? null : to * 12 + 11,
    incomeBrackets,
    householdTags,
  };
}

/** 원천 행 → 적재용 서비스. 같은 사업의 지역 변형은 상위 1건으로 합친다 */
export function normalize(
  rows: Gov24Row[],
  opts: { sigungu?: SigunguTable; conditions?: Gov24Row[]; details?: Gov24Row[] } = {},
): Gov24Service[] {
  const conds = new Map((opts.conditions ?? []).map((c) => [s(c[F.id]), c]));
  const details = new Map((opts.details ?? []).map((d) => [s(d[F.id]), d]));
  const items: Gov24Service[] = rows.filter(isCareField).map((r) => {
    const id = s(r[F.id]);
    const reg = normalizeRegion(r, opts.sigungu ?? DEFAULT_SIGUNGU);
    const c = conds.get(id);
    const d = details.get(id);
    return {
      source: "GOV24",
      serviceId: id,
      name: s(r[F.name]),
      agency: s(r[F.agency]),
      field: s(r[F.field]),
      audience: classifyAudience(r),
      regionCodes: reg.regionCodes,
      regionLabel: reg.regionLabel,
      target: s(r[F.target]),
      criteria: s(r[F.criteria]),
      content: s(r[F.content]),
      howToApply: [s(r[F.howToApply]), d && s(d[F.docs]) ? `구비서류: ${s(d[F.docs])}` : ""].filter(Boolean).join("\n"),
      detailUrl: s(r[F.detailUrl]) || null,
      onlineUrl: s(d?.[F.onlineUrl] ?? r[F.onlineUrl]) || null,
      lastModYmd: s(r[F.modified]).replace(/\D/g, "").slice(0, 8),
      registeredYmd: s(r[F.registered]).replace(/\D/g, "").slice(0, 8),
      variants: [],
      ...(c ? conditionsToTags(c) : { ageMinMonths: null, ageMaxMonths: null, incomeBrackets: [], householdTags: [] }),
    };
  });

  // 같은 기본 이름으로 묶는다: 국가(전국) 사업이 있으면 그것이 상위, 없으면 가장 최근 수정본이 상위
  const groups = new Map<string, Gov24Service[]>();
  for (const it of items) {
    const k = baseNameKey(it.name) || it.serviceId;
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  const out: Gov24Service[] = [];
  for (const g of groups.values()) {
    if (g.length === 1) {
      out.push(g[0]);
      continue;
    }
    const sorted = [...g].sort((a, b) => Number(a.regionLabel !== null) - Number(b.regionLabel !== null) || b.lastModYmd.localeCompare(a.lastModYmd));
    const [top, ...rest] = sorted;
    out.push({
      ...top,
      variants: rest.map((v) => ({ serviceId: v.serviceId, regionCodes: v.regionCodes, regionLabel: v.regionLabel, content: v.content })),
    });
  }
  return out;
}

/** 부모 화면에 보일 것 (기관 대상 사업 제외, §3.1) */
export const forParents = (list: Gov24Service[]) => list.filter((x) => x.audience !== "PROVIDER");

/** 우리 지역 변형 배지: 이 사업에 사용자 지역 변형이 있으면 그 변형 */
export const localVariant = (svc: Gov24Service, regionCode: string) => svc.variants.find((v) => v.regionCodes.includes(regionCode)) ?? null;
