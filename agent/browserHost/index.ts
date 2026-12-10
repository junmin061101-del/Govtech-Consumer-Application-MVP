// Agent Browser 의 '앱 쪽' 실행기 (플랫폼 중립 TypeScript). 크롬 확장 프로그램 background.js 의 신청서 채우기 규칙과 같다.
//   - 가족 정보: 이 객체 메모리에만 (30분 뒤 사용 안 함·삭제). 서버·디스크로 보내지 않는다.
//   - 승인: 부모가 고른 칸과 그 값의 HMAC(작업별 무작위 salt). 승인한 칸의 값이 바뀌면 무효.
//   - 이동: 최종이 아닌 '다음'만, 작업당 30번.
//   - 페이지와는 PagePort 로만 말한다 (React Native WebView · WKWebView · 테스트용 Playwright 가 각자 구현).
// 쓰는 곳 (규칙 한 벌): 크롬 확장 프로그램 background.js(esbuild 로 묶은 extension/agent-host.js) · mobile 앱(Android WebView·iOS WKWebView) · 테스트.
//   - 검토 승인(제출 전): 화면 칸·값 묶음의 HMAC 을 여기서만 계산·비교하고, 밖으로는 무작위 승인 번호와 '바뀌었음'만 나간다.
//   - 확장 프로그램 service worker 는 언제든 꺼질 수 있어 snapshot()/restore() 로 브라우저 세션 저장소에 둔다.
// 상대 경로: 모바일(Metro)에서도 같은 파일을 그대로 번들한다
import { FAMILY_FIELDS, type FamilyValues } from "../../lib/familyFields";

export const FAMILY_TTL_MS = 30 * 60_000;
export const MAX_NAV = 30;
const KEYS = [...FAMILY_FIELDS.map(([k]) => k), "facilityName"] as const;

export interface PreviewItem {
  key: string;
  label: string;
  value: string;
  status: "WILL_FILL" | "SAME" | "NO_FIELD" | "NO_VALUE" | "NO_OPTION";
  fieldLabel?: string;
  private: boolean;
}
export interface PageStatus {
  site: string;
  path: string;
  screen: string;
  fillReady: boolean;
  loggedIn: boolean;
  sessionExpired: boolean;
  receipt: string | null;
  errors: string[];
  files: number;
  attached: number;
  hasNext: boolean;
  hasSubmit: boolean;
}
/** 페이지 실행기(extension/webview-runtime.js)에 명령을 보내고 결과를 받는다 */
export interface PagePort {
  send<T = Record<string, unknown>>(cmd: "STATUS" | "PREVIEW" | "APPLY" | "NEXT" | "OBSERVE" | "DECIDE" | "MARK_SUBMIT", payload?: Record<string, unknown>): Promise<T>;
}

const norm = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b instanceof Uint8Array ? b : b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export interface HostDeps {
  subtle: SubtleCrypto;
  random: (n: number) => Uint8Array;
  now?: () => number;
  /** 작업별 무작위 salt (확장 프로그램은 작업 연결 때 만든 것을 넘긴다). 없으면 새로 만든다 */
  salt?: string;
}

/** 저장용 상태 (확장 프로그램: chrome.storage.session — 브라우저 세션 메모리, 디스크·서버 아님) */
export interface HostSnapshot {
  values: Record<string, string> | null;
  setAt: number;
  approved: { keys: string[]; digest: string; id: string } | null;
  nav: number;
  review: { digest: string; id: string } | null;
}

export class AgentBrowserHost {
  private values: Record<string, string> | null = null;
  private setAt = 0;
  private approved: HostSnapshot["approved"] = null;
  private nav = 0;
  private review: HostSnapshot["review"] = null;
  readonly salt: string;

  constructor(private readonly opts: HostDeps) {
    this.salt = opts.salt ?? hex(opts.random(32));
  }

  /** 저장해 둔 상태로 다시 만든다 (service worker 재시작·앱 화면 재생성) */
  static restore(snap: HostSnapshot | null | undefined, deps: HostDeps): AgentBrowserHost {
    const h = new AgentBrowserHost(deps);
    if (snap) {
      h.values = snap.values ? { ...snap.values } : null;
      h.setAt = snap.setAt ?? 0;
      h.approved = snap.approved ?? null;
      h.nav = snap.nav ?? 0;
      h.review = snap.review ?? null;
    }
    return h;
  }

  snapshot(): HostSnapshot {
    return { values: this.values, setAt: this.setAt, approved: this.approved, nav: this.nav, review: this.review };
  }

  private now() {
    return this.opts.now ? this.opts.now() : Date.now();
  }
  private live(): Record<string, string> | null {
    // 보관 기간이 지나면 가족 정보와 그 승인을 지운다
    if (this.values && this.now() - this.setAt >= FAMILY_TTL_MS) {
      this.values = null;
      this.approved = null;
    }
    return this.values;
  }
  private async hmac(text: string) {
    const key = await this.opts.subtle.importKey("raw", new TextEncoder().encode(this.salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hex(await this.opts.subtle.sign("HMAC", key, new TextEncoder().encode(String(text ?? ""))));
  }
  private subset(values: Record<string, string>, keys: string[]) {
    return JSON.stringify([...keys].sort().map((k) => [k, values[k] ?? ""]));
  }

  // --- 가족 정보 (1회 입력) ---

  /** 허용한 칸·길이만 남긴다. 승인한 칸 값이 바뀌면 승인 무효 */
  async setFamily(v: (FamilyValues & { facilityName?: string }) | Record<string, unknown>): Promise<{ invalidated: boolean }> {
    const clean: Record<string, string> = {};
    for (const k of KEYS) {
      const s = norm((v as Record<string, unknown>)?.[k]);
      if (s) clean[k] = s;
    }
    const had = this.approved;
    this.values = clean;
    this.setAt = this.now();
    if (had && (await this.hmac(this.subset(clean, had.keys))) !== had.digest) this.approved = null;
    return { invalidated: Boolean(had && !this.approved) };
  }

  clearFamily() {
    this.values = null;
    this.approved = null;
  }

  /** 미리보기용 값 (보관 기간 안일 때만) */
  familyValues(): Record<string, string> | null {
    const v = this.live();
    return v ? { ...v } : null;
  }
  approvedKeys(): string[] | null {
    this.live();
    return this.approved ? [...this.approved.keys] : null;
  }
  navLeft() {
    return MAX_NAV - this.nav;
  }

  // --- 승인 기반 입력 ---

  /** 부모가 고른 칸 승인 → 승인 번호 (값이 있는 허용 칸만) */
  async approve(keys: string[]): Promise<string | null> {
    const v = this.live();
    if (!v) return null;
    const ok = [...new Set((Array.isArray(keys) ? keys : []).filter((k) => (KEYS as readonly string[]).includes(k) && v[k]))];
    if (!ok.length) return null;
    const id = hex(this.opts.random(16));
    this.approved = { keys: ok, digest: await this.hmac(this.subset(v, ok)), id };
    return id;
  }

  /** 승인한 칸·값이 지금도 같을 때만 그 칸의 값 (다르면 승인 무효) */
  async approvedValues(approvalId: string): Promise<{ values: Record<string, string> } | { invalid: true }> {
    const v = this.live();
    const a = this.approved;
    // 다른 승인 번호(예: 오래된 화면의 요청)는 거절만 하고 지금 승인은 그대로 둔다
    if (!v || !a || a.id !== approvalId) return { invalid: true };
    // 승인한 칸의 값이 바뀌었으면 승인 무효
    if ((await this.hmac(this.subset(v, a.keys))) !== a.digest) {
      this.approved = null;
      return { invalid: true };
    }
    return { values: Object.fromEntries(a.keys.map((k) => [k, v[k]])) };
  }

  /** 최종이 아닌 이동 한 번 세기 (작업당 MAX_NAV) */
  countNav(): { ok: true; left: number } | { ok: false; reason: "cap" } {
    if (this.nav >= MAX_NAV) return { ok: false, reason: "cap" };
    this.nav += 1;
    return { ok: true, left: MAX_NAV - this.nav };
  }

  // --- 검토 승인 (제출 전, 화면 값 묶음) ---

  /** 화면 칸·값 묶음(observe.digestInput) 승인 → 무작위 승인 번호. 값·확인값은 밖으로 나가지 않는다 */
  async approveReview(entries: string): Promise<string> {
    const id = hex(this.opts.random(16));
    this.review = { digest: await this.hmac(entries), id };
    return id;
  }
  /** 승인 뒤 화면 값이 바뀌었는가 (승인 전이면 false) */
  async reviewChanged(entries: string): Promise<boolean> {
    if (!this.review) return false;
    return (await this.hmac(entries)) !== this.review.digest;
  }
  hasReview() {
    return Boolean(this.review);
  }

  // --- 페이지와 함께 (앱 내장 Agent Browser) ---

  status(page: PagePort) {
    return page.send<PageStatus>("STATUS");
  }

  /** 미리보기 (화면은 바꾸지 않는다) */
  async preview(page: PagePort): Promise<PreviewItem[]> {
    const v = this.live();
    if (!v) return [];
    const r = await page.send<{ items?: PreviewItem[]; error?: string }>("PREVIEW", { values: v });
    return r.items ?? [];
  }

  /** 승인한 칸·값이 지금도 같을 때만 그 칸만 입력 */
  async apply(page: PagePort, approvalId: string): Promise<{ filled: string[]; failed: string[] } | { invalid: true }> {
    const a = await this.approvedValues(approvalId);
    if ("invalid" in a) return a;
    const r = await page.send<{ filled?: string[]; failed?: string[]; error?: string }>("APPLY", { values: a.values });
    return { filled: r.filled ?? [], failed: r.failed ?? (r.error ? Object.keys(a.values) : []) };
  }

  /** 최종이 아닌 '다음' (작업당 MAX_NAV 번) */
  async next(page: PagePort): Promise<{ ok: boolean; reason?: "cap" | "no-next" }> {
    if (this.nav >= MAX_NAV) return { ok: false, reason: "cap" };
    const r = await page.send<{ clicked: boolean }>("NEXT");
    if (!r.clicked) return { ok: false, reason: "no-next" };
    this.nav += 1;
    return { ok: true };
  }

  /** 작업 끝 (접수 확인·미제출·인계·그만둠): 가족 정보·승인 삭제 */
  end() {
    this.clearFamily();
    this.nav = 0;
    this.review = null;
  }
}
