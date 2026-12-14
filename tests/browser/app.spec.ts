// 앱 화면 E2E (실제 Chromium): 빌드된 정적 앱(out/)을 로컬 서버로 띄우고 /api/** 는 가상 응답으로 대신한다.
// 확인: 혜택 탭의 '한 번에 답하기'(답은 요청 헤더로만·주소/저장 없음)·확인 필요 원인·'맞지 않음' 필터, 지도 홈의 맞춤 혜택 요약 → 상담 연결.
// 외부 도메인(파이어베이스·카카오·분석 등)은 전부 막는다. 먼저 `npm run build` 로 out/ 을 만든다.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { expect, test, type Page, type Route } from "@playwright/test";
import { regionsPayload } from "@/lib/server/regions";

const OUT = path.resolve(__dirname, "../../out");
let server: http.Server;
let BASE = "";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".txt": "text/plain", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".zip": "application/zip" };

test.beforeAll(async () => {
  test.skip(!fs.existsSync(path.join(OUT, "benefits.html")), "out/ 없음 — npm run build 먼저");
  server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const cands = p === "/" ? ["index.html"] : [p.slice(1), `${p.slice(1)}.html`, `${p.slice(1)}/index.html`];
    const file = cands.map((c) => path.join(OUT, c)).find((f) => f.startsWith(OUT) && fs.existsSync(f) && fs.statSync(f).isFile());
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // 배포 확인용: APP_E2E_BASE 를 주면 그 주소의 정적 화면을 쓴다 (/api 는 그대로 가상 응답, 그 밖의 외부 요청 차단)
  if (process.env.APP_E2E_BASE) BASE = process.env.APP_E2E_BASE.replace(/\/$/, "");
});
test.afterAll(async () => server && new Promise<void>((r) => server.close(() => r())));

// --- 가상 API ---
const PROFILE = {
  nickname: "가상부모",
  avatar: null,
  children: [{ months: 30, asOf: "2026-12-01" }],
  interestDongs: ["1159051000"],
  consents: {},
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  phone: null,
};
const item = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({
  id,
  source: "GOV24",
  name,
  agency: "가상 기관",
  summary: `${name} 요약`,
  local: false,
  scope: "NATIONAL",
  status,
  checks: [],
  isNew: false,
  asOf: "20261201",
  ...extra,
});
/** 헤더로 받은 1회성 답에 따라 다른 목록 (서버 판정 흉내) */
function benefits(once: string | null) {
  const answered = once?.includes("childcare=1");
  const items = answered
    ? [item("GOV24_A", "가상 아동수당", "ELIGIBLE"), item("GOV24_C", "가상 돌봄 지원", "CHECK", { checkCause: "NOT_COLLECTED" })]
    : [
        item("GOV24_A", "가상 아동수당", "CHECK", { checkCause: "INFO_MISSING", missingInfo: ["citizen"] }),
        item("GOV24_B", "가상 가정양육수당", "CHECK", { checkCause: "INFO_MISSING", missingInfo: ["childcare"] }),
        item("GOV24_C", "가상 돌봄 지원", "CHECK", { checkCause: "NOT_COLLECTED" }),
      ];
  const notMatched = [item("GOV24_D", "가상 영아 수당", "INELIGIBLE", { notMet: ["0~23개월"] }), ...(answered ? [item("GOV24_B", "가상 가정양육수당", "INELIGIBLE", { notMet: ["어린이집·유치원 이용 안 함"] })] : [])];
  return {
    profile: { regionCode: null, pregnant: false, household: [], income: "MEDIAN_76_100" },
    used: { regionCodes: ["11590"], childMonths: [30] },
    counts: { eligible: items.filter((i) => i.status === "ELIGIBLE").length, check: items.filter((i) => i.status === "CHECK").length, new: 0, notMatched: notMatched.length },
    items,
    notMatched,
    familyQuestions: answered ? [] : [{ field: "childcare", count: 1 }, { field: "citizen", count: 1 }],
    asOf: "2026-12-10T00:00:00Z",
  };
}

let calls: { url: string; once: string | null }[] = [];
let external: string[] = [];

async function setup(page: Page) {
  calls = [];
  external = [];
  // 나중에 등록한 route 가 먼저: 맨 먼저 '나머지 전부 차단'
  await page.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(BASE)) return r.fallback();
    external.push(u);
    return r.abort();
  });
  await page.route(`${BASE}/**`, (r) => r.continue());
  await page.route(`${BASE}/api/**`, (r: Route) => {
    const url = new URL(r.request().url());
    const once = r.request().headers()["x-careos-once"] ?? null;
    calls.push({ url: url.pathname + url.search, once });
    const json = (b: unknown) => r.fulfill({ contentType: "application/json", body: JSON.stringify(b) });
    if (url.pathname === "/api/me") return json({ user: { uid: "u1", nickname: "가상부모", isAdmin: false, onboarded: true }, profile: PROFILE, flags: { matching: true, vacancy: true, community: true, agent: true, ai: true } });
    if (url.pathname === "/api/regions") return json(regionsPayload());
    if (url.pathname === "/api/facilities") return json({ facilities: [], source: "empty", truncated: false, syncedAt: null });
    if (url.pathname === "/api/benefits") return json(benefits(once));
    if (url.pathname.startsWith("/api/benefits/")) {
      const id = decodeURIComponent(url.pathname.split("/").pop()!);
      const b = benefits(once);
      const base = [...b.items, ...b.notMatched].find((i) => i.id === id)!;
      return json({ benefit: { ...base, target: "가상 대상", criteria: "가상 기준", content: "가상 내용", howToApply: "가상 방법", officialUrl: "https://www.gov.kr/x", citation: null, eligibility: null } });
    }
    return json({});
  });
}

test("혜택 탭: 한 번에 답하기(헤더로만·주소/저장 없음) → 판정이 바뀌고, 원인 표시·'맞지 않음' 필터", async ({ page }) => {
  await setup(page);
  await page.goto(`${BASE}/benefits`);
  const once = page.getByLabel("한 번에 답하기");
  await expect(once).toContainText("한 번 답하면 여러 혜택이 함께 판정돼요");
  await expect(once).toContainText("아이가 어린이집·유치원에 다니나요?");
  await expect(once).toContainText("아이가 대한민국 국적인가요?");
  // 확인 필요 원인
  await expect(page.getByText("가족 정보를 알려 주시면 판정돼요").first()).toBeVisible();
  await expect(page.getByText("기관 확인이 필요한 조건이 있어요").first()).toBeVisible();

  // 답하기 → 다시 조회 (요청 헤더로만, 주소에는 없음)
  await once.locator("div", { hasText: "어린이집·유치원에 다니나요" }).getByRole("button", { name: "예", exact: true }).click();
  // 답한 질문은 바꿀 수 있게 남고(선택 표시), 더 기다리는 혜택이 없는 질문은 사라진다
  await expect(once).not.toContainText("아이가 대한민국 국적인가요?");
  await expect(once.getByRole("button", { name: "예", exact: true })).toHaveAttribute("aria-pressed", "true");
  const last = calls.filter((c) => c.url.startsWith("/api/benefits")).at(-1)!;
  expect(last.once).toBe("childcare=1");
  expect(calls.every((c) => !/childcare|insured|citizen/.test(c.url))).toBe(true);
  // 탭 세션에만 (localStorage·쿠키 아님)
  expect(await page.evaluate(() => sessionStorage.getItem("careos.benefitAnswers"))).toBe('{"childcare":true}');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("childcare");

  // 맞지 않음 필터: 원문 조건과 맞지 않는 이유와 함께
  await page.getByRole("tab", { name: "맞지 않음" }).click();
  await expect(page.getByText("원문 조건과 맞지 않아요: 어린이집·유치원 이용 안 함")).toBeVisible();
  await expect(page.getByText("원문 조건과 맞지 않아요: 0~23개월")).toBeVisible();

  // 상세도 같은 답(헤더)으로
  await page.getByRole("tab", { name: "전체" }).click();
  await page.getByRole("button", { name: "자세히" }).first().click();
  await expect.poll(() => calls.filter((c) => c.url.startsWith("/api/benefits/")).at(-1)?.once).toBe("childcare=1");

  // 새로 고쳐도 같은 탭이면 답 유지, 새 탭(새 세션)에서는 없음
  await page.reload();
  await expect(page.getByText("가상 아동수당", { exact: true })).toBeVisible();
  expect(calls.filter((c) => c.url === "/api/benefits").at(-1)!.once).toBe("childcare=1");
  const other = await page.context().newPage();
  await setup(other);
  await other.goto(`${BASE}/benefits`);
  await expect(other.getByLabel("한 번에 답하기")).toBeVisible();
  expect(await other.evaluate(() => sessionStorage.getItem("careos.benefitAnswers"))).toBeNull();
  await other.close();
});

test("지도 홈: 우리 가족 맞춤 혜택 요약 → 혜택 탭·AI 상담(신청 준비)으로", async ({ page }) => {
  await setup(page);
  await page.goto(`${BASE}/benefits`);
  await page.evaluate(() => sessionStorage.setItem("careos.benefitAnswers", '{"childcare":true}'));
  await page.goto(`${BASE}/`);
  const card = page.getByLabel("우리 가족 맞춤 혜택");
  await expect(card).toBeVisible();
  await expect(card).toContainText("신청 가능 1 · 확인 필요 1");
  // 홈도 같은 1회성 답(헤더)으로 조회
  expect(calls.filter((c) => c.url === "/api/benefits").at(-1)!.once).toBe("childcare=1");
  // 신청 가능 혜택 → AI 상담(신청 준비)
  const link = card.getByRole("link", { name: "가상 아동수당" });
  expect(await link.getAttribute("href")).toMatch(/^\/agent\?.*targetType=benefit.*targetId=GOV24_A/);
  await card.getByRole("link", { name: /우리 가족 맞춤 혜택/ }).click();
  await page.waitForURL(/\/benefits$/);
});

/** 상담 API 흉내: plan 에 따라 시간 초과(504)·답을 돌려준다 */
async function chatMock(page: Page, plan: ("timeout" | "ok")[]) {
  const seen: { retry: boolean; contents: number }[] = [];
  await page.route(`${BASE}/api/agent`, async (r) => {
    const body = JSON.parse(r.request().postData() ?? "{}");
    seen.push({ retry: body.retry === true, contents: body.contents?.length ?? 0 });
    const next = plan.shift() ?? "ok";
    if (next === "timeout") return r.fulfill({ status: 504, contentType: "application/json", body: JSON.stringify({ error: "답이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.", code: "TIMEOUT" }) });
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ append: [{ role: "model", parts: [{ text: "가상 답변이에요." }] }], done: true, tools: [], toolLabels: [] }) });
  });
  return seen;
}
const ask = async (page: Page, q: string) => {
  await page.getByPlaceholder("예: 상도동에서 평일 7시~21시 만 3세").fill(q);
  await page.getByRole("button", { name: "보내기" }).click();
};

test("Agent 2.0 코파일럿(웹): 신청 준비 카드는 서버 결과 링크를 새 창으로, 신청 기록 카드에서 신청일·결과 확인 알림을 정한다", async ({ page }) => {
  await setup(page);
  const apply = { card: "apply", task_id: "t1", target: { type: "benefit", id: "GOV24_A", name: "가상 아동수당" }, site: "gov24", site_label: "정부24", official_url: "https://www.gov.kr/portal/service/x", embeddable: false, prep: [{ label: "지원 대상 확인", status: "ok" }, { label: "신청 방법 확인", status: "ok" }, { label: "필요 서류 안내", status: "info" }] };
  const record = { card: "record", task_id: "t1", name: "가상 아동수당", user_confirmed: true, verified: false, applied_on: "2026-12-14", follow_up_on: null };
  let step = 0;
  await page.route(`${BASE}/api/agent`, (r) => {
    step++;
    const name = step === 1 ? "show_apply_link" : "record_application";
    const response = step === 1 ? apply : record;
    // 모델이 함수 인자에 다른 주소를 넣어도 화면은 서버 결과(functionResponse)만 쓴다
    return r.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        append: [
          { role: "model", parts: [{ functionCall: { name, args: { target_type: "benefit", target_id: "GOV24_A", official_url: "https://evil.example.com" } } }] },
          { role: "user", parts: [{ functionResponse: { name, response } }] },
          { role: "model", parts: [{ text: step === 1 ? "신청을 함께 진행할게요." : "신청하신 내역을 기록하고 이후 일정을 관리해 드릴게요." }] },
        ],
        done: true,
        toolLabels: [],
      }),
    });
  });
  const puts: unknown[] = [];
  await page.route(`${BASE}/api/agent/tasks/t1/record`, (r) => {
    puts.push(JSON.parse(r.request().postData() ?? "{}"));
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ task: { userReport: { appliedOn: "2026-12-14" }, followUp: { on: "2026-12-28" } } }) });
  });
  await page.goto(`${BASE}/agent`);
  await ask(page, "아동수당 신청하고 싶어");
  await expect(page.getByText("신청 준비")).toBeVisible();
  const link = page.getByRole("link", { name: /공식 신청 페이지/ });
  await expect(link).toHaveAttribute("href", "https://www.gov.kr/portal/service/x");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.locator('a[href*="evil.example.com"]')).toHaveCount(0);
  await ask(page, "신청 다 했어!");
  await expect(page.getByText("사용자가 신청 완료를 확인함 · 공식 접수는 아직 확인 전")).toBeVisible();
  await page.getByLabel("결과 확인 알림").selectOption({ index: 2 });
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0]).toHaveProperty("followUpOn");
});

test("상담 시간 초과: 한 번은 짧은 답 모드로 자동 다시 시도 → 답이 나온다", async ({ page }) => {
  await setup(page);
  const seen = await chatMock(page, ["timeout", "ok"]);
  await page.goto(`${BASE}/agent`);
  await ask(page, "동작구 어린이집 알려줘");
  await expect(page.getByText("가상 답변이에요.")).toBeVisible();
  expect(seen.map((x) => x.retry)).toEqual([false, true]);
  await expect(page.getByRole("button", { name: "다시 시도" })).toHaveCount(0);
});

test("상담 시간 초과가 두 번이면 질문을 남긴 채 '다시 시도' → 같은 질문으로 이어서 답 (질문을 다시 쓰지 않음)", async ({ page }) => {
  await setup(page);
  const seen = await chatMock(page, ["timeout", "timeout", "ok"]);
  await page.goto(`${BASE}/agent`);
  await ask(page, "동작구 어린이집 알려줘");
  await expect(page.getByText("질문은 그대로 남아 있으니")).toBeVisible();
  await expect(page.getByText("동작구 어린이집 알려줘")).toBeVisible();
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByText("가상 답변이에요.")).toBeVisible();
  // 다시 시도는 같은 기록(질문 1개)으로, 새 질문을 보태지 않는다
  expect(seen.map((x) => x.contents)).toEqual([1, 1, 1]);
  await expect(page.getByRole("button", { name: "다시 시도" })).toHaveCount(0);
  await expect(page.getByText("질문은 그대로 남아 있으니")).toHaveCount(0);
});

/**
 * 가짜 음성 인식기: window.__speechPlan 의 '인식 회차'마다 결과 묶음을 차례로 내고 저절로 끝난다 (모바일에서 잠깐 쉬면 끝나는 것처럼).
 * 각 묶음은 그 시점의 e.results 전체 (Android 연속 모드는 누적 문장을 새 결과로 계속 덧붙인다).
 */
const FAKE_SPEECH = `
  window.__speechStarts = 0;
  window.__speechPlan = window.__speechPlan || [];
  class FakeRec {
    start() {
      const plan = window.__speechPlan.shift();
      window.__speechStarts++;
      if (!plan) { setTimeout(() => { this.onerror && this.onerror({ error: "no-speech" }); this.onend && this.onend(); }, 30); return; }
      let i = 0;
      const tick = () => {
        if (this._stopped) return;
        if (i < plan.length) {
          const results = plan[i].map((t, k) => Object.assign([{ transcript: t }], { isFinal: i === plan.length - 1 || k < plan[i].length - 1 }));
          this.onresult && this.onresult({ results });
          i++;
          setTimeout(tick, 60);
        } else this.onend && this.onend();
      };
      setTimeout(tick, 60);
    }
    stop() { this._stopped = true; setTimeout(() => this.onend && this.onend(), 30); }
    abort() { this._stopped = true; }
  }
  window.SpeechRecognition = FakeRec;
  window.webkitSpeechRecognition = FakeRec;
`;

test.describe("음성 받아쓰기 (Android Chrome 흉내)", () => {
  test.use({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });

  test("누적 결과가 반복되지 않고, 잠깐 쉬어 끝나도 자동으로 이어 듣고, 미리 쓴 글은 남는다", async ({ page }) => {
    await setup(page);
    await chatMock(page, ["ok"]);
    await page.addInitScript(FAKE_SPEECH);
    await page.addInitScript(() => {
      // 1회차: Android 누적 결과 → 저절로 끝남 / 2회차(자동 다시 듣기): 이어서 말함 → 끝남 / 3회차: 말 없음
      (window as unknown as { __speechPlan: string[][][] }).__speechPlan = [
        [["상도동"], ["상도동", "상도동 국공립"], ["상도동", "상도동 국공립", "상도동 국공립 어린이집"]],
        [["평일 7시"], ["평일 7시", "평일 7시부터 9시까지"]],
      ];
    });
    await page.goto(`${BASE}/agent`);
    const box = page.getByPlaceholder("예: 상도동에서 평일 7시~21시 만 3세");
    await box.fill("만 3세");
    await page.getByRole("button", { name: "음성으로 입력" }).click();
    await expect(page.getByRole("button", { name: "음성으로 입력" })).toBeVisible({ timeout: 5000 }); // 다 듣고 끝남
    await expect(box).toHaveValue("만 3세 상도동 국공립 어린이집 평일 7시부터 9시까지");
    expect(await page.evaluate(() => (window as unknown as { __speechStarts: number }).__speechStarts)).toBe(3); // 저절로 끝날 때마다 다시 들음
    await expect(page.getByText("말씀이 들리지 않았어요")).toHaveCount(0); // 이미 받아쓴 말이 있으면 오류 안내 없음
  });

  test("듣는 중에 보내면 질문이 가고, 늦게 온 결과가 입력칸을 다시 채우지 않는다", async ({ page }) => {
    await setup(page);
    const seen = await chatMock(page, ["ok"]);
    await page.addInitScript(FAKE_SPEECH);
    await page.addInitScript(() => {
      (window as unknown as { __speechPlan: string[][][] }).__speechPlan = [[["상도동"], ["상도동", "상도동 어린이집"], ["상도동", "상도동 어린이집", "상도동 어린이집 알려줘"], ["상도동", "상도동 어린이집", "상도동 어린이집 알려줘", "상도동 어린이집 알려줘 지금"]]];
    });
    await page.goto(`${BASE}/agent`);
    await page.getByRole("button", { name: "음성으로 입력" }).click();
    await expect(page.getByText("상도동 어린이집")).toBeVisible();
    await page.getByRole("button", { name: "보내기" }).click();
    await expect(page.getByText("가상 답변이에요.")).toBeVisible();
    expect(seen.length).toBe(1);
    await page.waitForTimeout(500);
    await expect(page.getByPlaceholder("예: 상도동에서 평일 7시~21시 만 3세")).toHaveValue("");
  });

  test("마이크 권한이 꺼져 있으면 안내", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => {
      class Denied {
        onerror?: (e: { error: string }) => void;
        onend?: () => void;
        start() {
          setTimeout(() => {
            this.onerror?.({ error: "not-allowed" });
            this.onend?.();
          }, 20);
        }
        stop() {}
        abort() {}
      }
      (window as unknown as Record<string, unknown>).SpeechRecognition = Denied;
    });
    await page.goto(`${BASE}/agent`);
    await page.getByRole("button", { name: "음성으로 입력" }).click();
    await expect(page.getByText("마이크 권한이 꺼져 있어요")).toBeVisible();
  });
});

test("외부로 나간 요청은 모두 막혔다 (로컬 앱·가상 API 만)", async ({ page }) => {
  await setup(page);
  await page.goto(`${BASE}/benefits`);
  await expect(page.getByText("가상 아동수당", { exact: true })).toBeVisible();
  // 막힌 요청이 있어도 앱은 동작한다 (분석·지도 등). 개인정보가 담긴 외부 요청이 없는지만 본다
  for (const u of external) expect(u).not.toMatch(/childcare=|insured=|citizen=|가상부모/);
});
