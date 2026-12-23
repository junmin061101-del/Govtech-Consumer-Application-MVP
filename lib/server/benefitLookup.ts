// 혜택 이름 조회 (읽기 전용, 모델 호출 없음). 추천(match_benefits)과 다르다:
// - 가족 조건·정렬·8개 제한을 적용하기 전의 공개 혜택 색인 전체에서 이름으로 찾는다. 받을 수 있는지는 찾은 다음 따로 판정한다.
// - 이름이 같아도 지급 방식(괄호)·지역·기관이 다르면 합치지 않고 후보로 돌려준다. 하나로 정해졌을 때만 FOUND.
// - 못 찾은 이유를 나눈다: NOT_FOUND(색인은 멀쩡한데 이름이 없음) · INDEX_NOT_READY(색인이 없거나 일부만 읽힘) · ERROR(조회 실패).
import { asOfText } from "@/lib/benefits";
import { loadBenefitIndex, myRegionCodes, type IndexItem } from "./benefits";
import { regionsPayload } from "./regions";

export type LookupStatus = "FOUND" | "AMBIGUOUS" | "NOT_FOUND" | "INDEX_NOT_READY" | "ERROR";
export type MatchKind = "id" | "exact" | "alias" | "partial";

const SOURCE_LABEL: Record<IndexItem["source"], string> = { GOV24: "정부24(보조금24)", BOKJIRO_CENTRAL: "복지로(중앙부처)", BOKJIRO_LOCAL: "복지로(지자체)" };

export interface BenefitCandidate {
  id: string;
  name: string;
  agency: string;
  source: string;
  /** 전국 · 시군구 이름 */
  region: string;
  /** 부모의 지역(말한 지역 또는 관심 지역) 사업이거나 전국 사업인가 */
  for_my_region: boolean;
  as_of: string;
  summary: string;
  /** 다른 원천에 있는 같은 사업 (합쳐 보여 준 것) */
  same_as?: { id: string; name: string; source: string }[];
}
export interface BenefitLookup {
  status: LookupStatus;
  match: MatchKind | null;
  query: string;
  candidates: BenefitCandidate[];
  total: number;
  /** 후보가 여러 개일 때 무엇으로 좁히면 되는가 */
  narrow_by: "type" | "region" | "agency" | "name" | null;
  /** 이름은 같지만 다른 지역 사업이라 뺀 개수 */
  other_regions: number;
  /** 우리 지역·전국 사업에는 없고 다른 지역 사업만 나왔는가 */
  only_other_regions: boolean;
  /** 찾아본 범위 (0건일 때 이 범위만 말한다) */
  scope: { items: number; built_at: string };
}

// --- 이름 정규화 ---

/** 띄어쓰기·기호를 뺀 이름. 괄호 안 글자는 남긴다 */
export const normName = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
const PAREN = /\([^)]*\)|\[[^\]]*\]|（[^）]*）/g;
/** 괄호 안의 구분(현금·바우처·누리과정 등) */
export const qualifierOf = (s: string) => normName((s.match(PAREN) ?? []).join(" "));
const TAIL = /(지원사업|서비스|지원|사업|지급|운영|제공|제도)$/;
/** '~ 지원사업'처럼 붙는 말을 뗀 핵심 이름. 가운데 글자는 건드리지 않는다 (출산지원금 → 출산지원금) */
function coreName(s: string): string {
  let out = normName(s.replace(PAREN, " "));
  for (;;) {
    const next = out.replace(TAIL, "");
    if (next === out || next.length < 2) return out;
    out = next;
  }
}

const REGION_WORD = /^[가-힣]{1,8}(특별시|광역시|특별자치시|특별자치도|통합특별시|도|시|군|구)$/;
/** 지자체 사업 이름 앞의 지역 이름을 뺀다 ("서울특별시 중구 출산축하금" → "출산축하금") */
function withoutRegionPrefix(name: string): string {
  const w = name.trim().split(/\s+/);
  while (w.length > 1 && REGION_WORD.test(w[0])) w.shift();
  return w.join(" ");
}

/**
 * 검증된 별칭만 (공식 명칭이 바뀌었거나, 공식 안내에서 같은 제도로 쓰는 말). 왼쪽 → 오른쪽 핵심 이름.
 * 새 별칭은 공식 안내에서 같은 제도인지 확인한 뒤 넣는다.
 */
export const ALIASES: Record<string, string[]> = {
  영아수당: ["부모급여"], // 2023년 부모급여로 바뀜
  양육수당: ["가정양육수당"],
  첫만남바우처: ["첫만남이용권"],
  아이돌보미: ["아이돌봄"],
  산후도우미: ["산모신생아건강관리"],
  유치원비: ["유아학비"],
  유치원학비: ["유아학비"],
  유치원교육비: ["유아학비"],
};

interface Entry {
  it: IndexItem;
  full: string;
  core: string;
  qualifier: string;
}
const entries = new WeakMap<IndexItem[], Entry[]>();
function entriesOf(items: IndexItem[]): Entry[] {
  let e = entries.get(items);
  if (!e) {
    e = items.map((it) => {
      const name = it.regionCodes.length ? withoutRegionPrefix(it.name) : it.name;
      return { it, full: normName(name), core: coreName(name), qualifier: qualifierOf(name) };
    });
    entries.set(items, e);
  }
  return e;
}

// --- 질문 속 이름 ---

/** 이름 뒤에 붙는 질문 말 (이름의 일부가 아니다) */
const ASK_WORD = /^(신청|접수|알려|받|얼마|어디|어떻게|언제|궁금|보여|찾아|확인|해줘|할래|하고|싶)|^(방법|서류|구비서류|금액|자격|조건|대상|기간|기한|링크|페이지|주소|안내|정보|관련|혜택|문의|좀|이|가|은|는|을|를)$/;

/** 이름 글에서 지역 이름과 질문 말을 떼어 낸다 */
export function parseBenefitQuery(raw: string): { name: string; regionCodes: string[] } {
  const words = raw.normalize("NFC").replace(/[?!.,~]/g, " ").trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && ASK_WORD.test(words.at(-1)!)) words.pop();
  const region: string[] = [];
  while (words.length > 1 && regionCodesOf(words[0]).length) region.push(words.shift()!);
  return { name: words.join(" "), regionCodes: region.length ? regionCodesOf(region.join(" ")) : [] };
}

/** 시도 이름을 부르는 말들 (서울특별시·서울시·서울, 경상북도·경북, 전남광주통합특별시·전남·광주) */
function sidoForms(name: string): string[] {
  const bare = name.replace(/(통합특별시|특별자치시|특별자치도|특별시|광역시)$/, "").replace(/도$/, "");
  const out = [name, bare, `${bare}시`, `${bare}도`];
  if (/^(경상|충청|전라)[남북]$/.test(bare)) out.push(bare[0] + bare[2]);
  if (/통합특별시$/.test(name) && bare.length === 4) out.push(bare.slice(0, 2), bare.slice(2));
  return out;
}

/** 지역 이름("서울", "경북", "강남구", "수원시 팔달구") → 시군구 코드들. 모르는 말이 섞이면 빈 배열 */
export function regionCodesOf(raw: string): string[] {
  const r = regionsPayload();
  let pool = r.sigungu;
  const words = raw.trim().split(/\s+/).filter(Boolean);
  for (const w of words) {
    const exact = pool.filter((g) => g.name === w || g.name.split(" ").includes(w));
    const sido = r.sido.filter((s) => sidoForms(s.name).includes(w));
    const next = exact.length ? exact : pool.filter((g) => sido.some((s) => g.code.startsWith(s.code)));
    if (!next.length) return [];
    pool = next;
  }
  return words.length ? pool.map((g) => g.code) : [];
}

const POLICY_TAIL = /(수당|급여|이용권|바우처|학비|보육료|장려금|축하금|지원금|격려금|양육비|교육비|의료비|진료비|시술비|검사비|급식비|검진|돌봄|도우미|건강관리|감면|할인|저축|통장|보험|공제|꾸러미|기저귀|분유)$/;
/** 질문 글에 그대로 들어 있어도 특정 혜택 이름으로 보지 않는 말 */
const TOO_GENERIC = new Set(["돌봄", "아이돌봄이", "보험", "감면", "할인", "검진", "지원금", "바우처", "급여", "수당", "이용권", "장려금", "의료비", "교육비", "도우미", "건강관리"]);

/** 질문 글에 이름이 들어 있는 혜택의 핵심 이름 (긴 이름 먼저, 겹치면 긴 것만) */
export function mentionedPolicies(text: string, items: IndexItem[]): string[] {
  const q = normName(text);
  if (q.length < 3) return [];
  const found = new Set<string>();
  for (const { core } of entriesOf(items)) {
    if (core.length < 3 || TOO_GENERIC.has(core) || found.has(core)) continue;
    if (!POLICY_TAIL.test(core) && core.length < 7) continue;
    if (q.includes(core)) found.add(core);
  }
  for (const [alias, to] of Object.entries(ALIASES)) if (q.includes(alias) && ![...found].some((f) => f.includes(alias))) for (const t of to) found.add(t);
  const list = [...found].sort((a, b) => b.length - a.length);
  return list.filter((x, i) => !list.slice(0, i).some((y) => y.includes(x)));
}

// --- 찾기 ---

const regionLabel = (it: IndexItem): string => {
  if (!it.regionCodes.length) return "전국";
  const r = regionsPayload();
  const names = it.regionCodes.slice(0, 2).map((c) => {
    const g = r.sigungu.find((x) => x.code === c);
    const s = r.sido.find((x) => c.startsWith(x.code));
    return [s?.name, g?.name].filter(Boolean).join(" ") || c;
  });
  return it.regionCodes.length > 2 ? `${names[0]} 등 ${it.regionCodes.length}곳` : names.join(", ");
};
const inRegions = (it: IndexItem, codes: string[]) => !it.regionCodes.length || [...it.regionCodes, ...it.variantRegions].some((c) => codes.includes(c));
const sourceRank = (it: IndexItem) => (it.source === "GOV24" ? 0 : 1);

/**
 * 원천만 다른 같은 사업을 한 후보로 (보조금24 '유아학비 지원' = 복지로 '유아학비(누리과정) 지원').
 * 괄호 구분이 둘 이상이면(현금 / 바우처) 다른 사업일 수 있으니 합치지 않는다.
 */
function mergeSources(list: Entry[]): { main: Entry; same: Entry[] }[] {
  const out: { main: Entry; same: Entry[] }[] = [];
  for (const e of [...list].sort((a, b) => sourceRank(a.it) - sourceRank(b.it))) {
    const group = list.filter((x) => x.core === e.core && normName(x.it.agency) === normName(e.it.agency) && x.it.regionCodes.join() === e.it.regionCodes.join());
    const oneKind = new Set(group.map((x) => x.qualifier).filter(Boolean)).size <= 1;
    const host = out.find(
      (o) =>
        group.includes(o.main) &&
        ![o.main, ...o.same].some((x) => x.it.source === e.it.source) &&
        (o.main.qualifier === e.qualifier || oneKind),
    );
    if (host) host.same.push(e);
    else out.push({ main: e, same: [] });
  }
  return out;
}

/** 이 혜택과 같은 제도인데 다른 원천(정부24·복지로)에 있는 것. 두 자료의 나이·금액이 다를 수 있어 상세에서 함께 본다 */
export function otherSourceOf(id: string, items: IndexItem[]): IndexItem | null {
  const all = entriesOf(items);
  const me = all.find((e) => e.it.id === id);
  if (!me) return null;
  const g = mergeSources(all.filter((e) => e.core === me.core)).find((x) => x.main === me || x.same.includes(me));
  return [g!.main, ...g!.same].find((e) => e !== me)?.it ?? null;
}

export const MAX_CANDIDATES = 6;

/** 색인에서 이름으로 찾기 (순수 함수) */
export function findBenefits(rawName: string, items: IndexItem[], opts: { regionCodes?: string[]; myRegions?: string[] } = {}): Omit<BenefitLookup, "scope" | "status"> & { status: "FOUND" | "AMBIGUOUS" | "NOT_FOUND" } {
  const parsed = parseBenefitQuery(rawName);
  let asked = opts.regionCodes?.length ? opts.regionCodes : parsed.regionCodes;
  // '중구'처럼 여러 시도에 있는 이름이면 우리 지역 쪽으로 본다
  if (new Set(asked.map((c) => c.slice(0, 2))).size > 1) {
    const own = asked.filter((c) => opts.myRegions?.includes(c));
    if (own.length) asked = own;
  }
  const regions = asked.length ? asked : (opts.myRegions ?? []);
  const all = entriesOf(items);
  const full = normName(parsed.name);
  const core = coreName(parsed.name);
  const none = { status: "NOT_FOUND" as const, match: null, query: parsed.name, candidates: [], total: 0, narrow_by: null, other_regions: 0, only_other_regions: false };
  if (core.length < 2) return none;

  const byCore = (c: string) => all.filter((e) => e.core === c || e.full === c);
  let match: MatchKind = "exact";
  let hits = byCore(core);
  // 구분까지 말했으면(부모급여 현금 / 부모급여(바우처)) 그것만
  const withQualifier = all.filter((e) => e.qualifier && (e.full === full || e.core + e.qualifier === full));
  if (withQualifier.length) hits = withQualifier;
  if (!hits.length && ALIASES[core]) {
    match = "alias";
    hits = ALIASES[core].flatMap(byCore);
  }
  if (!hits.length) {
    match = "partial";
    const cores = [core, ...(ALIASES[core] ?? [])];
    const words = parsed.name.split(/\s+/).map(coreName).filter((w) => w.length >= 2);
    hits = all.filter(
      (e) =>
        cores.some((c) => (c.length >= 3 && e.full.includes(c)) || (e.core.length >= 4 && POLICY_TAIL.test(e.core) && c.includes(e.core))) ||
        (words.length >= 2 && words.every((w) => e.full.includes(w))),
    );
  }
  if (!hits.length) return none;

  // 지역: 전국 사업과 우리 지역(또는 말한 지역) 사업만. 다른 지역의 같은 이름은 개수로만 알린다
  const mine = hits.filter((e) => inRegions(e.it, regions));
  const others = hits.length - mine.length;
  if (!mine.length && asked.length) return { ...none, other_regions: others };
  const pool = mergeSources(mine.length ? mine : hits);
  // 이름이 딱 맞을 때 원천 순서, 비슷한 이름일 때는 전국 → 길이가 가까운 이름 순
  pool.sort((a, b) => a.main.it.regionCodes.length - b.main.it.regionCodes.length || Math.abs(a.main.core.length - core.length) - Math.abs(b.main.core.length - core.length) || sourceRank(a.main.it) - sourceRank(b.main.it) || a.main.it.name.localeCompare(b.main.it.name, "ko"));
  const diff = (f: (e: Entry) => string) => new Set(pool.map((p) => f(p.main))).size > 1;
  return {
    status: pool.length === 1 ? "FOUND" : "AMBIGUOUS",
    match,
    query: parsed.name,
    candidates: pool.slice(0, MAX_CANDIDATES).map(({ main, same }) => ({
      id: main.it.id,
      name: main.it.name,
      agency: main.it.agency,
      source: SOURCE_LABEL[main.it.source],
      region: regionLabel(main.it),
      for_my_region: inRegions(main.it, regions),
      as_of: asOfText(main.it.asOf),
      summary: main.it.summary,
      ...(same.length ? { same_as: same.map((s) => ({ id: s.it.id, name: s.it.name, source: SOURCE_LABEL[s.it.source] })) } : {}),
    })),
    total: pool.length,
    narrow_by: pool.length === 1 ? null : diff((e) => e.core) ? "name" : diff((e) => e.it.regionCodes.join()) ? "region" : diff((e) => e.qualifier) ? "type" : diff((e) => normName(e.it.agency)) ? "agency" : "name",
    other_regions: mine.length ? others : 0,
    only_other_regions: !mine.length && regions.length > 0,
  };
}

/** 이름(과 지역)으로 혜택 찾기. 저장소 오류·색인 미준비를 '없음'과 구분한다 */
export async function lookupBenefit(uid: string, rawName: string, rawRegion = "", now = Date.now()): Promise<BenefitLookup> {
  const empty = { match: null, query: rawName.trim(), candidates: [], total: 0, narrow_by: null, other_regions: 0, only_other_regions: false, scope: { items: 0, built_at: "" } };
  try {
    const idx = await loadBenefitIndex(now);
    if (!idx.items.length) return { ...empty, status: "INDEX_NOT_READY" };
    const r = findBenefits(rawName, idx.items, { regionCodes: rawRegion ? regionCodesOf(rawRegion) : [], myRegions: await myRegionCodes(uid).catch(() => []) });
    const scope = { items: idx.items.length, built_at: idx.builtAt };
    // 색인 일부만 읽혔는데 못 찾았으면 '없다'고 할 수 없다
    return { ...r, status: r.status === "NOT_FOUND" && !idx.complete ? "INDEX_NOT_READY" : r.status, scope };
  } catch (e) {
    console.error("benefit lookup failed", (e as Error)?.name ?? "error");
    return { ...empty, status: "ERROR" };
  }
}
