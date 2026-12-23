// CareOS 2.0 §3.5 공공 혜택 수집 배치 — 보조금24(일 1회 11쪽 전량) + 복지로(캐시 우선, 일일 한도 안).
// 앱은 요청 때 원천 API 를 부르지 않고, 이 배치가 채운 `services` 컬렉션만 본다.
// 실패하면 직전 스냅샷을 그대로 두고, 마지막 성공 시각을 sync_runs/services 에 남긴다.
import { createHash } from "node:crypto";
import type { CandidateService, Citation } from "@/eligibility";
import { cleanSourceText, createClient, STANDARD_FILTERS, type BokjiroCache, type BokjiroDetail, type BokjiroListItem } from "@/sources/bokjiro";
import { collectAll, normalize, normalizeRegion, type Gov24Service } from "@/sources/gov24";
import { store } from "./store";

export const SERVICES = "services";
const RUNS = "sync_runs";
const CACHE = "bokjiro_cache";
const QUOTA = "bokjiro_quota";
/** 한 번 수집에서 부르는 상세 수 상한 (일일 한도 중앙 100·지자체 1000 안에서 여유를 둔다). 남은 것은 다음 날 채운다 */
export const DETAIL_BUDGET = { central: 80, local: 800 } as const;

/** 저장 형식 = 자격 판별 엔진의 CandidateService + 출처·변형·해시 */
export type StoredService = CandidateService & {
  source: Citation["source"];
  field: string;
  variants: Gov24Service["variants"];
  onlineUrl: string | null;
  hash: string;
  collectedAt: string;
  /** 원천 등록일 YYYYMMDD (모르면 빈 문자열) */
  registeredYmd?: string;
  /** 처음 수집한 시각 (해시에 넣지 않는다) */
  firstSeenAt?: string;
  [k: string]: unknown;
};

/** 화면·상담에 말하는 기준일: YYYYMMDD, 복지로 중앙부처는 기준연도 YYYY (목록의 날짜는 최초 등록일이라 쓰지 않는다). 모르면 "" */
export const sourceAsOf = (s: { source: string; citation?: { lastModYmd?: string; refYear?: string } | null }): string =>
  (s.source === "BOKJIRO_CENTRAL" ? s.citation?.refYear : s.citation?.lastModYmd) ?? "";

const hashOf = (v: unknown) => createHash("sha1").update(JSON.stringify(v)).digest("hex").slice(0, 16);

/** 보조금24 정규화 결과 → 저장 형식 */
export function fromGov24(s: Gov24Service, now: Date): StoredService {
  const body = {
    serviceId: s.serviceId,
    name: s.name,
    agency: s.agency,
    audience: s.audience,
    regionCodes: s.regionCodes,
    ageMinMonths: s.ageMinMonths,
    ageMaxMonths: s.ageMaxMonths,
    householdTags: s.householdTags,
    incomeBrackets: s.incomeBrackets,
    target: s.target,
    criteria: s.criteria,
    content: s.content,
    howToApply: s.howToApply,
    citation: { source: "GOV24" as const, serviceId: s.serviceId, lastModYmd: s.lastModYmd, sourceUrl: s.detailUrl || s.onlineUrl || "" },
    source: "GOV24" as const,
    field: s.field,
    variants: s.variants,
    onlineUrl: s.onlineUrl,
    registeredYmd: s.registeredYmd,
  };
  return { ...body, hash: hashOf(body), collectedAt: now.toISOString() };
}

/** 복지로 대상 이름 → 가구 태그 (보조금24 JA 태그와 같은 이름) */
const TRGTER: Record<string, string[]> = {
  다자녀: ["MULTI_CHILD"],
  "한부모·조손": ["SINGLE_PARENT"],
  장애인: ["DISABLED"],
  "다문화·탈북민": ["MULTICULTURAL", "NORTH_DEFECTOR"],
  저소득: ["LOW_INCOME"],
  보훈대상자: ["VETERAN"],
};

export function fromBokjiro(api: "central" | "local", item: BokjiroListItem, detail: BokjiroDetail | null, now: Date): StoredService {
  const region =
    api === "local" && item.ctpvNm
      ? normalizeRegion({ 소관기관명: [item.ctpvNm, item.sggNm].filter(Boolean).join(" "), 소관기관유형: item.sggNm ? "시군구" : "광역시도" })
      : { regionCodes: [] as string[] };
  const source = api === "central" ? ("BOKJIRO_CENTRAL" as const) : ("BOKJIRO_LOCAL" as const);
  const body = {
    serviceId: item.servId,
    name: item.servNm,
    agency: item.jurMnofNm,
    audience: "PARENT" as const,
    regionCodes: region.regionCodes,
    ageMinMonths: null,
    ageMaxMonths: null,
    householdTags: [...new Set(item.trgterIndvdlArray.flatMap((t) => TRGTER[t] ?? []))],
    incomeBrackets: [],
    target: detail?.tgtrDtlCn ?? "",
    criteria: detail?.slctCritCn ?? "",
    content: detail?.alwServCn || item.servDgst,
    howToApply: detail?.applyMethod || item.aplyMtdNm || "",
    // 기준일은 목록의 수정일을 먼저 (다음 날 바뀌었는지 같은 값끼리 비교)
    citation: { source, serviceId: item.servId, lastModYmd: item.lastModYmd || detail?.lastModYmd || "", sourceUrl: item.servDtlLink || detail?.servDtlLink || "", ...(detail?.refYear ? { refYear: detail.refYear } : {}) },
    source,
    field: [...item.lifeArray, ...item.intrsThemaArray].join(", "),
    variants: [],
    onlineUrl: null,
    // 중앙 목록의 날짜는 최초 등록일이다. 지자체는 수정일뿐이라 모른다
    registeredYmd: api === "central" ? item.lastModYmd : "",
  };
  return { ...body, hash: hashOf(body), collectedAt: now.toISOString() };
}

/** 상세를 다시 부르지 않은 날: 목록 값(태그·등록일·지역)은 새로 계산하고, 상세에서 온 글(대상·기준·내용·신청방법)은 이전 것을 쓴다 */
export function refreshFromList(api: "central" | "local", item: BokjiroListItem, old: StoredService, now: Date): StoredService {
  const fresh = fromBokjiro(api, item, null, now);
  const { hash: _h, collectedAt: _c, ...body } = {
    ...fresh,
    target: cleanSourceText(old.target) || fresh.target,
    criteria: cleanSourceText(old.criteria) || fresh.criteria,
    content: cleanSourceText(old.content) || fresh.content,
    howToApply: cleanSourceText(old.howToApply) || fresh.howToApply,
    citation: { ...fresh.citation, ...(old.citation?.refYear ? { refYear: old.citation.refYear } : {}) },
  };
  void _h;
  void _c;
  return { ...body, hash: hashOf(body), collectedAt: now.toISOString() } as StoredService;
}

/** Firestore 에 붙인 복지로 캐시·일일 한도 */
export function firestoreBokjiroCache(): BokjiroCache {
  const id = (k: string) => createHash("sha1").update(k).digest("hex");
  return {
    async get(k) {
      const d = await store().get<{ xml: string; at: string }>(CACHE, id(k));
      return d ? { xml: d.xml, at: d.at } : null;
    },
    async set(k, xml, at) {
      await store().set(CACHE, id(k), { key: k.slice(0, 300), xml, at });
    },
    async incrToday(api, day) {
      return store().increment(QUOTA, `${api}_${day}`, "count", 1, { api, day });
    },
  };
}

/** 바뀐 것만 쓴다. 이번에 받은 원천에서 사라진 문서는 그 원천을 빠짐없이 받았을 때만 지운다 */
async function upsert(source: Citation["source"], items: StoredService[], complete: boolean, backfill: ReadonlySet<string> = new Set()) {
  const s = store();
  const prev = new Map((await s.list<StoredService>(SERVICES, [["source", "==", source]])).map((d) => [d.id, d]));
  const docId = (x: StoredService) => `${x.source}_${x.serviceId}`;
  const changed = items
    .filter((x) => prev.get(docId(x))?.hash !== x.hash)
    .map((x) => {
      const p = prev.get(docId(x));
      return { ...x, firstSeenAt: p?.firstSeenAt ?? p?.collectedAt ?? (backfill.has(docId(x)) ? "" : x.collectedAt) };
    });
  await s.setMany(SERVICES, changed.map((x) => [docId(x), x] as [string, StoredService]));
  let removed = 0;
  if (complete) {
    const seen = new Set(items.map(docId));
    for (const id of prev.keys()) if (!seen.has(id)) (await s.delete(SERVICES, id), removed++);
  }
  return { total: items.length, written: changed.length, removed };
}

export interface ServicesReport {
  startedAt: string;
  finishedAt: string;
  gov24: { total: number; written: number; removed: number } | { error: string } | { skipped: string };
  bokjiro: { central: number; local: number; details: number; written: number; stale: boolean } | { error: string } | { skipped: string };
  lastSuccessAt: string | null;
  /** 지금까지 받은 적이 있는 복지로 필터. 새 필터로 처음 들어온 사업은 원래 있던 것이라 '신규'로 보지 않는다 */
  bokjiroFilters?: string[];
}
/** 필터 기록이 없던 때의 값 */
const FIRST_FILTERS = ["infantCare", "pregnancy"];

/** 일 1회: 보조금24 전량 + 복지로(영유아 보육·교육, 임신 출산). 키가 없으면 건너뛴다 */
export async function syncServices(now = new Date(), deps: { fetch?: typeof fetch; cache?: BokjiroCache } = {}): Promise<ServicesReport> {
  const key = process.env.DATA_GO_KR_SERVICE_KEY?.trim();
  const prev = await store().get<ServicesReport & Record<string, unknown>>(RUNS, "services");
  const report: ServicesReport = {
    startedAt: now.toISOString(),
    finishedAt: now.toISOString(),
    gov24: { skipped: "DATA_GO_KR_SERVICE_KEY 없음" },
    bokjiro: { skipped: "DATA_GO_KR_SERVICE_KEY 없음" },
    lastSuccessAt: prev?.lastSuccessAt ?? null,
    bokjiroFilters: prev ? (prev.bokjiroFilters ?? FIRST_FILTERS) : [],
  };
  if (!key) return report;
  const f = deps.fetch ?? fetch;

  // 보조금24: 목록·상세·지원조건 각 11쪽 전량 → 돌봄 분야 정규화
  try {
    const [list, detail, cond] = await Promise.all([collectAll(key, "list", f), collectAll(key, "detail", f), collectAll(key, "conditions", f)]);
    const items = normalize(list.rows, { details: detail.rows, conditions: cond.rows }).map((x) => fromGov24(x, now));
    report.gov24 = await upsert("GOV24", items, true);
  } catch (e) {
    report.gov24 = { error: e instanceof Error ? e.message : "unknown" };
  }

  // 복지로: 목록은 매일(필터 3개 × 중앙·지자체), 상세는 새로 생기거나 바뀐 것만 (일일 한도 보호)
  try {
    const client = createClient({ serviceKey: key, cache: deps.cache ?? firestoreBokjiroCache(), fetch: f, now: () => now, maxAgeMs: 20 * 3_600_000 });
    const known = new Map((await store().list<StoredService>(SERVICES, [["source", "in", ["BOKJIRO_CENTRAL", "BOKJIRO_LOCAL"]]])).map((d) => [d.id, d]));
    let details = 0;
    let stale = false;
    const budget = { ...DETAIL_BUDGET };
    const jobs: { api: "central" | "local"; it: BokjiroListItem; old: StoredService | undefined }[] = [];
    const out: StoredService[] = [];
    const counts = { central: 0, local: 0 };
    const backfill = new Set<string>();
    for (const api of ["central", "local"] as const) {
      const seen = new Set<string>();
      for (const [name, filter] of Object.entries(STANDARD_FILTERS)) {
        const newFilter = Boolean(prev) && !report.bokjiroFilters!.includes(name);
        for (let page = 1; page <= 5; page++) {
          const l = await client.list(api, filter, page, 500);
          stale ||= l.stale;
          for (const it of l.items) {
            if (seen.has(it.servId)) continue;
            seen.add(it.servId);
            const docId = `${api === "central" ? "BOKJIRO_CENTRAL" : "BOKJIRO_LOCAL"}_${it.servId}`;
            const old = known.get(docId);
            if (newFilter && !old) backfill.add(docId);
            // 상세: 처음 보거나 수정일이 바뀐 것만 (중앙 목록은 수정일이 없어 7일마다, 기준연도를 아직 모르면 바로)
            const needDetail = !old || (it.lastModYmd && old.citation?.lastModYmd !== it.lastModYmd) || (api === "central" && (!old.citation?.refYear || Date.parse(old.collectedAt) < now.getTime() - 7 * 86_400_000));
            if (needDetail && budget[api] > 0) {
              budget[api]--;
              jobs.push({ api, it, old });
            } else out.push(old ? refreshFromList(api, it, old, now) : fromBokjiro(api, it, null, now));
            continue;
          }
          if (l.items.length < 500) break;
        }
      }
      counts[api] = seen.size;
    }
    // 상세는 6개씩 동시에 (한도·오류면 목록 정보만)
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(6, jobs.length) }, async () => {
        while (next < jobs.length) {
          const j = jobs[next++];
          const det = await client.detail(j.api, j.it.servId).catch(() => null);
          if (det) details++;
          out.push(det || !j.old ? fromBokjiro(j.api, j.it, det, now) : refreshFromList(j.api, j.it, j.old, now));
        }
      }),
    );
    const central = await upsert("BOKJIRO_CENTRAL", out.filter((x) => x.source === "BOKJIRO_CENTRAL"), !stale, backfill);
    const local = await upsert("BOKJIRO_LOCAL", out.filter((x) => x.source === "BOKJIRO_LOCAL"), !stale, backfill);
    report.bokjiro = { ...counts, details, written: central.written + local.written, stale };
    if (!stale) report.bokjiroFilters = Object.keys(STANDARD_FILTERS);
  } catch (e) {
    report.bokjiro = { error: e instanceof Error ? e.message : "unknown" };
  }

  report.finishedAt = new Date().toISOString();
  const ok = !("error" in report.gov24) && !("error" in report.bokjiro);
  if (ok) report.lastSuccessAt = report.finishedAt;
  await store().set(RUNS, "services", report as unknown as Record<string, unknown>);
  return report;
}

/** 자격 판별 입력: 자체 DB 의 부모 대상 사업 (요청 때 원천 API 호출 없음) */
export async function loadCandidates(): Promise<StoredService[]> {
  return (await store().list<StoredService>(SERVICES)).filter((s) => s.audience !== "PROVIDER");
}
