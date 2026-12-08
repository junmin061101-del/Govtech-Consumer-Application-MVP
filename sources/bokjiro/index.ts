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
    // 지자체는 '동일 계열 상세' (§3.2). 오퍼레이션 이름은 첫 호출 때 확인한다
    list: "https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfarelist",
    detail: "https://apis.data.go.kr/B554287/LocalGovernmentWelfareInformations/LcgvWelfaredetailed",
    dailyLimit: 1000,
  },
} as const;

/** 공식 첨부문서 코드표 (§3.2) */
export const CODES = {
  lifeArray: { "001": "영유아", "002": "아동", "003": "청소년", "004": "청년", "005": "중장년", "006": "노년", "007": "임신·출산" },
  trgterIndvdlArray: { "010": "다문화·탈북민", "020": "다자녀", "030": "보훈", "040": "장애인", "050": "저소득", "060": "한부모·조손" },
  intrsThemaArray: {
    "010": "신체건강",
    "020": "정신건강",
    "030": "생활지원",
    "040": "주거",
    "050": "일자리",
    "060": "문화·여가",
    "070": "안전·위기",
    "080": "임신·출산",
    "090": "보육",
    "100": "교육",
    "110": "입양·위탁",
    "120": "보호·돌봄",
    "130": "서민금융",
    "140": "법률",
  },
  wlfareInfoDtlCd: { "010": "문의", "020": "사이트", "030": "근거법령", "040": "서식" },
  srchKeyCode: { "001": "서비스명", "002": "내용", "003": "제목+내용" },
  arrgOrd: { "001": "최신순", "002": "인기순" },
} as const;

/** CareOS 표준 필터 */
export const STANDARD_FILTERS = {
  infantCare: { lifeArray: "001", intrsThemaArray: "090" },
  pregnancy: { lifeArray: "007", intrsThemaArray: "080" },
} as const;

export interface BokjiroListItem {
  servId: string;
  servNm: string;
  jurMnofNm: string;
  servDgst: string;
  servDtlLink: string;
  lastModYmd: string;
  onapPsbltYn: boolean | null; // 목록 응답에만 (지자체는 없음 → null)
  lifeArray: string[];
  intrsThemaArray: string[];
  trgterIndvdlArray: string[];
}

export interface BokjiroDetail {
  servId: string;
  servNm: string;
  tgtrDtlCn: string; // 지원대상 → Step 2 판정 산문
  slctCritCn: string; // 선정기준 → Step 2
  alwServCn: string; // 급여 → 카드 요약
  applyMethod: string; // applmetList(070) 신청방법 산문 → 구비서류 추출
  forms: { name: string; url: string | null }[]; // basfrmList(040)
  laws: string[]; // baslawList(030)
  contacts: string[]; // inqplCtadrList (암호문이면 생략)
  homepages: { name: string; url: string | null }[]; // inqplHmpgReldList
  servDtlLink: string;
  lastModYmd: string;
}

const parser = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true, isArray: (n) => ["servList", "applmetList", "basfrmList", "baslawList", "inqplCtadrList", "inqplHmpgReldList"].includes(n) });
const str = (v: unknown) => (v == null ? "" : String(v).trim());
const arr = (v: unknown) =>
  str(v)
    .split(/[,|]/)
    .map((x) => x.trim())
    .filter(Boolean);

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

export function parseList(xml: string): { total: number; items: BokjiroListItem[] } {
  const doc = parser.parse(xml) as Record<string, unknown>;
  checkError(doc);
  const root = (doc.wantedList ?? {}) as { totalCount?: string; servList?: Record<string, unknown>[] };
  const items = (root.servList ?? []).map((r) => ({
    servId: str(r.servId),
    servNm: str(r.servNm),
    jurMnofNm: str(r.jurMnofNm ?? r.ctpvNm),
    servDgst: str(r.servDgst),
    servDtlLink: str(r.servDtlLink),
    lastModYmd: str(r.lastModYmd).replace(/\D/g, "").slice(0, 8),
    onapPsbltYn: r.onapPsbltYn === undefined ? null : str(r.onapPsbltYn) === "Y",
    lifeArray: arr(r.lifeArray),
    intrsThemaArray: arr(r.intrsThemaArray),
    trgterIndvdlArray: arr(r.trgterIndvdlArray),
  }));
  return { total: Number(root.totalCount ?? items.length), items };
}

export function parseDetail(xml: string): BokjiroDetail {
  const doc = parser.parse(xml) as Record<string, unknown>;
  checkError(doc);
  const d = (doc.wantedDtl ?? {}) as Record<string, unknown>;
  const list = (k: string) => (d[k] as Record<string, unknown>[] | undefined) ?? [];
  const byCode = (code: string) => [...list("applmetList"), ...list("basfrmList"), ...list("baslawList"), ...list("inqplCtadrList"), ...list("inqplHmpgReldList")].filter((x) => str(x.wlfareInfoDtlCd) === code);
  return {
    servId: str(d.servId),
    servNm: str(d.servNm),
    tgtrDtlCn: str(d.tgtrDtlCn),
    slctCritCn: str(d.slctCritCn),
    alwServCn: str(d.alwServCn),
    applyMethod: list("applmetList")
      .map((x) => str(x.servSeDetailNm || x.servSeDetailLink))
      .filter(Boolean)
      .join("\n"),
    forms: list("basfrmList").map((x) => ({ name: str(x.servSeDetailNm), url: str(x.servSeDetailLink) || null })),
    laws: list("baslawList").map((x) => str(x.servSeDetailNm)).filter(Boolean),
    contacts: list("inqplCtadrList")
      .map((x) => `${str(x.servSeDetailNm)} ${str(x.servSeDetailLink)}`.trim())
      .filter((x) => x && !looksEncrypted(x.split(" ").pop() ?? "")),
    homepages: [...list("inqplHmpgReldList"), ...byCode("020")].map((x) => ({ name: str(x.servSeDetailNm), url: str(x.servSeDetailLink) || null })),
    servDtlLink: str(d.servDtlLink),
    lastModYmd: str(d.lastModYmd).replace(/\D/g, "").slice(0, 8),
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
