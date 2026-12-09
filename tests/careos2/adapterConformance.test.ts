// @vitest-environment happy-dom
// 어댑터 적합성: extension/adapters/*.js 를 모두 찾아 같은 기준으로 검사한다. 새 정부 사이트는
//   1) adapters/<site>.js  2) manifest 주소·content_scripts  3) tests/fixtures/<site>/ 표준 화면 8종 + meta.json  4) 서버 SITES
// 만 추가하면 이 테스트가 그대로 검사한다 (docs/agent/ADAPTER_GUIDE.md). 합성 화면 기준 — 실제 사이트 검증이 아니다.
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { initialMachine, transition, type TaskEvent, type TaskMachine } from "@/agent/stateMachine";
import { SITES } from "@/lib/server/sites";

const EXT = path.join(__dirname, "../../extension");
const FIX = path.join(__dirname, "../fixtures");
const SCREENS = ["login", "auth", "apply", "result", "result-no-receipt", "status", "session-expired", "error"] as const;
type Adapter = Record<string, unknown> & { site: string; hosts: string[]; verified: boolean; submitLabels: string[]; statusUrl: string; testerWarning?: string; text: Record<string, string[]> };
type Obs = Record<string, (...a: unknown[]) => unknown>;
const adapterFiles = fs.readdirSync(path.join(EXT, "adapters")).filter((f) => f.endsWith(".js"));
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));
let AD: Record<string, Adapter>;
let O: Obs;
let F: { decide(o: Record<string, unknown>): TaskEvent[] };

beforeAll(() => {
  for (const f of [...adapterFiles.map((x) => `adapters/${x}`), "observe.js", "flow.js"]) new Function(fs.readFileSync(path.join(EXT, f), "utf8"))();
  const w = globalThis as unknown as { CareOSAdapters: Record<string, Adapter>; CareOSObserve: Obs; CareOSFlow: typeof F };
  AD = w.CareOSAdapters;
  O = w.CareOSObserve;
  F = w.CareOSFlow;
});

const sites = adapterFiles.map((f) => f.replace(/\.js$/, ""));

describe.each(sites)("어댑터 %s", (site) => {
  const A = () => AD[site];
  const meta = JSON.parse(fs.readFileSync(path.join(FIX, site, "meta.json"), "utf8")) as { target: string; submit: string; statusWord: string; statusMenu?: string; statusPath?: string };
  const show = (s: string) => (document.body.innerHTML = fs.readFileSync(path.join(FIX, site, `${s}.html`), "utf8"));
  const loc = (screen: string) => {
    const p = screen === "status" ? (meta.statusPath ?? "/") : "/apply";
    const q = screen === "status" && meta.statusMenu ? `?menuno=${meta.statusMenu}` : "";
    return { href: `https://${A().hosts[0]}${p}${q}`, pathname: p };
  };

  it("필수 항목·검증 표시·약관 주의", () => {
    const a = A();
    expect(a.site).toBe(site);
    for (const k of ["label", "version", "hosts", "statusUrl", "submitLabels", "receipt", "statusWords", "text"]) expect(a[k], k).toBeTruthy();
    for (const k of ["result", "status", "auth", "loggedIn", "error", "sessionExpired"]) expect(a.text[k]?.length, k).toBeGreaterThan(0);
    expect(typeof a.verified).toBe("boolean");
    if (!a.verified) expect(a.testerWarning, "검증 전 사이트는 약관 주의 문구가 필요").toBeTruthy();
    expect(String(a.statusUrl).startsWith(`https://${a.hosts[0]}/`)).toBe(true);
    expect((SITES as readonly string[]).includes(site), "서버 lib/server/sites.ts SITES 에도 있어야 한다").toBe(true);
  });

  it("manifest: 주소 권한·content_scripts(어댑터·공통 모듈 순서)", () => {
    for (const h of A().hosts) {
      expect(manifest.host_permissions).toContain(`https://${h}/*`);
      const cs = manifest.content_scripts.find((c: { matches: string[] }) => c.matches.includes(`https://${h}/*`));
      expect(cs, h).toBeTruthy();
      expect(cs.js).toContain(`adapters/${site}.js`);
      const order = ["observe.js", "flow.js", "task.js"].map((f) => cs.js.indexOf(f));
      expect(order.every((i: number) => i >= 0) && order[0] < order[1] && order[1] < order[2]).toBe(true);
      expect(cs.js.indexOf(`adapters/${site}.js`)).toBeLessThan(order[0]);
    }
  });

  it("표준 합성 화면 8종 판별", () => {
    const want: Record<string, string> = { login: "login", auth: "auth", apply: "form", result: "result", "result-no-receipt": "result", status: "status", "session-expired": "error", error: "error" };
    for (const s of SCREENS) {
      expect(fs.existsSync(path.join(FIX, site, `${s}.html`)), `${s}.html`).toBe(true);
      show(s);
      expect(O.classify(document, loc(s), A()), s).toBe(want[s]);
    }
    show("session-expired");
    expect(O.sessionExpired(document, A())).toBe(true);
    show("error");
    expect(O.sessionExpired(document, A())).toBe(false);
  });

  it("제출 버튼·접수번호·신청현황 상태", () => {
    show("apply");
    expect((O.findSubmit(document, A()) as HTMLElement).textContent).toBe(meta.submit);
    show("result");
    expect(O.readReceipt(document, A())).toMatch(/^[A-Za-z0-9-]{4,30}$/);
    show("result-no-receipt");
    expect(O.readReceipt(document, A())).toBeNull();
    show("status");
    expect(O.findStatusRow(document, meta.target, A())).toEqual({ status: meta.statusWord });
    expect(O.findStatusRow(document, "없는 대상", A())).toBeNull();
  });

  // 순수 상태 머신으로 전체 흐름 (서버 저장 없이)
  const run = (m: TaskMachine, evs: TaskEvent[]) => evs.reduce((x, e) => transition(x, e.type === "REVIEW_APPROVED" ? { ...e, ttlMs: 300_000 } : e, new Date()), m);
  const step = (m: TaskMachine, screen: string, extra: Record<string, unknown> = {}) => {
    show(screen);
    const cls = O.classify(document, loc(screen), A()) as string;
    return run(m, F.decide({ state: m.state, screen: cls, loggedIn: O.loggedIn(document, A()), sessionExpired: O.sessionExpired(document, A()), receipt: cls === "result" ? O.readReceipt(document, A()) : null, statusRow: cls === "status" ? O.findStatusRow(document, meta.target, A()) : null, digest: null, approvedDigest: null, changeSent: false, ...extra }));
  };
  const toSubmit = () => {
    let m = run(initialMachine(), [{ type: "PLAN_READY" }, { type: "CHECK_DONE", level: "L4", eligibility: "ELIGIBLE" }]);
    m = step(m, "auth");
    expect(m.state).toBe("WAIT_USER");
    m = step(m, "apply");
    expect(m.state).toBe("EXECUTE");
    return run(m, [{ type: "PREFILL_DONE" }, { type: "REVIEW_APPROVED", digest: "a".repeat(64), ttlMs: 0 }]);
  };

  it("흐름: 인증 → 작성 → 검토 → 제출 → 결과 접수번호 → 완료", () => {
    let m = toSubmit();
    m = step(m, "result");
    m = step(m, "result");
    expect(m.state).toBe("COMPLETED");
    expect(m.evidence?.source).toBe("result_page");
  });

  it("흐름: 오류 화면 → 결과 확인 필요(UNKNOWN) → 신청현황 확인 → 완료 (미제출 단정 없음)", () => {
    let m = step(toSubmit(), "error");
    expect(m.state).toBe("UNKNOWN");
    expect(m.end).toMatchObject({ category: "RESULT_UNKNOWN", reason: "SITE_ERROR" });
    m = run(m, [{ type: "START_RECOVERY" }]);
    m = step(m, "status");
    expect(m.state).toBe("COMPLETED");
    expect(m.evidence?.source).toBe("status_page");
  });

  it("흐름: 세션 만료 → UNKNOWN → 복구에서 미제출 확인 → REVIEW_EXPIRED (재시작 가능)", () => {
    let m = step(toSubmit(), "session-expired");
    expect(m.state).toBe("UNKNOWN");
    m = run(m, [{ type: "START_RECOVERY" }, { type: "NOT_SUBMITTED_CONFIRMED", source: "status_page" }]);
    expect(m.state).toBe("REVIEW_EXPIRED");
    expect(run(m, [{ type: "RESTART" }]).state).toBe("PLAN");
  });

  it("흐름: 결과에 접수번호 없음 → VERIFY 유지(증거 없이 완료 안 함) → 신청현황으로 완료", () => {
    let m = step(toSubmit(), "result-no-receipt");
    m = step(m, "result-no-receipt");
    expect(m.state).toBe("VERIFY");
    m = step(m, "status");
    expect(m.state).toBe("COMPLETED");
  });
});

it("모든 어댑터 사이트가 서버 SITES 에 있고, 서버 SITES 의 사이트(other 제외)는 어댑터가 있다", () => {
  expect([...sites].sort()).toEqual([...SITES].sort());
});
