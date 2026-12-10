// 실제 Chromium 에 확장 프로그램 0.2 를 올려 합성 아이사랑 화면으로 끝까지 도는 E2E.
// - 아이사랑 주소(https://www.childcare.go.kr/*)는 tests/fixtures/isarang 합성 화면으로 응답한다. 실제 사이트에 접속하지 않는다.
// - CareOS 탭은 하네스(localhost:3000/agent)가 대신하고, 상태 전이는 Node 쪽 실제 상태 머신(agent/stateMachine)이 한다.
// - 통과해도 '합성 기준 동작'이다. 실제 아이사랑 연동 완료가 아니다.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { initialMachine, transition, TransitionError, type TaskEvent, type TaskMachine } from "@/agent/stateMachine";

const EXT = path.resolve(__dirname, "../../extension");
const FIX = path.resolve(__dirname, "../fixtures/isarang");
const HARNESS = fs.readFileSync(path.join(__dirname, "harness.html"), "utf8");
const ISARANG = "https://www.childcare.go.kr";
const CAREOS = "http://localhost:3000/agent";
const TARGET = "가상 해님 어린이집";
const at = (fx: string, menu = "175") => `${ISARANG}/?menuno=${menu}&fx=${fx}`;

// --- Node 쪽 '서버': 실제 상태 머신 ---
let machine: TaskMachine;
let version = 1;
const log: { event: TaskEvent; ok: boolean }[] = [];
function reset() {
  const now = new Date();
  machine = transition(transition(initialMachine(), { type: "PLAN_READY" }, now), { type: "CHECK_DONE", level: "L4", eligibility: "ELIGIBLE" }, now);
  version = 1;
  log.length = 0;
}

let ctx: BrowserContext;
const external: string[] = [];

test.beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "careos-ext-"));
  ctx = await chromium.launchPersistentContext(dir, {
    channel: "chromium",
    headless: true,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      // 외부 도메인은 DNS 단계에서 전부 막는다. 확장 프로그램이 직접 연 탭의 첫 요청은 Playwright 가로채기를 거치지 않으므로
      // 이 규칙이 없으면 실제 아이사랑에 접속한다 (첫 실행에서 확인한 문제)
      "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost",
    ],
  });
  // 순서: 나중에 등록한 route 가 먼저 — 맨 먼저 '나머지 전부 차단'
  // 테스트는 개발판(channel=dev)으로 돈다 → 검증 전 사이트는 테스터 모드를 켜야 동작
  {
    const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
    await sw.evaluate(() =>
      (globalThis as unknown as { chrome: { storage: { local: { set(v: unknown): Promise<void> } } } }).chrome.storage.local.set({ careosTester: { enabled: true, sites: ["isarang", "bokjiro", "gov24"] } }),
    );
  }
  if (process.env.E2E_DEBUG) {
    ctx.on("page", (pg) => pg.on("console", (m) => console.log(`[page ${pg.url().slice(0, 60)}]`, m.text())));
    const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
    sw.on("console", (m) => console.log("[sw]", m.text()));
  }
  await ctx.route("**/*", (r) => {
    external.push(r.request().url());
    return r.abort();
  });
  await ctx.route(`${ISARANG}/**`, (r) => {
    const fx = new URL(r.request().url()).searchParams.get("fx") ?? "login.html";
    if (!/^[\w-]+\.html$/.test(fx)) return r.fulfill({ status: 404, body: "" });
    const body = fs.readFileSync(path.join(FIX, fx), "utf8");
    return r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8"><title>아이사랑(합성)</title></head><body>${body}</body></html>` });
  });
  // 복지로·정부24 합성 화면 (tests/fixtures/{bokjiro,gov24})
  for (const [host, dir] of [["https://www.bokjiro.go.kr", "bokjiro"], ["https://www.gov.kr", "gov24"]] as const) {
    await ctx.route(`${host}/**`, (r) => {
      const fx = new URL(r.request().url()).searchParams.get("fx") ?? "login.html";
      if (!/^[\w-]+\.html$/.test(fx)) return r.fulfill({ status: 404, body: "" });
      const body = fs.readFileSync(path.join(FIX, "..", dir, fx), "utf8");
      return r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8"><title>${dir}(합성)</title></head><body>${body}</body></html>` });
    });
  }
  await ctx.route(`${CAREOS}**`, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: HARNESS }));
  await ctx.exposeFunction("careosApply", (taskId: string, event: TaskEvent) => {
    // 운영 서버(parseClientEvent)처럼 검토 유효 시간은 서버가 정한다
    if (event.type === "REVIEW_APPROVED") event = { ...event, ttlMs: 5 * 60_000 };
    try {
      machine = transition(machine, event, new Date());
      version += 1;
      log.push({ event, ok: true });
    } catch (e) {
      if (!(e instanceof TransitionError)) throw e;
      log.push({ event, ok: false });
    }
    return { id: taskId, state: machine.state, stateVersion: version };
  });
});
test.afterAll(async () => ctx?.close());
test.beforeEach(() => reset());

async function openCareos(): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(CAREOS);
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.careosExt)).toBe(JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8")).version);
  return p;
}

const state = () => machine.state;
const panel = (p: Page) => p.locator("[data-careos=panel]");
const panelBtn = (p: Page, text: string) => panel(p).locator("button", { hasText: text });

async function linkAndOpen(careos: Page, fx: string): Promise<Page> {
  const opened = ctx.waitForEvent("page");
  await careos.evaluate(
    ([url, name]) =>
      (window as unknown as { linkTask(t: unknown): void }).linkTask({ taskId: "t_e2e", targetName: name, officialUrl: url, state: "EXECUTE", stateVersion: 1 }),
    [at(fx), TARGET],
  );
  const p = await opened;
  // 첫 요청은 DNS 차단으로 실패한다 → Playwright 가 붙은 뒤 같은 주소를 다시 열어 합성 화면으로 응답
  await p.goto(at(fx));
  await expect(panel(p)).toBeVisible();
  return p;
}

async function fill(p: Page) {
  await p.selectOption("[name=childNo]", "C1");
  await p.fill("[name=wishDate]", "2027-03-02");
  await p.check("[name=careType][value=day]");
  await p.fill("[name=tel]", "010-0000-0000");
}

test("부모 본인인증 → 작성 → 검토 → 부모 직접 제출 → 결과 화면 접수번호로 완료", async () => {
  const careos = await openCareos();
  const isarang = await linkAndOpen(careos, "auth.html");

  // 본인인증 화면 → 부모 인증 대기
  await expect.poll(state).toBe("WAIT_USER");
  await expect(panel(isarang)).toContainText("본인인증");

  // 인증을 마치고 신청서로 (부모가 이동)
  await isarang.goto(at("apply.html"));
  await expect.poll(state).toBe("EXECUTE");

  await fill(isarang);
  await panelBtn(isarang, "입력 마쳤어요").click();
  await expect.poll(state).toBe("REVIEW");
  // 검토 창: 칸 이름·채움 여부만 (값 없음)
  await expect(panel(isarang)).toContainText("입소 희망일");
  await expect(panel(isarang)).not.toContainText("2027-03-02");
  await expect(panel(isarang)).not.toContainText("010-0000-0000");

  await panelBtn(isarang, "이 내용이 맞아요").click();
  await expect.poll(state).toBe("SUBMIT");
  const approved = machine.review!.reviewId;
  expect(approved).toMatch(/^[0-9a-f]{32}$/); // 무작위 승인 번호 (화면 값과 무관)

  // 제출 버튼: 초록 테두리만, 확장 프로그램은 누르지 않는다
  const submit = isarang.locator("button", { hasText: "신청하기" });
  await expect(submit).toHaveCSS("outline-style", "solid");
  expect(isarang.url()).toContain("fx=apply.html"); // 아직 제출(이동) 안 됨

  // 승인 뒤 부모가 값을 바꾸면 재검토
  await isarang.check("[name=careType][value=half]");
  await expect.poll(state).toBe("REVIEW");
  expect(machine.review?.invalidated).toBe(true);
  await panelBtn(isarang, "이 내용이 맞아요").click();
  await expect.poll(state).toBe("SUBMIT");
  expect(machine.review!.reviewId).not.toBe(approved);

  // 부모가 직접 제출 → 클릭 '감지' → 결과 화면 → 접수 확인
  await submit.click();
  await isarang.waitForURL(/fx=result\.html/);
  await expect.poll(state).toBe("COMPLETED");
  expect(machine.submitClickSeen).toBe(true);
  expect(machine.evidence).toMatchObject({ source: "result_page" });
  await expect(panel(isarang)).toContainText("접수 확인 완료");

  // 확장 프로그램이 보낸 사건에 입력값·개인정보 없음
  const sent = JSON.stringify(log.map((l) => l.event));
  expect(sent).not.toMatch(/2027-03-02|010-0000-0000|가상아동|C1/);
  // 화면 값에서 나온 확인값(64자리 HMAC)도 서버로 가지 않는다 — 무작위 승인 번호(32자리)와 '바뀌었음' 신호만
  expect(sent).not.toMatch(/[0-9a-f]{64}/);
  expect(log.map((l) => l.event.type)).toEqual(
    expect.arrayContaining(["AUTH_DETECTED", "AUTH_DONE", "PREFILL_DONE", "REVIEW_APPROVED", "PAGE_CHANGED", "SUBMIT_CLICK_SEEN", "RESULT_SEEN", "RECEIPT_CONFIRMED"]),
  );
  await isarang.close();
  await careos.close();
});

test("CareOS 탭이 닫혀 있어도 사건을 쌓아 두었다가 다시 열면 이어서 기록", async () => {
  const careos = await openCareos();
  const isarang = await linkAndOpen(careos, "apply.html");
  await fill(isarang);
  await panelBtn(isarang, "입력 마쳤어요").click();
  await expect.poll(state).toBe("REVIEW");
  await panelBtn(isarang, "이 내용이 맞아요").click();
  await expect.poll(state).toBe("SUBMIT");

  await careos.close(); // 부모가 CareOS 탭을 닫음
  await isarang.locator("button", { hasText: "신청하기" }).click();
  await isarang.waitForURL(/fx=result\.html/);
  await expect(panel(isarang)).toContainText("CareOS 탭이 닫혀 있어요");
  expect(state()).toBe("SUBMIT"); // 아직 반영 안 됨

  const again = await openCareos(); // 다시 열면 쌓인 사건 전달
  await expect.poll(state).toBe("COMPLETED");
  await isarang.close();
  await again.close();
});

test("접수번호가 없으면 신청현황에서 확인, 세션 만료면 UNKNOWN (미제출로 단정 안 함)", async () => {
  const careos = await openCareos();
  const isarang = await linkAndOpen(careos, "apply.html");
  await fill(isarang);
  await panelBtn(isarang, "입력 마쳤어요").click();
  await expect.poll(state).toBe("REVIEW");
  await panelBtn(isarang, "이 내용이 맞아요").click();
  await expect.poll(state).toBe("SUBMIT");

  await isarang.goto(at("result-no-receipt.html"));
  await expect.poll(state).toBe("VERIFY");
  await isarang.waitForTimeout(1500);
  expect(state()).toBe("VERIFY"); // 증거 없이 완료로 보지 않는다
  await panelBtn(isarang, "신청현황 열기").click();
  await isarang.waitForURL(/menuno=178/);
  // 신청현황 메뉴 주소는 합성 화면 라우팅을 위해 fx 를 붙여 다시 연다 (실제 사이트에서는 메뉴 번호만)
  await isarang.goto(at("status.html", "178"));
  await expect.poll(state).toBe("COMPLETED");
  expect(machine.evidence).toMatchObject({ source: "status_page", note: "신청현황에 '대기' 표시" });

  // 세션 만료 경로 (열린 아이사랑 탭이 있으면 확장 프로그램이 새 탭 대신 그 탭을 쓰므로 먼저 닫는다)
  await isarang.close();
  reset();
  const t2 = await linkAndOpen(careos, "apply.html");
  await fill(t2);
  await panelBtn(t2, "입력 마쳤어요").click();
  await expect.poll(state).toBe("REVIEW");
  await panelBtn(t2, "이 내용이 맞아요").click();
  await expect.poll(state).toBe("SUBMIT");
  await t2.goto(at("session-expired.html"));
  await expect.poll(state).toBe("UNKNOWN");
  expect(machine.end).toMatchObject({ category: "RESULT_UNKNOWN", reason: "SESSION_EXPIRED" });
  await t2.close();
  await careos.close();
});

for (const S of [
  { site: "bokjiro", host: "https://www.bokjiro.go.kr", name: "가상 양육 지원", submit: "신청서 제출" },
  { site: "gov24", host: "https://www.gov.kr", name: "가상 아동 지원", submit: "민원신청하기" },
] as const) {
  test(`${S.site}: 인증 → 작성 → 검토 → 부모 제출 → 접수 확인 (계좌번호 등 값은 보내지 않음)`, async () => {
    const careos = await openCareos();
    const url = (fx: string) => `${S.host}/apply?fx=${fx}`;
    const opened = ctx.waitForEvent("page");
    await careos.evaluate(
      ([u, name, site]) =>
        (window as unknown as { linkTask(t: unknown): void }).linkTask({ taskId: `t_${site}`, targetName: name, officialUrl: u, site, state: "EXECUTE", stateVersion: 1 }),
      [url("auth.html"), S.name, S.site],
    );
    const p = await opened;
    await p.goto(url("auth.html"));
    await expect(panel(p)).toBeVisible();
    await expect.poll(state).toBe("WAIT_USER");
    await p.goto(url("apply.html"));
    await expect.poll(state).toBe("EXECUTE");
    await p.selectOption("[name=childSeq]", "K1");
    await p.check("[name=payWay][value=bank]");
    await p.selectOption("[name=bankCd]", "088");
    await p.fill("[name=acctNo]", "111-222-333333");
    await p.fill("[name=telNo]", "010-0000-0000");
    await p.check("[name=agree]");
    await panelBtn(p, "입력 마쳤어요").click();
    await expect.poll(state).toBe("REVIEW");
    await panelBtn(p, "이 내용이 맞아요").click();
    await expect.poll(state).toBe("SUBMIT");
    const submit = p.locator("button", { hasText: S.submit });
    await expect(submit).toHaveCSS("outline-style", "solid"); // 테두리만, 누르지 않음
    expect(p.url()).toContain("fx=apply.html");
    await submit.click(); // 부모가 직접
    await p.waitForURL(/fx=result\.html/);
    await expect.poll(state).toBe("COMPLETED");
    expect(machine.submitClickSeen).toBe(true);
    expect(JSON.stringify(log.map((l) => l.event))).not.toMatch(/111-222|010-0000|가상보호자|K1/);
    await p.close();
    await careos.close();
  });
}

test("다른 사이트 작업은 아이사랑 화면에 안내 창을 띄우지 않는다", async () => {
  const careos = await openCareos();
  const opened = ctx.waitForEvent("page");
  await careos.evaluate(() =>
    (window as unknown as { linkTask(t: unknown): void }).linkTask({ taskId: "t_gov", targetName: "가상 아동 지원", officialUrl: "https://www.gov.kr/apply?fx=apply.html", site: "gov24", state: "EXECUTE", stateVersion: 1 }),
  );
  const gov = await opened;
  const isa = await ctx.newPage();
  await isa.goto(at("apply.html"));
  await isa.waitForTimeout(1500);
  await expect(panel(isa)).toBeHidden();
  await isa.close();
  await gov.close();
  await careos.close();
});

test("테스터 모드를 끄면 검증 전 사이트 연결을 거절한다 (안내 창·탭 없음)", async () => {
  const sw = ctx.serviceWorkers()[0];
  type Chrome = { chrome: { storage: { local: { set(v: unknown): Promise<void> } } } };
  await sw.evaluate(() => (globalThis as unknown as Chrome).chrome.storage.local.set({ careosTester: { enabled: false, sites: [] } }));
  try {
    const careos = await openCareos();
    const before = ctx.pages().length;
    await careos.evaluate(() =>
      (window as unknown as { linkTask(t: unknown): void }).linkTask({ taskId: "t_off", targetName: "가상 아동 지원", officialUrl: "https://www.gov.kr/apply?fx=apply.html", site: "gov24", state: "EXECUTE", stateVersion: 1 }),
    );
    await careos.waitForTimeout(1500);
    expect(ctx.pages().length).toBe(before); // 새 탭이 열리지 않음
    await careos.close();
  } finally {
    await sw.evaluate(() => (globalThis as unknown as Chrome).chrome.storage.local.set({ careosTester: { enabled: true, sites: ["isarang", "bokjiro", "gov24"] } }));
  }
});

test("신청서 채우기(합성): 가족 정보 1회 입력 → 미리보기 → 고른 칸만 입력 → 바뀌면 승인 무효 → 다음(제출 아님) → 서류는 부모가 → 오류 읽기", async () => {
  const careos = await openCareos();
  const isarang = await linkAndOpen(careos, "form1.html");
  await expect.poll(state).toBe("EXECUTE");
  await expect(panel(isarang)).toContainText("가족 정보를 한 번 입력하면");

  const FAMILY = { applicantName: "가상보호자", applicantPhone: "010-1234-5678", address: "서울 동작구 가상로 1", childName: "가상아동", childBirthDate: "2024-06-01", hopeStartDate: "2027-03-02" };
  const sendFamily = (values: Record<string, string>) =>
    careos.evaluate(
      ([taskId, v]) =>
        new Promise<{ ok: boolean; invalidated: boolean }>((res) => {
          const h = (e: MessageEvent) => {
            if (e.data?.source === "careos-ext" && e.data.type === "task-family-ack") {
              window.removeEventListener("message", h);
              res({ ok: e.data.ok, invalidated: e.data.invalidated });
            }
          };
          window.addEventListener("message", h);
          window.postMessage({ source: "careos-app", type: "task-family", taskId, values: v }, location.origin);
        }),
      ["t_e2e", values] as const,
    );
  expect(await sendFamily(FAMILY)).toEqual({ ok: true, invalidated: false });

  // 미리보기: 값을 보여 주기만 (아직 화면은 그대로)
  await panelBtn(isarang, "가족 정보로 채우기 미리보기").click();
  await expect(panel(isarang)).toContainText("보호자 연락처");
  await expect(panel(isarang)).toContainText("010-1234-5678");
  await expect(isarang.locator("[name=nm]")).toHaveValue("");
  // 부모가 연락처는 빼고 승인
  await panel(isarang).locator("li", { hasText: "보호자 연락처" }).locator("input[type=checkbox]").uncheck();
  await panelBtn(isarang, "고른 칸 입력하기").click();
  await expect(isarang.locator("[name=nm]")).toHaveValue("가상보호자");
  await expect(isarang.locator("[name=childSeq]")).toHaveValue("K1");
  await expect(isarang.locator("[name=hope]")).toHaveValue("2027-03-02");
  await expect(isarang.locator("[name=hp]")).toHaveValue(""); // 고르지 않은 칸
  await expect(isarang.locator("[name=juminBack]")).toHaveValue(""); // 비밀 칸
  await expect(panel(isarang)).toContainText("5칸 입력했어요");

  // 승인한 칸(아이 이름)의 값이 바뀌면 승인 무효 → 다시 미리보기부터
  expect(await sendFamily({ ...FAMILY, childName: "가상둘째" })).toEqual({ ok: true, invalidated: true });
  await expect(panelBtn(isarang, "가족 정보로 채우기 미리보기")).toBeVisible();
  await panelBtn(isarang, "가족 정보로 채우기 미리보기").click();
  await expect(panel(isarang)).toContainText("가상둘째");
  await panelBtn(isarang, "고른 칸 입력하기").click();
  await expect(isarang.locator("[name=childSeq]")).toHaveValue("K2");

  // 최종이 아닌 '다음'만 누른다
  await panelBtn(isarang, "다음 화면으로 (제출 아님)").click();
  await isarang.waitForURL(/fx=form2\.html/);
  await expect(panel(isarang)).toContainText("서류 칸 2개");
  await expect(panelBtn(isarang, "다음 화면으로")).toHaveCount(0); // 최종 신청 화면에는 '다음' 없음
  // 서류는 부모가 직접 고른다 (확장 프로그램은 개수만 본다)
  await isarang.setInputFiles("[name=doc1]", { name: "가상증명서.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  await expect(panel(isarang)).toContainText("고른 파일 1개");
  await isarang.waitForTimeout(1500);
  expect(isarang.url()).toContain("fx=form2.html"); // 최종 신청 버튼은 누르지 않았다
  expect(state()).toBe("EXECUTE");

  // 오류 화면: 오류 문구를 읽고 다시 미리보기로
  await isarang.goto(at("form1-error.html"));
  await expect(panel(isarang)).toContainText("올바르지 않습니다");
  await expect(panelBtn(isarang, "미리보기 다시")).toBeVisible();

  // 서버로 간 사건에 가족 정보가 없다
  const sent = JSON.stringify(log.map((l) => l.event));
  for (const v of [...Object.values(FAMILY), "가상둘째", "가상증명서"]) expect(sent).not.toContain(v);
  await isarang.close();
  await careos.close();
});

test("공개판(0.2.1): 테스터 설정을 넣어도 검증 전 신청 기능이 켜지지 않고, 복지로·정부24 권한이 없다", async () => {
  const zipPath = path.resolve(__dirname, "../../public/extension/careos-helper.zip");
  test.skip(!fs.existsSync(zipPath), "공개판 zip 이 없으면 npm run build:extension 먼저");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "careos-pub-"));
  execFileSync("unzip", ["-q", zipPath, "-d", dir]);
  const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  expect(m.version).toBe("0.2.1");
  expect(JSON.stringify(m.host_permissions)).not.toMatch(/bokjiro|gov\.kr|localhost/);
  const pub = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "careos-pubprof-")), {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"],
  });
  try {
    await pub.route("**/*", (r) => r.abort());
    await pub.route(`${ISARANG}/**`, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><meta charset="utf-8"><body>${fs.readFileSync(path.join(FIX, "apply.html"), "utf8")}</body>` }));
    const sw = pub.serviceWorkers()[0] ?? (await pub.waitForEvent("serviceworker"));
    await sw.evaluate(() =>
      (globalThis as unknown as { chrome: { storage: { local: { set(v: unknown): Promise<void> } } } }).chrome.storage.local.set({ careosTester: { enabled: true, sites: ["isarang"] } }),
    );
    // 공개판은 localhost 에 붙지 않으므로, 확장 프로그램 안에서 직접 작업 연결을 시도해 본다
    const r = await sw.evaluate(async () => {
      const g = globalThis as unknown as { CAREOS_CHANNEL: string; CareOSAdapters: Record<string, unknown> };
      return { channel: g.CAREOS_CHANNEL, sites: Object.keys(g.CareOSAdapters) };
    });
    expect(r).toEqual({ channel: "public", sites: ["isarang"] });
    const p = await pub.newPage();
    await p.goto(at("apply.html"));
    await p.waitForTimeout(1200);
    await expect(p.locator("[data-careos=panel]")).toBeHidden(); // 작업 연결이 없으니 안내 창 없음
  } finally {
    await pub.close();
  }
});

test("확장 프로그램이 직접 연 탭도 실제 아이사랑에 닿지 않는다 (DNS 차단)", async () => {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const opened = ctx.waitForEvent("page");
  // 서비스 워커 안에서 도는 코드라 chrome 은 그쪽 전역이다
  await sw.evaluate(() => (globalThis as unknown as { chrome: { tabs: { create(o: { url: string }): Promise<unknown> } } }).chrome.tabs.create({ url: "https://www.childcare.go.kr/" }));
  const p = await opened;
  await p.waitForTimeout(1500);
  // 합성 응답이거나(가로채기 성공) 이름 풀이 실패 화면이어야 한다 — 실제 사이트 내용이면 안 된다
  const html = await p.content().catch(() => "");
  expect(html.includes("아이사랑(합성)") || !/아이사랑|childcare/i.test(html)).toBe(true);
  await p.close();
});

test("실제 사이트·외부로 나간 요청이 없다", async () => {
  // 위 시나리오에서 차단된 외부 요청 (예: 폰트·분석 스크립트) 이 있었다면 여기 쌓인다. 아이사랑은 전부 합성 응답.
  expect(external.filter((u) => /childcare\.go\.kr|bokjiro\.go\.kr|gov\.kr/.test(u))).toEqual([]);
});
