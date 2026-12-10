// Agent Browser 의 '앱 쪽' 실행기 (플랫폼 중립 TypeScript). 크롬 확장 프로그램 background.js 의 신청서 채우기 규칙과 같다.
//   - 가족 정보: 이 객체 메모리에만 (30분 뒤 사용 안 함·삭제). 서버·디스크로 보내지 않는다.
//   - 승인: 부모가 고른 칸과 그 값의 HMAC(작업별 무작위 salt). 승인한 칸의 값이 바뀌면 무효.
//   - 이동: 최종이 아닌 '다음'만, 작업당 30번.
//   - 페이지와는 PagePort 로만 말한다 (React Native WebView · WKWebView · 테스트용 Playwright 가 각자 구현).
// 쓰는 곳: mobile 앱(Android WebView·iOS WKWebView) · 테스트(tests/browser/agentBrowser.spec.ts). 확장 프로그램은 같은 규칙을 background.js 에 갖고 있다.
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
  send<T = Record<string, unknown>>(cmd: "STATUS" | "PREVIEW" | "APPLY" | "NEXT", payload?: Record<string, unknown>): Promise<T>;
}

const norm = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export class AgentBrowserHost {
  private values: Record<string, string> | null = null;
  private setAt = 0;
  private approved: { keys: string[]; digest: string; id: string } | null = null;
  private nav = 0;
  private readonly salt: string;

  constructor(
    private readonly opts: { subtle: SubtleCrypto; random: (n: number) => Uint8Array; now?: () => number } ,
  ) {
    this.salt = hex(opts.random(32).buffer as ArrayBuffer);
  }

  private now() {
    return this.opts.now ? this.opts.now() : Date.now();
  }
  private live(): Record<string, string> | null {
    if (this.values && this.now() - this.setAt >= FAMILY_TTL_MS) this.clearFamily(); // 보관 기간이 지나면 지운다
    return this.values;
  }
  private async hmac(text: string) {
    const key = await this.opts.subtle.importKey("raw", new TextEncoder().encode(this.salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hex(await this.opts.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  }
  private subset(values: Record<string, string>, keys: string[]) {
    return JSON.stringify([...keys].sort().map((k) => [k, values[k] ?? ""]));
  }

  /** 1회 입력한 가족 정보 (허용한 칸·길이만). 승인한 칸 값이 바뀌면 승인 무효 */
  async setFamily(v: FamilyValues & { facilityName?: string }): Promise<{ invalidated: boolean }> {
    const clean: Record<string, string> = {};
    for (const k of KEYS) {
      const s = norm((v as Record<string, unknown>)[k]);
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

  /** 부모가 고른 칸 승인 → 승인 번호 */
  async approve(keys: string[]): Promise<string | null> {
    const v = this.live();
    if (!v) return null;
    const ok = [...new Set(keys.filter((k) => (KEYS as readonly string[]).includes(k) && v[k]))];
    if (!ok.length) return null;
    const id = hex(this.opts.random(16).buffer as ArrayBuffer);
    this.approved = { keys: ok, digest: await this.hmac(this.subset(v, ok)), id };
    return id;
  }

  /** 승인한 칸·값이 지금도 같을 때만 그 칸만 입력 */
  async apply(page: PagePort, approvalId: string): Promise<{ filled: string[]; failed: string[] } | { invalid: true }> {
    const v = this.live();
    const a = this.approved;
    if (!v || !a || a.id !== approvalId || (await this.hmac(this.subset(v, a.keys))) !== a.digest) {
      this.approved = null;
      return { invalid: true };
    }
    const r = await page.send<{ filled?: string[]; failed?: string[]; error?: string }>("APPLY", { values: Object.fromEntries(a.keys.map((k) => [k, v[k]])) });
    return { filled: r.filled ?? [], failed: r.failed ?? (r.error ? a.keys : []) };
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
  }
}
