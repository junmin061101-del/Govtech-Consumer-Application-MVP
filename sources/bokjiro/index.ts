// 복지로 (한국사회보장정보원) 중앙부처 15090532 · 지자체 15108347 — XML 전용 (§3.2).
// 개발 트래픽 100건/일(중앙) → 캐시가 먼저다. 캐시 히트면 호출 0, 한도를 넘으면 호출하지 않는다.
// 온라인 신청 딥링크는 API 에 없다(servDtlLink 는 정보 페이지) → 신청 진입 URL 은 Playbook 에 하드코딩한다 (§5.2).
import { XMLParser } from "fast-xml-parser";

export const BOKJIRO = {
  central: {
    list: "https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfarelistV001",
    detail: "https://apis.data.go.kr/B554287/NationalWelfareInformationsV001/NationalWelfaredetailedV001",
    dailyLimit: 100,
  },
  local: {
    // 오퍼레이션 이름 실측 확인 (2026-12-08): LcgvWelfarelist · LcgvWelfaredetailed
    list: "https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfarelist",
    detail: "https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfaredetailed",
    dailyLimit: 1000,
  },
} as const;


/** CareOS 표준 필터 (lifeArray 001 영유아·007 임신·출산, intrsThemaArray 090 보육·080 임신·출산·100 교육) */
export const STANDARD_FILTERS = {
  infantCare: { lifeArray: "001", intrsThemaArray: "090" },
  pregnancy: { lifeArray: "007", intrsThemaArray: "080" },
  // 유아학비(3~5세 누리과정)·유치원 교육비·입학준비금은 주제가 '교육'이라 보육만 받으면 빠진다. 보조금24 에는 전국 공통 유아학비가 없다 (2026-12-23 원천 확인)
  infantEducation: { lifeArray: "001", intrsThemaArray: "100" },
} as const;

/** 목록 한 건. 실측(2026-12-08): 코드 배열은 코드가 아니라 이름("영유아, 청년")으로 온다 — 이름·코드 둘 다 받는다 */
export interface BokjiroListItem {
  servId: string;
  servNm: string;
  jurMnofNm: string; // 중앙: 소관 부처 / 지자체: 담당 부서
  servDgst: string;
  servDtlLink: string;
  /** YYYYMMDD. 중앙 목록에는 lastModYmd 가 없어 최초 등록일(svcfrstRegTs)로 대신한다 */
  lastModYmd: string;
  onapPsbltYn: boolean | null; // 중앙 목록에만 (지자체 없음 → null)
  lifeArray: string[];
  intrsThemaArray: string[];
  trgterIndvdlArray: string[];
  /** 지자체만: 시도·시군구 이름 (지역 정규화용) */
  ctpvNm: string | null;
  sggNm: string | null;
  /** 지자체만: 신청 방법 이름 */
  aplyMtdNm: string | null;
  rprsCtadr: string | null; // 암호문이면 null
}

export interface BokjiroDetail {
  servId: string;
  servNm: string;
  tgtrDtlCn: string; // 지원대상 (중앙 tgtrDtlCn / 지자체 sprtTrgtCn) → Step 2 판정 산문
  slctCritCn: string; // 선정기준 → Step 2
  alwServCn: string; // 급여 → 카드 요약
  applyMethod: string; // 신청방법 산문 (중앙 applmetList 070 / 지자체 aplyMtdCn) → 구비서류 추출
  forms: { name: string; url: string | null }[]; // basfrmList(040)
  laws: string[]; // baslawList(030)
  contacts: string[]; // inqplCtadrList (암호문이면 생략)
  homepages: { name: string; url: string | null }[]; // inqplHmpgReldList(020)
  servDtlLink: string;
  lastModYmd: string;
  /** 기준연도 YYYY (중앙 상세에만) */
  refYear: string;
  ctpvNm: string | null;
  sggNm: string | null;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  isArray: (n) => ["servList", "applmetList", "basfrmList", "baslawList", "inqplCtadrList", "inqplHmpgReldList"].includes(n),
});
/** 원문에 글자 그대로 남아 오는 기호 (줄바꿈 &#13;, 따옴표 등) → 실제 글자 */
const ENTITY: Record<string, string> = { "#13": "\n", "#xd": "\n", "#10": "\n", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", middot: "·", nbsp: " ", hellip: "…", rarr: "→" };
/** 원문 글자 정리 (예전에 저장한 글에도 쓴다) */
export const cleanSourceText = (v: unknown) =>
  (v == null ? "" : String(v))
    .replace(/&(#13|#xd|#10|lsquo|rsquo|ldquo|rdquo|middot|nbsp|hellip|rarr);/gi, (_, k: string) => ENTITY[k.toLowerCase()])
    .replace(/\n{2,}/g, "\n")
    .trim();
const str = cleanSourceText;
const arr = (v: unknown) =>
  str(v)
    .split(/[,|]/)
    .map((x) => x.trim())
    .filter(Boolean);
const ymd = (v: unknown) => str(v).replace(/\D/g, "").slice(0, 8);

export class BokjiroApiError extends Error {
  constructor(public readonly code: string, message: string) {
    super(`복지로 API 오류 ${code}: ${message}`);
    this.name = "BokjiroApiError";
  }
}

/** 오류 응답(OpenAPI_ServiceResponse 또는 resultCode≠0)을 실패로 본다 */
function checkError(doc: Record<string, unknown>) {
  const err = doc.OpenAPI_ServiceResponse as { cmmMsgHeader?: { returnReasonCode?: string; returnAuthMsg?: string; errMsg?: string } } | undefined;
  if (err?.cmmMsgHeader) throw new BokjiroApiError(str(err.cmmMsgHeader.returnReasonCode) || "ERR", str(err.cmmMsgHeader.returnAuthMsg || err.cmmMsgHeader.errMsg));
  const root = (doc.wantedList ?? doc.wantedDtl) as { resultCode?: string; resultMessage?: string } | undefined;
  if (root && root.resultCode !== undefined && !/^0+$/.test(str(root.resultCode))) throw new BokjiroApiError(str(root.resultCode), str(root.resultMessage));
}

/** 암호문처럼 보이는 문의처(base64 덩어리, 숫자·하이픈 거의 없음)는 표시하지 않는다 */
export const looksEncrypted = (v: string) => /^[A-Za-z0-9+/]{12,}={0,2}$/.test(v.replace(/\s/g, "")) || (/[+/=]/.test(v) && !/\d{2,}-\d{3,}/.test(v) && /^[\w+/=\s]+$/.test(v));
const phone = (v: unknown) => {
  const t = str(v);
  return t && !looksEncrypted(t) ? t : null;
};

export function parseList(xml: string): { total: number; items: BokjiroListItem[] } {
  const doc = parser.parse(xml) as Record<string, unknown>;
  checkError(doc);
  const root = (doc.wantedList ?? {}) as { totalCount?: string; servList?: Record<string, unknown>[] };
  const items = (root.servList ?? []).map((r) => ({
    servId: str(r.servId),
    servNm: str(r.servNm),
    jurMnofNm: str(r.jurMnofNm || r.bizChrDeptNm),
    servDgst: str(r.servDgst),
    servDtlLink: str(r.servDtlLink),
    lastModYmd: ymd(r.lastModYmd || r.svcfrstRegTs),
    onapPsbltYn: r.onapPsbltYn === undefined ? null : str(r.onapPsbltYn) === "Y",
    lifeArray: arr(r.lifeArray ?? r.lifeNmArray),
    intrsThemaArray: arr(r.intrsThemaArray ?? r.intrsThemaNmArray),
    trgterIndvdlArray: arr(r.trgterIndvdlArray ?? r.trgterIndvdlNmArray),
    ctpvNm: str(r.ctpvNm) || null,
    sggNm: str(r.sggNm) || null,
    aplyMtdNm: str(r.aplyMtdNm) || null,
    rprsCtadr: phone(r.rprsCtadr),
  }));
  return { total: Number(root.totalCount ?? items.length), items };
}

/** 상세 하위 목록 한 건 (중앙: servSe* / 지자체: wlfareInfo*) */
const entry = (x: Record<string, unknown>) => ({
  code: str(x.servSeCode || x.wlfareInfoDtlCd),
  name: str(x.servSeDetailNm || x.wlfareInfoReldNm),
  link: str(x.servSeDetailLink || x.wlfareInfoReldCn),
});

export function parseDetail(xml: string): BokjiroDetail {
  const doc = parser.parse(xml) as Record<string, unknown>;
  checkError(doc);
  const d = (doc.wantedDtl ?? {}) as Record<string, unknown>;
  const list = (k: string) => ((d[k] as Record<string, unknown>[] | undefined) ?? []).map(entry);
  const isUrl = (v: string) => /^https?:\/\//i.test(v);
  return {
    servId: str(d.servId),
    servNm: str(d.servNm),
    tgtrDtlCn: str(d.tgtrDtlCn || d.sprtTrgtCn),
    slctCritCn: str(d.slctCritCn),
    alwServCn: str(d.alwServCn),
    applyMethod:
      str(d.aplyMtdCn) ||
      list("applmetList")
        .map((x) => x.link)
        .filter(Boolean)
        .join("\n"),
    forms: list("basfrmList").map((x) => ({ name: x.name, url: isUrl(x.link) ? x.link : null })),
    laws: list("baslawList").map((x) => x.name).filter(Boolean),
    contacts: list("inqplCtadrList")
      .filter((x) => x.link && !looksEncrypted(x.link))
      .map((x) => `${x.name} ${x.link}`.trim()),
    homepages: list("inqplHmpgReldList").map((x) => ({ name: x.name, url: isUrl(x.link) ? x.link : null })),
    servDtlLink: str(d.servDtlLink),
    lastModYmd: ymd(d.lastModYmd),
    refYear: /^20\d{2}$/.test(str(d.crtrYr)) ? str(d.crtrYr) : "",
    ctpvNm: str(d.ctpvNm) || null,
    sggNm: str(d.sggNm) || null,
  };
}

// --- 캐시 + 일일 한도 ---
export interface BokjiroCache {
  get(key: string): Promise<{ xml: string; at: string } | null>;
  set(key: string, xml: string, at: string): Promise<void>;
  /** 오늘(KST) 호출 수를 1 늘리고 늘린 값을 돌려준다 */
  incrToday(api: string, day: string): Promise<number>;
}

export class QuotaExceededError extends Error {
  constructor(api: string, limit: number) {
    super(`복지로 ${api} 일일 한도(${limit}건)를 넘었어요. 캐시만 씁니다`);
    this.name = "QuotaExceededError";
  }
}

const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 캐시 우선 호출기. maxAgeMs 안의 캐시가 있으면 네트워크를 쓰지 않는다.
 * 한도 초과 시: 오래된 캐시라도 있으면 그걸 쓰고(stale), 없으면 QuotaExceededError.
 */
export function createClient(opts: { serviceKey: string; cache: BokjiroCache; fetch?: typeof fetch; now?: () => Date; maxAgeMs?: number }) {
  const f = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  const maxAge = opts.maxAgeMs ?? 24 * 3_600_000;

  async function call(api: "central" | "local", kind: "list" | "detail", params: Record<string, string>): Promise<{ xml: string; cached: boolean; stale: boolean }> {
    const q = new URLSearchParams(params);
    const key = `${api}:${kind}:${[...q.entries()].sort().map(([k, v]) => `${k}=${v}`).join("&")}`;
    const hit = await opts.cache.get(key);
    if (hit && now().getTime() - Date.parse(hit.at) < maxAge) return { xml: hit.xml, cached: true, stale: false };
    const used = await opts.cache.incrToday(api, kstDay(now()));
    if (used > BOKJIRO[api].dailyLimit) {
      if (hit) return { xml: hit.xml, cached: true, stale: true };
      throw new QuotaExceededError(api, BOKJIRO[api].dailyLimit);
    }
    q.set("serviceKey", opts.serviceKey);
    const res = await f(`${BOKJIRO[api][kind]}?${q}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new BokjiroApiError(String(res.status), "HTTP 오류");
    const xml = await res.text();
    parser.parse(xml); // 형식 검사
    checkError(parser.parse(xml) as Record<string, unknown>);
    await opts.cache.set(key, xml, now().toISOString());
    return { xml, cached: false, stale: false };
  }

  return {
    async list(api: "central" | "local", filter: Record<string, string> = STANDARD_FILTERS.infantCare, page = 1, rows = 500) {
      const r = await call(api, "list", { callTp: "L", pageNo: String(page), numOfRows: String(rows), srchKeyCode: "003", ...filter });
      return { ...parseList(r.xml), cached: r.cached, stale: r.stale };
    },
    async detail(api: "central" | "local", servId: string) {
      const r = await call(api, "detail", { callTp: "D", servId });
      return { ...parseDetail(r.xml), cached: r.cached, stale: r.stale };
    },
  };
}

/** 테스트·로컬용 메모리 캐시 */
export function memoryCache(): BokjiroCache & { counts: Map<string, number> } {
  const m = new Map<string, { xml: string; at: string }>();
  const counts = new Map<string, number>();
  return {
    counts,
    async get(k) {
      return m.get(k) ?? null;
    },
    async set(k, xml, at) {
      m.set(k, { xml, at });
    },
    async incrToday(api, day) {
      const k = `${api}:${day}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return counts.get(k)!;
    },
  };
}
