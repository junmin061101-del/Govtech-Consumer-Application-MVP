// 앱 내장 Agent Browser PoC: 크롬 확장 프로그램이 아니라 'WebView 주입' 방식으로 같은 공통 엔진·어댑터가 도는지.
// - Chromium(≈ Android WebView) · WebKit(≈ iOS WKWebView) 두 엔진에서 같은 시나리오.
// - 앱(네이티브) 쪽은 agent/browserHost(가족 정보·승인 HMAC·무효·이동 한도), 페이지 쪽은 extension/webview-runtime.js.
// - 공식 사이트 주소는 합성 화면(tests/fixtures/*/form*.html)으로 응답하고, 그 밖의 요청은 모두 막는다. 실제 사이트 접속 없음.
// 통과해도 '합성 기준 기술 검증'이다. 실기기 WebView·본인인증 앱 전환·실제 사이트 검증은 별도.
import fs from "node:fs";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { chromium, expect, test, webkit, type Browser, type Page } from "@playwright/test";
import { AgentBrowserHost, MAX_NAV, type PagePort, type PageStatus } from "@/agent/browserHost";

const EXT = path.resolve(__dirname, "../../extension");
const FIX = path.resolve(__dirname, "../fixtures");
const SITES = [
  { site: "isarang", origin: "https://www.childcare.go.kr", q: "?menuno=175&", adapter: "adapters/isarang.js", name: "nm", phone: "hp", child: "childSeq" },
  { site: "bokjiro", origin: "https://www.bokjiro.go.kr", q: "?", adapter: "adapters/bokjiro.js", name: "nm", phone: "hp", child: "childSeq" },
  { site: "gov24", origin: "https://www.gov.kr", q: "?", adapter: "adapters/gov24.js", name: "nm", phone: "hp", child: "childSeq" },
] as const;
const FAMILY = { applicantName: "가상보호자", applicantPhone: "010-1234-5678", address: "서울 동작구 가상로 1", childName: "가상아동", childBirthDate: "2024-06-01", hopeStartDate: "2027-03-02" };

/** WebView 주입 묶음 (react-native-webview 의 injectedJavaScript 로 넣을 문자열과 같은 것) */
const bundle = (adapter: string, site: string) =>
  [`window.__careosSite=${JSON.stringify(site)};`, ...[adapter, "observe.js", "flow.js", "fill.js", "webview-runtime.js"].map((f) => fs.readFileSync(path.join(EXT, f), "utf8"))].join("\n;\n");

/** Playwright 로 흉내 낸 네이티브 브리지: postMessage ↔ handle (실기기에서는 onMessage ↔ injectJavaScript) */
async function bridge(page: Page, site: (typeof SITES)[number]) {
  const inbox: Record<string, unknown>[] = [];
  const waiters = new Map<string, (v: Record<string, unknown>) => void>();
  await page.exposeFunction("__careosNative", (raw: string) => {
    const m = JSON.parse(raw) as Record<string, unknown>;
    inbox.push(m);
    if (m.type === "RESULT" && typeof m.id === "string") waiters.get(m.id)?.(m);
  });
  // 페이지가 뜰 때마다 주입 (onLoadEnd → injectJavaScript 와 같은 시점)
  await page.addInitScript(`window.ReactNativeWebView={postMessage:function(s){window.__careosNative(s)}};`);
  const inject = async () => page.evaluate(bundle(site.adapter, site.site));
  page.on("load", () => void inject().catch(() => {}));
  let n = 0;
  const port: PagePort = {
    async send(cmd, payload = {}) {
      const id = `c${++n}`;
      const done = new Promise<Record<string, unknown>>((r) => waiters.set(id, r));
      await page.evaluate(([m]) => (window as unknown as { __careosAgent: { handle(x: unknown): void } }).__careosAgent.handle(m), [{ id, cmd, ...payload }] as const);
      return (await done) as never;
    },
  };
  return { port, inbox, inject };
}

for (const engine of [
  { name: "Chromium(≈Android WebView)", type: chromium },
  { name: "WebKit(≈iOS WKWebView)", type: webkit },
]) {
  test.describe(`Agent Browser PoC · ${engine.name}`, () => {
    let browser: Browser;
    test.beforeAll(async () => {
      browser = await engine.type.launch(engine.type === chromium ? { args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"] } : {});
    });
    test.afterAll(async () => browser?.close());

    for (const site of SITES) {
      test(`${site.site}: 1회 입력 → 미리보기 → 고른 칸만 입력 → 값 바뀌면 승인 무효 → 다음(제출 아님) → 서류는 부모 → 오류 읽기 → 다시 띄워도 복구`, async () => {
        const ctx = await browser.newContext({ userAgent: engine.type === chromium ? "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36" : undefined });
        const page = await ctx.newPage();
        const external: string[] = [];
        await page.route("**/*", (r) => {
          const u = new URL(r.request().url());
          if (u.origin === site.origin) {
            const fx = u.searchParams.get("fx") ?? "form1.html";
            if (!/^[\w-]+\.html$/.test(fx)) return r.fulfill({ status: 404, body: "" });
            const body = fs.readFileSync(path.join(FIX, site.site, fx), "utf8");
            return r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body>${body}</body></html>` });
          }
          external.push(u.href);
          return r.abort();
        });
        const { port, inbox } = await bridge(page, site);
        const host = new AgentBrowserHost({ subtle: webcrypto.subtle as unknown as SubtleCrypto, random: (k) => webcrypto.getRandomValues(new Uint8Array(k)) });
        const url = (fx: string) => `${site.origin}/${site.q}fx=${fx}`;
        const val = (name: string) => page.locator(`[name=${name}]`).inputValue();
        const ready = () => expect.poll(() => inbox.filter((m) => m.type === "READY").length, { timeout: 5000 });

        await page.goto(url("form1.html"));
        await ready().toBeGreaterThan(0);
        const st = (await host.status(port)) as PageStatus;
        expect(st).toMatchObject({ site: site.site, fillReady: true, hasNext: true, hasSubmit: false });

        // 1회 입력 → 미리보기 (화면은 그대로)
        await host.setFamily(FAMILY);
        const items = await host.preview(port);
        expect(items.filter((i) => i.status === "WILL_FILL").map((i) => i.key).sort()).toEqual(Object.keys(FAMILY).sort());
        expect(await val(site.name)).toBe("");

        // 부모가 연락처는 빼고 승인 → 고른 칸만
        const id = (await host.approve(Object.keys(FAMILY).filter((k) => k !== "applicantPhone")))!;
        const r1 = await host.apply(port, id);
        expect(r1).toMatchObject({ failed: [] });
        expect(await val(site.name)).toBe("가상보호자");
        expect(await val(site.child)).toBe("K1");
        expect(await val(site.phone)).toBe("");
        expect(await val("juminBack")).toBe(""); // 비밀 칸
        expect(await val("_csrf")).toBe("SYNTHETIC-TOKEN"); // 숨김 칸

        // 승인한 칸 값이 바뀌면 무효 → 다시 승인해야 입력
        expect(await host.setFamily({ ...FAMILY, childName: "가상둘째" })).toEqual({ invalidated: true });
        expect(await host.apply(port, id)).toEqual({ invalid: true });
        const id2 = (await host.approve(["childName"]))!;
        await host.apply(port, id2);
        expect(await val(site.child)).toBe("K2");

        // 최종이 아닌 '다음' → 다음 화면에서 다시 주입
        const before = inbox.filter((m) => m.type === "READY").length;
        expect(await host.next(port)).toEqual({ ok: true });
        await page.waitForURL(/fx=form2\.html/);
        await ready().toBeGreaterThan(before);
        const st2 = (await host.status(port)) as PageStatus;
        expect(st2).toMatchObject({ files: 2, attached: 0, hasNext: false, hasSubmit: true });
        expect(await host.next(port)).toEqual({ ok: false, reason: "no-next" }); // 최종 신청 화면: 누를 '다음' 없음

        // 서류는 부모가 고른다 (앱은 개수만)
        await page.setInputFiles("[name=doc1]", { name: "가상증명서.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
        await expect.poll(() => inbox.filter((m) => m.type === "FILES").at(-1)?.attached).toBe(1);
        await page.waitForTimeout(300);
        expect(page.url()).toContain("fx=form2.html"); // 최종 버튼은 누르지 않았다

        // 오류 화면 → 오류 문구
        await page.goto(url("form1-error.html"));
        await ready().toBeGreaterThan(before + 1);
        expect(((await host.status(port)) as PageStatus).errors.join(" ")).toMatch(/올바르지 않습니다/);

        // 앱이 WebView 를 다시 띄운 경우(백그라운드에서 해제 등): 다시 주입해도 한 번만 동작하고, 앱 쪽 가족 정보·이동 횟수로 이어 간다
        await page.goto(url("form1.html"));
        await ready().toBeGreaterThan(before + 2);
        await page.evaluate(bundle(site.adapter, site.site)); // 중복 주입
        const again = await host.preview(port);
        expect(again.find((i) => i.key === "childName")?.value).toBe("가상둘째");

        // 페이지 쪽으로 나간 메시지에 비밀값 없음, 외부 요청 없음
        expect(JSON.stringify(inbox)).not.toMatch(/SYNTHETIC-TOKEN|juminBack|certPassword/);
        expect(external).toEqual([]);
        await ctx.close();
      });
    }

    test("이동 한도·작업 종료 시 가족 정보 삭제·30분 보관", async () => {
      let t = 0;
      const host = new AgentBrowserHost({ subtle: webcrypto.subtle as unknown as SubtleCrypto, random: (k) => webcrypto.getRandomValues(new Uint8Array(k)), now: () => t });
      const fake: PagePort = { send: async (cmd) => (cmd === "NEXT" ? { clicked: true } : cmd === "PREVIEW" ? { items: [{ key: "x" }] } : {}) as never };
      for (let i = 0; i < MAX_NAV; i++) expect(await host.next(fake)).toEqual({ ok: true });
      expect(await host.next(fake)).toEqual({ ok: false, reason: "cap" });
      await host.setFamily(FAMILY);
      expect(await host.preview(fake)).toHaveLength(1);
      t += 31 * 60_000;
      expect(await host.preview(fake)).toHaveLength(0); // 30분 지나면 쓰지 않는다
      await host.setFamily(FAMILY);
      host.end();
      expect(await host.approve(["applicantName"])).toBeNull();
    });
  });
}
