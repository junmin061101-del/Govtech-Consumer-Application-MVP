// @vitest-environment happy-dom
// 확장 프로그램 0.3 × 복지로·정부24 '합성' 화면 (tests/fixtures/{bokjiro,gov24} — 실제 사이트 화면 아님).
// 관찰(observe.js) → 사건 결정(flow.js) → 서버 상태 머신(lib/server/tasks.ts) 을 실제 코드로 잇는다.
// 통과해도 '합성 기준 동작'일 뿐 실제 연동 완료가 아니다 (운영 ADAPTER_READY 는 꺼져 있다).
import fs from "node:fs";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { extSupportsSite } from "@/lib/extBridge";
import { parseSiteLevels, setAdapterReadyForTests } from "@/lib/server/sites";
import { applyClientEvent, createTask, runCheck, type AgentTask } from "@/lib/server/tasks";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { fresh } from "../helpers";

type Loc = { href: string; pathname: string };
type Adapter = { site: string; hosts: string[]; verified: boolean; statusUrl: string };
type Obs = {
  classify(d: Document, l: Loc, a: Adapter): string;
  loggedIn(d: Document, a: Adapter): boolean;
  sessionExpired(d: Document, a: Adapter): boolean;
  findSubmit(d: Document, a: Adapter): HTMLElement | null;
  fieldSummary(d: Document): { label: string; filled: boolean }[];
  digestInput(d: Document): string;
  hmac(salt: string, text: string, subtle?: SubtleCrypto): Promise<string>;
  readReceipt(d: Document, a: Adapter): string | null;
  findStatusRow(d: Document, name: string, a: Adapter): { status: string } | null;
  collectStructure(d: Document, l: Loc, a: Adapter): Record<string, unknown>;
};
type Flow = { decide(o: Record<string, unknown>): Record<string, unknown>[] };

const EXT = path.join(__dirname, "../../extension");
const subtle = webcrypto.subtle as unknown as SubtleCrypto;
/** 브라우저가 만드는 무작위 승인 번호 (화면 값과 무관) */
const rid = () => [...webcrypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const SALT = "cd".repeat(32);
let O: Obs;
let F: Flow;
let AD: Record<string, Adapter>;

beforeAll(() => {
  for (const f of ["adapters/isarang.js", "adapters/bokjiro.js", "adapters/gov24.js", "observe.js", "flow.js"]) new Function(fs.readFileSync(path.join(EXT, f), "utf8"))();
  const w = globalThis as unknown as { CareOSObserve: Obs; CareOSFlow: Flow; CareOSAdapters: Record<string, Adapter> };
  O = w.CareOSObserve;
  F = w.CareOSFlow;
  AD = w.CareOSAdapters;
});

const SITES = [
  { site: "bokjiro", source: "BOKJIRO_CENTRAL", url: "https://www.bokjiro.go.kr/ssis-tbu/apply", name: "가상 양육 지원", submit: "신청서 제출", receiptMasked: "B20********077", statusWord: "처리중" },
  { site: "gov24", source: "GOV24", url: "https://www.gov.kr/mw/apply", name: "가상 아동 지원", submit: "민원신청하기", receiptMasked: "G20*********042", statusWord: "접수" },
] as const;

const DONG = "1159051000";

describe.each(SITES)("$site 합성 화면", (S) => {
  const A = () => AD[S.site];
  const loc = (p = "/apply"): Loc => ({ href: `${S.url.replace(/\/[^/]*\/[^/]*$/, "")}${p}?token=SECRET`, pathname: p });
  const show = (f: string) => (document.body.innerHTML = fs.readFileSync(path.join(__dirname, "../fixtures", S.site, f), "utf8"));
  const fill = () => {
    (document.querySelector("[name=childSeq]") as HTMLSelectElement).value = "K1";
    (document.querySelector("[name=payWay][value=bank]") as HTMLInputElement).checked = true;
    (document.querySelector("[name=bankCd]") as HTMLSelectElement).value = "088";
    (document.querySelector("[name=acctNo]") as HTMLInputElement).value = "111-222-333333";
    (document.querySelector("[name=telNo]") as HTMLInputElement).value = "010-0000-0000";
    (document.querySelector("[name=agree]") as HTMLInputElement).checked = true;
  };

  beforeEach(async () => {
    fresh();
    process.env.SITE_LEVELS = JSON.stringify({ [S.site]: "L4" });
    setAdapterReadyForTests(S.site, true); // 테스트에서만
    await store().set("services", `${S.site}_V1`, { name: S.name, source: S.source, citation: { sourceUrl: S.url }, onlineUrl: S.url, regionCodes: [] });
    await signup("parent-a", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: [DONG] });
  });
  afterEach(() => {
    delete process.env.SITE_LEVELS;
    setAdapterReadyForTests(S.site, false);
  });

  it("어댑터: 사이트·주소·검증 전 표시, 운영 기본값은 L2", () => {
    expect(A().verified).toBe(false);
    expect(A().hosts.some((h) => S.url.includes(h))).toBe(true);
    setAdapterReadyForTests(S.site, false);
    expect(parseSiteLevels(JSON.stringify({ [S.site]: "L4" }))[S.site as "bokjiro"]).toBe("L2");
    expect(extSupportsSite("0.2.0", S.site)).toBe(false);
    expect(extSupportsSite("0.3.0", S.site)).toBe(true);
  });

  it("화면 판별·제출 버튼(임시저장·이전 아님)", () => {
    show("login.html");
    expect(O.classify(document, loc(), A())).toBe("login");
    show("auth.html");
    expect(O.classify(document, loc(), A())).toBe("auth");
    show("apply.html");
    expect(O.classify(document, loc(), A())).toBe("form");
    expect(O.findSubmit(document, A())?.textContent).toBe(S.submit);
    show("result.html");
    expect(O.classify(document, loc(), A())).toBe("result");
    show("status.html");
    expect(O.classify(document, loc(), A())).toBe("status");
    show("session-expired.html");
    expect(O.sessionExpired(document, A())).toBe(true);
  });

  it("민감 칸(계좌·연락처)은 요약·구조 수집에 값 없음, 비밀·숨김 칸은 digest 에도 없음", async () => {
    show("apply.html");
    fill();
    const summary = O.fieldSummary(document);
    expect(JSON.stringify(summary)).not.toMatch(/111-222|010-0000|K1|SYNTHETIC/);
    expect(summary.find((f) => f.label.includes("계좌"))).toMatchObject({ filled: true, private: true });
    // 비밀·숨김 칸은 digest 입력(브라우저 안)에도 없다. 민감 칸 값은 브라우저 안 HMAC 입력에만 들어간다
    expect(O.digestInput(document)).not.toMatch(/SYNTHETIC|certPassword/);
    const st = JSON.stringify(O.collectStructure(document, loc(), A()));
    expect(st).not.toMatch(/SECRET|SYNTHETIC|111-222|010-0000/);
    show("status.html");
    expect(O.findStatusRow(document, S.name, A())).toEqual({ status: S.statusWord });
  });

  const press = (t: AgentTask, e: Record<string, unknown>) => applyClientEvent("parent-a", t.id, e, t.stateVersion, new Date(), "extension");
  async function observe(t: AgentTask, approved: string | null, p = "/apply"): Promise<AgentTask> {
    const screen = O.classify(document, loc(p), A());
    // background 처럼 브라우저 안에서만 비교하고 바뀌었는지(예/아니오)만 넘긴다
    const changed = t.machine.state === "SUBMIT" && screen === "form" && approved ? (await O.hmac(SALT, O.digestInput(document), subtle)) !== approved : false;
    const evs = F.decide({
      state: t.machine.state,
      screen,
      loggedIn: O.loggedIn(document, A()),
      sessionExpired: O.sessionExpired(document, A()),
      receipt: screen === "result" ? O.readReceipt(document, A()) : null,
      statusRow: screen === "status" ? O.findStatusRow(document, t.target.name, A()) : null,
      changed,
      changeSent: false,
    });
    for (const e of evs) t = await press(t, e);
    return t;
  }

  it("승인 뒤 계좌번호만 바꿔도 재검토(승인 무효). 서버로 가는 것은 64자리 확인값뿐", async () => {
    let t = await runCheck("parent-a", (await createTask("parent-a", "benefit", `${S.site}_V1`)).id);
    show("apply.html");
    fill();
    t = await press(t, { type: "PREFILL_DONE" });
    const d = await O.hmac(SALT, O.digestInput(document), subtle);
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    expect(t.machine.state).toBe("SUBMIT");
    (document.querySelector("[name=acctNo]") as HTMLInputElement).value = "999-888-777777";
    t = await observe(t, d);
    expect(t.machine.state).toBe("REVIEW");
    expect(t.machine.review?.invalidated).toBe(true);
    // 저장된 작업 어디에도 계좌번호·연락처 원문이 없다
    expect(JSON.stringify(t)).not.toMatch(/111-222|999-888|010-0000/);
  });

  it("E2E: 인증 → 작성 → 검토 → 부모 제출 → 접수번호로 완료 (가린 번호만 저장)", async () => {
    let t = await createTask("parent-a", "benefit", `${S.site}_V1`);
    expect(t.target).toMatchObject({ site: S.site, officialUrl: S.url });
    t = await runCheck("parent-a", t.id);
    expect(t.machine.state).toBe("EXECUTE");
    show("auth.html");
    t = await observe(t, null);
    expect(t.machine.state).toBe("WAIT_USER");
    show("apply.html");
    t = await observe(t, null);
    expect(t.machine.state).toBe("EXECUTE");
    fill();
    t = await press(t, { type: "PREFILL_DONE" });
    const d = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    expect(t.machine.state).toBe("SUBMIT");
    (document.querySelector("[name=payWay][value=card]") as HTMLInputElement).checked = true;
    t = await observe(t, d);
    expect(t.machine.state).toBe("REVIEW"); // 승인 뒤 변경 → 재검토
    const d2 = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    t = await press(t, { type: "SUBMIT_CLICK_SEEN" });
    show("result.html");
    t = await observe(t, d2, "/result");
    t = await observe(t, d2, "/result");
    expect(t.machine.state).toBe("COMPLETED");
    expect(t.machine.evidence).toMatchObject({ source: "result_page", receiptNo: S.receiptMasked });
    expect(JSON.stringify(t)).not.toMatch(/가상보호자|010-0000|000-0000-0000/);
  });

  it("접수번호 없으면 신청내역의 상태 글자로 완료, 세션 만료는 UNKNOWN", async () => {
    let t = await runCheck("parent-a", (await createTask("parent-a", "benefit", `${S.site}_V1`)).id);
    show("apply.html");
    fill();
    t = await press(t, { type: "PREFILL_DONE" });
    const d = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    show("result-no-receipt.html");
    t = await observe(t, d, "/result");
    t = await observe(t, d, "/result");
    expect(t.machine.state).toBe("VERIFY");
    show("status.html");
    t = await observe(t, d, "/mypage");
    expect(t.machine.state).toBe("COMPLETED");
    expect(t.machine.evidence).toMatchObject({ source: "status_page", note: `신청현황에 '${S.statusWord}' 표시` });

    let u = await runCheck("parent-a", (await createTask("parent-a", "benefit", `${S.site}_V1`)).id);
    show("apply.html");
    fill();
    u = await press(u, { type: "PREFILL_DONE" });
    u = await press(u, { type: "REVIEW_APPROVED", reviewId: rid() });
    show("session-expired.html");
    u = await observe(u, "x");
    expect(u.machine.state).toBe("UNKNOWN");
  });
});
