// CareOS 2.0 §5.2 PlaybookAdapter — 범용 자율 클릭 금지. 핵심 서비스는 단계별 어댑터로 고정하고, LLM 은 예외 팝업·질문 응대만.
// - 단계마다 성공 검증(expected) 필수. 실패하면 즉시 MANUAL 로 강등, 추측 클릭 금지.
// - 인증 화면을 만나면 멈추고 부모에게(1차 HITL), 제출 화면을 만나면 멈추고 부모에게(2차 HITL). 최종 제출 버튼은 절대 누르지 않는다.
// - 실행은 부모 기기 안(WebView·확장 프로그램)에서. 서버 Playwright 는 S1 실패 사이트의 폴백일 뿐이다(§1 불변 조건 2).
import type { FamilyProfileValues } from "./profileKeys";

export type { FamilyProfileValues } from "./profileKeys";

export interface FormError {
  field: string | null;
  message: string;
}

/** 실행기가 다루는 화면 (WebView·확장 프로그램·Playwright 가 각자 구현) */
export interface PageDriver {
  goto(url: string): Promise<void>;
  click(selector: string): Promise<void>;
  fill(selector: string, value: string): Promise<void>;
  select(selector: string, value: string): Promise<void>;
  upload(selector: string, fileRef: string): Promise<void>;
  waitFor(selector: string, timeoutMs: number): Promise<boolean>;
  exists(selector: string): Promise<boolean>;
  url(): string;
  text(): Promise<string>;
}

export interface PlaybookStep {
  action: "NAVIGATE" | "CLICK" | "FILL" | "SELECT" | "UPLOAD" | "WAIT_FOR";
  /** role+aria-label+라벨 텍스트 우선 (id 는 개편에 취약). 예: 'label=보호자 성명', 'role=button[name=다음]' */
  selector: string;
  profileKey?: keyof FamilyProfileValues;
  /** 단계 성공 검증 (필수) */
  expected: { text?: string; url?: string; selector?: string };
  optional?: boolean;
  timeoutMs?: number;
}

export interface PlaybookAdapter {
  id: string;
  title: string;
  /** API 로 못 받는 진입 URL 하드코딩 (§3.2) */
  entryUrl: string;
  /** 진입 URL 을 실제 화면에서 확인했는가 (아니면 S1 스파이크 때 확인) */
  verified: boolean;
  auth: "SIMPLE" | "CERT_OR_SIMPLE";
  steps: PlaybookStep[];
  detectAuth(pageText: string, url: string): boolean;
  detectSubmit(pageText: string, url: string): boolean;
  extractErrors(pageText: string): FormError[];
  fallback?: "LLM_ASSIST" | "MANUAL";
}

// --- 공통 감지기 ---
const AUTH_RE = /간편\s*인증|공동\s*인증서|금융\s*인증서|본인\s*인증|인증서\s*로그인|카카오\s*인증|PASS\s*인증|네이버\s*인증/;
const SUBMIT_RE = /최종\s*(신청|제출)|신청서\s*제출|신청\s*내용을\s*확인|위\s*내용으로\s*신청|제출하시겠습니까|신청하시겠습니까/;
const ERROR_RE = /(?:^|\n)\s*(?:※|\*|!|오류|에러)?\s*([^\n]{0,40}(?:입력해\s*주세요|선택해\s*주세요|올바르지\s*않|필수\s*항목|확인해\s*주세요)[^\n]{0,40})/g;

export const detectAuthCommon = (t: string) => AUTH_RE.test(t);
export const detectSubmitCommon = (t: string) => SUBMIT_RE.test(t);
export function extractErrorsCommon(t: string): FormError[] {
  return [...t.matchAll(ERROR_RE)].map((m) => ({ field: null, message: m[1].trim() })).slice(0, 10);
}

/** 최종 제출로 보이는 클릭은 어댑터에 넣을 수 없다 (부모가 직접) */
const FINAL_CLICK_RE = /(제출|신청하기|신청\s*완료|최종\s*신청|접수하기|submit)/i;

export class PlaybookDefinitionError extends Error {}

/** 어댑터 정의 검사: 모든 단계에 expected, 최종 제출 클릭 금지 */
export function assertValidAdapter(a: PlaybookAdapter): PlaybookAdapter {
  for (const [i, s] of a.steps.entries()) {
    if (!s.expected || (!s.expected.text && !s.expected.url && !s.expected.selector)) throw new PlaybookDefinitionError(`${a.id} ${i + 1}단계에 성공 검증(expected)이 없어요`);
    if (s.action === "CLICK" && FINAL_CLICK_RE.test(s.selector)) throw new PlaybookDefinitionError(`${a.id} ${i + 1}단계: 최종 제출 클릭은 부모가 직접 해요`);
  }
  return a;
}

const common = { detectAuth: (t: string) => detectAuthCommon(t), detectSubmit: (t: string) => detectSubmitCommon(t), extractErrors: extractErrorsCommon, fallback: "MANUAL" as const };

/**
 * §5.2 핵심 서비스 어댑터. 선택자·단계는 S1 스파이크(실기기 WebView)에서 실제 화면으로 채운다 —
 * 지금은 진입과 인증 감지까지만 정의하고, 그 뒤는 MANUAL(부모에게 해당 화면 직접 요청)로 넘긴다.
 */
export const ADAPTERS: PlaybookAdapter[] = ([
  {
    id: "bokjiro.childcare_fee",
    title: "보육료 지원",
    entryUrl: "https://www.bokjiro.go.kr",
    verified: false,
    auth: "SIMPLE",
    steps: [{ action: "NAVIGATE", selector: "https://www.bokjiro.go.kr", expected: { url: "bokjiro.go.kr" } }],
    ...common,
  },
  {
    id: "bokjiro.home_care_allowance",
    title: "가정양육수당 (svcId 134200005012)",
    entryUrl: "https://www.bokjiro.go.kr",
    verified: false,
    auth: "SIMPLE",
    steps: [{ action: "NAVIGATE", selector: "https://www.bokjiro.go.kr", expected: { url: "bokjiro.go.kr" } }],
    ...common,
  },
  {
    id: "bokjiro.idolbom",
    title: "아이돌봄서비스",
    entryUrl: "https://www.bokjiro.go.kr",
    verified: false,
    auth: "SIMPLE",
    steps: [{ action: "NAVIGATE", selector: "https://www.bokjiro.go.kr", expected: { url: "bokjiro.go.kr" } }],
    ...common,
  },
  {
    id: "isarang.waitlist",
    title: "어린이집 입소대기(등록대기) 신청",
    // 2026-11-12 아이사랑 첫 화면 링크에서 확인한 메뉴 (lib/isarang.ts 와 같은 값)
    entryUrl: "https://www.childcare.go.kr/?menuno=175",
    verified: true,
    auth: "CERT_OR_SIMPLE",
    steps: [{ action: "NAVIGATE", selector: "https://www.childcare.go.kr/?menuno=175", expected: { url: "childcare.go.kr" } }],
    ...common,
  },
  {
    id: "bokjiro.child_allowance",
    title: "아동수당",
    entryUrl: "https://www.bokjiro.go.kr",
    verified: false,
    auth: "SIMPLE",
    steps: [{ action: "NAVIGATE", selector: "https://www.bokjiro.go.kr", expected: { url: "bokjiro.go.kr" } }],
    ...common,
  },
  {
    id: "isarang.timecare",
    title: "시간제보육·보육시설 이용 신청",
    entryUrl: "https://www.childcare.go.kr",
    verified: false,
    auth: "CERT_OR_SIMPLE",
    steps: [{ action: "NAVIGATE", selector: "https://www.childcare.go.kr", expected: { url: "childcare.go.kr" } }],
    ...common,
  },
] satisfies PlaybookAdapter[]).map(assertValidAdapter);

export interface RunResult {
  status: "WAIT_AUTH" | "WAIT_SUBMIT" | "MANUAL" | "DONE_STEPS";
  /** 멈춘 단계 (0부터) */
  at: number;
  reason?: string;
  errors: FormError[];
  /** 자동 채움률 = 채운 칸 / 채울 칸 (§5.2 로그 지표) */
  filled: number;
  fillable: number;
  fillRate: number;
}

/**
 * 어댑터 실행. 값은 기기 메모리의 프로필에서만 가져온다(profile). 인증·제출 화면을 만나면 멈춘다.
 * 이어서 실행할 때는 startAt 으로 멈춘 다음 단계부터.
 */
export async function runPlaybook(a: PlaybookAdapter, page: PageDriver, profile: Partial<FamilyProfileValues>, startAt = 0): Promise<RunResult> {
  assertValidAdapter(a);
  const fillable = a.steps.filter((s) => s.action === "FILL" || s.action === "SELECT").length;
  let filled = 0;
  const result = (status: RunResult["status"], at: number, reason?: string, errors: FormError[] = []): RunResult => ({
    status,
    at,
    reason,
    errors,
    filled,
    fillable,
    fillRate: fillable ? filled / fillable : 1,
  });

  for (let i = startAt; i < a.steps.length; i++) {
    const s = a.steps[i];
    const t = s.timeoutMs ?? 15_000;
    try {
      if (s.action === "NAVIGATE") await page.goto(s.selector);
      else if (s.action === "WAIT_FOR") {
        if (!(await page.waitFor(s.selector, t)) && !s.optional) return result("MANUAL", i, `화면을 찾지 못함: ${s.selector}`);
      } else if (s.action === "CLICK") await page.click(s.selector);
      else if (s.action === "UPLOAD") await page.upload(s.selector, String(profile[s.profileKey!] ?? ""));
      else {
        const v = s.profileKey ? profile[s.profileKey] : undefined;
        if (v == null || v === "") {
          if (s.optional) continue;
          return result("MANUAL", i, `값 없음: ${String(s.profileKey)}`);
        }
        if (s.action === "FILL") await page.fill(s.selector, String(v));
        else await page.select(s.selector, String(v));
        filled++;
      }
    } catch (e) {
      if (s.optional) continue;
      return result("MANUAL", i, `단계 실패: ${(e as Error).message}`);
    }
    // 성공 검증 (추측으로 넘어가지 않는다)
    const text = await page.text();
    const ok =
      (!s.expected.url || page.url().includes(s.expected.url)) &&
      (!s.expected.text || text.includes(s.expected.text)) &&
      (!s.expected.selector || (await page.exists(s.expected.selector)));
    if (!ok && !s.optional) return result("MANUAL", i, "단계 결과를 확인하지 못함", a.extractErrors(text));
    if (a.detectAuth(text, page.url())) return result("WAIT_AUTH", i);
    if (a.detectSubmit(text, page.url())) return result("WAIT_SUBMIT", i);
  }
  return result("DONE_STEPS", a.steps.length);
}
