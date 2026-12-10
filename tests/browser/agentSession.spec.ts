// M1: 앱 내장 Agent Browser 한 작업 전 과정 (합성 사이트 서버 + 같은 상태 머신).
// 앱 화면(React Native)이 쓰는 것과 같은 AgentSession·AgentBrowserHost·페이지 실행기로,
//   본인인증 감지 → (부모 인증) → 신청서: 1회 입력·미리보기·고른 칸만 입력 → 최종 아닌 '다음' → 서류(부모) → 입력 마침
//   → 검토(칸 이름만) → 검토 승인(무작위 번호) → 승인 뒤 부모가 값을 바꾸면 재검토 → 제출 버튼 테두리 → 부모가 직접 제출(클릭 감지)
//   → 결과 화면 → 접수번호 → 접수 확인 완료 → 가족 정보 삭제
// Chromium(≈Android WebView)·WebKit(≈iOS WKWebView) × 아이사랑·복지로·정부24. 실제 사이트 접속 없음 (localhost 합성 서버만).
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { webcrypto } from "node:crypto";
import { chromium, expect, test, webkit, type Browser, type Page } from "@playwright/test";
import { AgentBrowserHost, type PagePort } from "@/agent/browserHost";
import { AgentSession, type PanelModel } from "@/agent/browserHost/session";
import { localSync } from "@/agent/browserHost/sync";

const EXT = path.resolve(__dirname, "../../extension");
const FAMILY = { applicantName: "가상보호자", applicantPhone: "010-1234-5678", address: "서울 동작구 가상로 1", childName: "가상아동", childBirthDate: "2024-06-01", hopeStartDate: "2027-03-02" };
const SITES = [
  { site: "isarang", q: "?menuno=175&", adapter: "adapters/isarang.js" },
  { site: "bokjiro", q: "?", adapter: "adapters/bokjiro.js" },
  { site: "gov24", q: "?", adapter: "adapters/gov24.js" },
] as const;
const bundle = (adapter: string, site: string) =>
  [`window.__careosSite=${JSON.stringify(site)};`, ...[adapter, "observe.js", "flow.js", "fill.js", "webview-runtime.js"].map((f) => fs.readFileSync(path.join(EXT, f), "utf8"))].join("\n;\n");

let server: ChildProcess;
let BASE = "";
// 합성 사이트 서버를 따로 띄운다 (에뮬레이터에서 쓰는 것과 같은 scripts/synthetic-sites.mjs)
test.beforeAll(async () => {
  server = spawn(process.execPath, [path.resolve(__dirname, "../../scripts/synthetic-sites.mjs"), "0", "127.0.0.1"], { stdio: ["ignore", "pipe", "inherit"] });
  const port = await new Promise<number>((resolve, reject) => {
    server.stdout!.on("data", (b: Buffer) => {
      const m = /SYNTHETIC_PORT=(\d+)/.exec(String(b));
      if (m) resolve(Number(m[1]));
    });
    server.on("exit", (c) => reject(new Error(`합성 서버 종료 ${c}`)));
  });
  BASE = `http://127.0.0.1:${port}`;
});
test.afterAll(() => {
  server?.kill();
});

/** react-native-webview 흉내: onMessage → 결과는 PagePort, 그 밖은 session.onPageMessage. 페이지가 뜰 때마다 주입 */
async function connect(page: Page, site: (typeof SITES)[number], onPage: (m: Record<string, unknown>) => void) {
  const waiters = new Map<string, (v: Record<string, unknown>) => void>();
  const all: Record<string, unknown>[] = [];
  await page.exposeFunction("__careosNative", (raw: string) => {
    const m = JSON.parse(raw) as Record<string, unknown>;
    all.push(m);
    if (m.type === "RESULT" && typeof m.id === "string") waiters.get(m.id)?.(m);
    else onPage(m);
  });
  await page.addInitScript(`window.ReactNativeWebView={postMessage:function(s){window.__careosNative(s)}};`);
  page.on("load", () => void page.evaluate(bundle(site.adapter, site.site)).catch(() => {}));
  let n = 0;
  const port: PagePort = {
    async send(cmd, payload = {}) {
      const id = `c${++n}`;
      const done = new Promise<Record<string, unknown>>((r) => waiters.set(id, r));
      await page.evaluate(([m]) => (window as unknown as { __careosAgent: { handle(x: unknown): void } }).__careosAgent.handle(m), [{ id, cmd, ...payload }] as const);
      return (await done) as never;
    },
  };
  return { port, all };
}

for (const engine of [
  { name: "Chromium(≈Android WebView)", type: chromium },
  { name: "WebKit(≈iOS WKWebView)", type: webkit },
]) {
  test.describe(`M1 Agent Browser 전 과정 · ${engine.name}`, () => {
    let browser: Browser;
    test.beforeAll(async () => {
      browser = await engine.type.launch(engine.type === chromium ? { args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost, EXCLUDE 127.0.0.1"] } : {});
    });
    test.afterAll(async () => browser?.close());

    for (const site of SITES) {
      test(`${site.site}: 인증 → 채우기 → 다음 → 서류 → 검토 승인 → 변경 시 재검토 → 부모 제출 → 접수 확인`, async () => {
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        const external: string[] = [];
        page.on("request", (r) => !r.url().startsWith(BASE) && !r.url().startsWith("data:") && external.push(r.url()));

        const sync = localSync();
        const host = new AgentBrowserHost({ subtle: webcrypto.subtle as unknown as SubtleCrypto, random: (k) => webcrypto.getRandomValues(new Uint8Array(k)) });
        let model: PanelModel | null = null;
        let session!: AgentSession;
        const { port, all } = await connect(page, site, (m) => void session?.onPageMessage(m));
        session = new AgentSession({ host, port, sync, task: { id: "t_m1", site: site.site, targetName: "가상 해님 어린이집", state: "EXECUTE", stateVersion: 1 }, onChange: (m) => (model = m) });
        const state = () => session.state;
        const url = (fx: string) => `${BASE}/${site.site}/${site.q}fx=${fx}`;

        // 1) 본인인증 화면 → 부모 인증 대기
        await page.goto(url("auth.html"));
        await expect.poll(state).toBe("WAIT_USER");
        // 부모가 인증을 마치고 신청서로 (합성 링크)
        await page.getByText("(합성) 인증을 마치고 신청서로").click();
        await expect.poll(state).toBe("EXECUTE");

        // 2) 1회 입력 → 미리보기 → 연락처는 빼고 승인 → 고른 칸만 입력
        await session.setFamily(FAMILY);
        await session.tick();
        expect(model!.actions.preview).toBe(true);
        await session.startPreview();
        expect(model!.preview!.filter((i) => i.status === "WILL_FILL")).toHaveLength(6);
        session.toggle("applicantPhone");
        await session.applyPicked();
        await expect(page.locator("[name=nm]")).toHaveValue("가상보호자");
        await expect(page.locator("[name=hp]")).toHaveValue("");
        await expect(page.locator("[name=juminBack]")).toHaveValue("");
        expect(model!.note).toContain("5칸 입력했어요");

        // 3) 최종이 아닌 '다음' → 서류 화면 → 부모가 파일 선택·동의
        await session.next();
        await page.waitForURL(/fx=form2\.html/);
        await expect.poll(() => model?.files.count).toBe(2);
        expect(model!.actions.next).toBe(false);
        await page.setInputFiles("[name=doc1]", { name: "가상증명서.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
        await expect.poll(() => model?.files.attached).toBe(1);
        await page.check("[name=agree]");

        // 4) 입력 마침 → 검토 (칸 이름·채움만, 값 없음) → 검토 승인 → 제출 단계
        await expect.poll(() => model?.actions.prefillDone).toBe(true);
        await session.prefillDone();
        expect(state()).toBe("REVIEW");
        expect(model!.reviewFields.map((f) => f.label).join(" ")).toContain("동의");
        expect(JSON.stringify(model!.reviewFields)).not.toContain("Y");
        await session.approveReview();
        expect(state()).toBe("SUBMIT");
        const firstReview = sync.machine().review!.reviewId;
        expect(firstReview).toMatch(/^[0-9a-f]{32}$/);
        await expect(page.locator("button[type=submit]")).toHaveCSS("outline-style", "solid"); // 테두리만

        // 5) 승인 뒤 부모가 값을 바꾸면 재검토 (서버엔 '바뀌었음'만)
        await page.uncheck("[name=agree]");
        await expect.poll(state).toBe("REVIEW");
        expect(sync.machine().review?.invalidated).toBe(true);
        await page.check("[name=agree]");
        await session.approveReview();
        expect(state()).toBe("SUBMIT");
        expect(sync.machine().review!.reviewId).not.toBe(firstReview);

        // 6) 부모가 직접 제출 → 클릭 감지 → 결과 화면 → 접수 확인
        expect(page.url()).toContain("fx=form2.html"); // Agent 는 누르지 않았다
        await page.locator("button[type=submit]").click();
        await page.waitForURL(/fx=result\.html/);
        await expect.poll(state).toBe("COMPLETED");
        expect(sync.machine().submitClickSeen).toBe(true);
        expect(sync.machine().evidence).toMatchObject({ source: "result_page" });
        expect(host.familyValues()).toBeNull(); // 작업 끝 → 가족 정보 삭제
        expect(model!.ended).toBe(true);

        // 상태 사건 기록에 값·확인값 없음, 외부 요청 없음
        const events = JSON.stringify(sync.log);
        expect(sync.log.map((l) => l.event)).toEqual(expect.arrayContaining(["AUTH_DETECTED", "AUTH_DONE", "PREFILL_DONE", "REVIEW_APPROVED", "PAGE_CHANGED", "SUBMIT_CLICK_SEEN", "RESULT_SEEN", "RECEIPT_CONFIRMED"]));
        for (const v of Object.values(FAMILY)) expect(events).not.toContain(v);
        expect(JSON.stringify(all.filter((m) => m.type !== "RESULT"))).not.toMatch(/가상보호자|010-1234|가상증명서/);
        expect(external).toEqual([]);
        await ctx.close();
      });
    }

    test("결과 화면이 오류·세션 만료면 '결과 확인 필요' → 신청현황 확인 (재제출 안내 없음)", async () => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      const site = SITES[0];
      const sync = localSync();
      const host = new AgentBrowserHost({ subtle: webcrypto.subtle as unknown as SubtleCrypto, random: (k) => webcrypto.getRandomValues(new Uint8Array(k)) });
      let session!: AgentSession;
      const { port } = await connect(page, site, (m) => void session?.onPageMessage(m));
      session = new AgentSession({ host, port, sync, task: { id: "t_m1b", site: site.site, targetName: "가상 해님 어린이집", state: "EXECUTE", stateVersion: 1 } });
      await page.goto(`${BASE}/${site.site}/${site.q}fx=form2.html`);
      await expect.poll(() => session.state).toBe("EXECUTE");
      await page.check("[name=agree]");
      await session.prefillDone();
      await session.approveReview();
      expect(session.state).toBe("SUBMIT");
      await page.goto(`${BASE}/${site.site}/${site.q}fx=session-expired.html`);
      await expect.poll(() => session.state).toBe("UNKNOWN");
      expect(session.model().actions.startRecovery).toBe(true);
      await session.startRecovery();
      expect(session.state).toBe("RECOVERING");
      await page.goto(`${BASE}/${site.site}/?menuno=178&fx=status.html`);
      await expect.poll(() => session.state).toBe("COMPLETED");
      expect(sync.machine().evidence).toMatchObject({ source: "status_page" });
      await ctx.close();
    });
  });
}
