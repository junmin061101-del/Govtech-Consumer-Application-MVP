// @vitest-environment happy-dom
// 확장 프로그램 0.2 × 아이사랑 '합성' 화면 E2E (tests/fixtures/isarang — 실제 아이사랑 화면 아님).
// 관찰(extension/observe.js) → 사건 결정(extension/flow.js) → 서버 상태 머신(lib/server/tasks.ts) 까지 실제 코드로 잇는다.
// 통과해도 '합성 기준 동작'일 뿐, 실제 사이트 연동 완료가 아니다 (ADAPTER_READY 는 운영에서 꺼져 있다).
import fs from "node:fs";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXT_EVENTS, parseExtMessage, extSupportsTasks } from "@/lib/extBridge";
import { parseSiteLevels, setAdapterReadyForTests } from "@/lib/server/sites";
import { applyClientEvent, createTask, EXTENSION_EVENTS, getTask, runCheck, type AgentTask } from "@/lib/server/tasks";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { fresh } from "../helpers";

type Obs = {
  classify(d: Document, l: Loc, a: unknown): string;
  loggedIn(d: Document, a: unknown): boolean;
  sessionExpired(d: Document, a: unknown): boolean;
  findSubmit(d: Document, a: unknown): HTMLElement | null;
  fieldSummary(d: Document): { label: string; filled: boolean; required: boolean }[];
  digestInput(d: Document): string;
  hmac(salt: string, text: string, subtle?: SubtleCrypto): Promise<string>;
  readReceipt(d: Document, a: unknown): string | null;
  findStatusRow(d: Document, name: string, a: unknown): { status: string } | null;
  collectStructure(d: Document, l: Loc, a: unknown): Record<string, unknown>;
};
type Loc = { href: string; pathname: string };
type Flow = { decide(o: Record<string, unknown>): Record<string, unknown>[] };

let O: Obs;
let F: Flow;
let A: { submitLabels: string[]; verified: boolean };
const subtle = webcrypto.subtle as unknown as SubtleCrypto;
/** 브라우저가 만드는 무작위 승인 번호 (화면 값과 무관) */
const rid = () => [...webcrypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const SALT = "ab".repeat(32);
const FIX = path.join(__dirname, "../fixtures/isarang");
const loc = (menu = "175"): Loc => ({ href: `https://www.childcare.go.kr/?menuno=${menu}&sessionKey=SECRET`, pathname: "/" });

function show(file: string) {
  document.body.innerHTML = fs.readFileSync(path.join(FIX, file), "utf8");
}

beforeAll(() => {
  // 브라우저 content script 처럼 전역에 붙이는 스크립트라 import 대신 그대로 실행한다
  for (const f of ["adapters/isarang.js", "observe.js", "flow.js"]) new Function(fs.readFileSync(path.join(__dirname, "../../extension", f), "utf8"))();
  const w = globalThis as unknown as { CareOSObserve: Obs; CareOSFlow: Flow; CareOSAdapters: { isarang: typeof A } };
  O = w.CareOSObserve;
  F = w.CareOSFlow;
  A = w.CareOSAdapters.isarang;
});

const DONG = "1159051000";
const DAYCARE = { id: "11590000001", kind: "daycare", name: "가상 해님 어린이집", type: "국공립", address: "서울특별시 동작구 가상로 1", phone: "", homepage: "", lat: 37.51, lng: 126.94, capacity: 20, enrolled: 18, vacancy: 2, ageOpen: [true, true, true, true, true, true, false, false, false], extended: {}, asOf: "2026-12-08", sigunguCode: "11590", source: "seoul-childcare" };

beforeEach(async () => {
  fresh();
  process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
  setAdapterReadyForTests("isarang", true); // 테스트에서만. 운영은 실제 화면 검증 전까지 false
  await store().set("facilities", DAYCARE.id, DAYCARE);
  await signup("parent-a", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: [DONG] });
});
afterEach(() => {
  delete process.env.SITE_LEVELS;
  setAdapterReadyForTests("isarang", false);
});

/** 확장 프로그램 한 번의 관찰 → 서버 반영 (task.js 의 tick 과 같은 순서) */
async function observe(t: AgentTask, approvedDigest: string | null, changeSent = false, menu = "175"): Promise<AgentTask> {
  const screen = O.classify(document, loc(menu), A);
  // background 처럼 브라우저 안에서만 비교하고 바뀌었는지(예/아니오)만 넘긴다
    const changed = t.machine.state === "SUBMIT" && screen === "form" && approvedDigest ? (await O.hmac(SALT, O.digestInput(document), subtle)) !== approvedDigest : false;
  const events = F.decide({
    state: t.machine.state,
    screen,
    loggedIn: O.loggedIn(document, A),
    sessionExpired: O.sessionExpired(document, A),
    receipt: screen === "result" ? O.readReceipt(document, A) : null,
    statusRow: screen === "status" ? O.findStatusRow(document, t.target.name, A) : null,
    changed,
    changeSent,
  });
  for (const e of events) t = await applyClientEvent("parent-a", t.id, e, t.stateVersion, new Date(), "extension");
  return t;
}
const press = (t: AgentTask, event: Record<string, unknown>) => applyClientEvent("parent-a", t.id, event, t.stateVersion, new Date(), "extension");

async function startTask(): Promise<AgentTask> {
  const t = await createTask("parent-a", "facility", DAYCARE.id);
  return runCheck("parent-a", t.id);
}

function fill() {
  (document.querySelector("[name=childNo]") as HTMLSelectElement).value = "C1";
  (document.querySelector("[name=wishDate]") as HTMLInputElement).value = "2027-03-02";
  (document.querySelector("[name=careType][value=day]") as HTMLInputElement).checked = true;
  (document.querySelector("[name=tel]") as HTMLInputElement).value = "010-0000-0000";
}

describe("화면 판별 (합성 기준)", () => {
  it("로그인·본인인증·신청서·결과·신청현황·세션 만료를 구분한다", () => {
    show("login.html");
    expect(O.classify(document, loc(), A)).toBe("login"); // '아이디 찾기(본인인증)' 링크가 있어도 인증 화면 아님
    show("auth.html");
    expect(O.classify(document, loc(), A)).toBe("auth");
    show("apply.html");
    expect(O.classify(document, loc(), A)).toBe("form");
    expect(O.loggedIn(document, A)).toBe(true);
    show("result.html");
    expect(O.classify(document, loc(), A)).toBe("result");
    show("status.html");
    expect(O.classify(document, loc("178"), A)).toBe("status");
    show("session-expired.html");
    expect(O.classify(document, loc(), A)).toBe("error");
    expect(O.sessionExpired(document, A)).toBe(true);
  });

  it("제출 버튼은 '신청하기'를 찾고 '이전'은 고르지 않는다. 어댑터는 아직 검증 전 표시", () => {
    show("apply.html");
    expect(O.findSubmit(document, A)?.textContent).toBe("신청하기");
    expect(A.verified).toBe(false);
  });
});

describe("값·개인정보를 밖으로 내보내지 않는다", () => {
  it("검토 요약은 칸 이름과 채움 여부만, 숨김·비밀 칸은 빠진다", () => {
    show("apply.html");
    fill();
    const s = O.fieldSummary(document);
    const text = JSON.stringify(s);
    expect(text).not.toMatch(/2027-03-02|010-0000-0000|C1|SYNTHETIC-TOKEN/);
    expect(text).not.toMatch(/csrf|certPw/i);
    expect(s.find((f) => f.label.includes("입소 희망일"))).toMatchObject({ filled: true, required: true });
  });

  it("digest 는 salt 없이 되돌릴 수 없는 64자리 hex, 값이 바뀌면 달라진다", async () => {
    show("apply.html");
    fill();
    const a = await O.hmac(SALT, O.digestInput(document), subtle);
    const b = await O.hmac("cd".repeat(32), O.digestInput(document), subtle);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b); // 작업마다 salt 가 다르면 같은 값도 다른 digest
    (document.querySelector("[name=wishDate]") as HTMLInputElement).value = "2027-04-01";
    expect(await O.hmac(SALT, O.digestInput(document), subtle)).not.toBe(a);
    // 숨김 칸(토큰)은 digest 입력에도 없다
    expect(O.digestInput(document)).not.toContain("SYNTHETIC-TOKEN");
  });

  it("구조 수집: 값·숨김 칸·인증 칸·주소 쿼리 없이 구조만", () => {
    show("apply.html");
    fill();
    const st = O.collectStructure(document, loc(), A);
    const text = JSON.stringify(st);
    expect(st.path).toBe("/?menuno=175"); // sessionKey 등 나머지 쿼리는 버린다
    expect(text).not.toMatch(/SECRET|SYNTHETIC-TOKEN|2027-03-02|010-0000-0000/);
    expect(st.hiddenFieldCount).toBe(1);
    show("result.html");
    expect(JSON.stringify(O.collectStructure(document, loc(), A))).not.toMatch(/010-0000-0000/);
  });

  it("신청현황에서 대상 시설 줄의 상태 글자만 읽는다 (다른 시설·아이 이름 없음)", () => {
    show("status.html");
    expect(O.findStatusRow(document, "가상 해님 어린이집", A)).toEqual({ status: "대기" });
    expect(O.findStatusRow(document, "가상 별님 어린이집", A)).toBeNull();
  });
});

describe("E2E: 로그인 → 부모 본인인증 → 작성 → 검토 → 부모 직접 제출 → 접수 확인", () => {
  it("결과 화면 접수번호로 완료, 접수번호는 가려서 저장, 시스템은 제출을 누르지 않는다", async () => {
    let t = await startTask();
    expect(t.machine.state).toBe("EXECUTE");

    show("login.html");
    t = await observe(t, null);
    expect(t.machine.state).toBe("EXECUTE"); // 로그인 화면만으로는 아무 사건 없음

    show("auth.html");
    t = await observe(t, null);
    expect(t.machine.state).toBe("WAIT_USER");

    show("apply.html");
    t = await observe(t, null);
    expect(t.machine.state).toBe("EXECUTE"); // 인증 끝(로그아웃 링크 보임)

    fill(); // 부모가 직접 채움
    t = await press(t, { type: "PREFILL_DONE" });
    expect(t.machine.state).toBe("REVIEW");

    const approved = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    expect(t.machine.state).toBe("SUBMIT");

    // 승인 뒤 부모가 값을 바꾸면 재검토로 (공식 사이트 제출은 막지 않는다)
    (document.querySelector("[name=careType][value=half]") as HTMLInputElement).checked = true;
    t = await observe(t, approved);
    expect(t.machine.state).toBe("REVIEW");
    expect(t.machine.review?.invalidated).toBe(true);
    const again = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    t = await observe(t, again);
    expect(t.machine.state).toBe("SUBMIT"); // 같은 내용이면 그대로

    // 부모가 제출 버튼을 누름 → 확장 프로그램은 클릭을 '감지'만
    let seen = false;
    const btn = O.findSubmit(document, A)!;
    btn.addEventListener("click", () => (seen = true), { capture: true });
    btn.dispatchEvent(new Event("click", { bubbles: true }));
    expect(seen).toBe(true);
    t = await press(t, { type: "SUBMIT_CLICK_SEEN" });
    expect(t.machine.submitClickSeen).toBe(true);

    show("result.html");
    t = await observe(t, again);
    expect(t.machine.state).toBe("VERIFY");
    t = await observe(t, again);
    expect(t.machine.state).toBe("COMPLETED");
    expect(t.machine.evidence).toMatchObject({ source: "result_page", receiptNo: "W20********123" });
    expect(JSON.stringify(await getTask("parent-a", t.id))).not.toMatch(/가상아동|010-0000-0000|W2026120900123/);
    expect(t.audit.filter((a) => a.actor === "extension").length).toBeGreaterThan(5);
    expect(t.audit.some((a) => a.event === "SUBMIT")).toBe(false);
  });

  it("접수번호가 안 보이면 신청현황 화면에서 확인해 완료", async () => {
    let t = await startTask();
    show("apply.html");
    fill();
    t = await press(t, { type: "PREFILL_DONE" });
    const d = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    show("result-no-receipt.html");
    t = await observe(t, d);
    t = await observe(t, d);
    expect(t.machine.state).toBe("VERIFY"); // 증거 없이 완료로 보지 않는다
    show("status.html");
    t = await observe(t, d, false, "178");
    expect(t.machine.state).toBe("COMPLETED");
    expect(t.machine.evidence).toMatchObject({ source: "status_page", note: "신청현황에 '대기' 표시" });
  });

  it("제출 단계에서 세션이 끊기면 '미제출'이 아니라 결과 확인 필요(UNKNOWN)", async () => {
    let t = await startTask();
    show("apply.html");
    fill();
    t = await press(t, { type: "PREFILL_DONE" });
    const d = await O.hmac(SALT, O.digestInput(document), subtle);
    t = await press(t, { type: "REVIEW_APPROVED", reviewId: rid() });
    show("session-expired.html");
    t = await observe(t, d);
    expect(t.machine.state).toBe("UNKNOWN");
    expect(t.machine.end).toMatchObject({ category: "RESULT_UNKNOWN", reason: "SESSION_EXPIRED" });
  });
});

describe("연결 규칙", () => {
  it("운영 기본값: 어댑터 검증 전에는 플래그를 L4 로 올려도 L2", () => {
    setAdapterReadyForTests("isarang", false);
    expect(parseSiteLevels(JSON.stringify({ isarang: "L4" })).isarang).toBe("L2");
  });

  it("확장 프로그램 경로로는 취소·재시작 같은 부모 화면 전용 사건을 못 보낸다", async () => {
    const t = await startTask();
    await expect(press(t, { type: "CANCEL" })).rejects.toMatchObject({ status: 400 });
    await expect(press(t, { type: "RESTART" })).rejects.toMatchObject({ status: 400 });
    expect([...EXT_EVENTS].sort()).toEqual([...EXTENSION_EVENTS].sort());
  });

  it("페이지 쪽 메시지 검사: 출처·종류·작업 ID·크기", () => {
    const ok = { source: "careos-ext", type: "task-event", taskId: "t_1", event: { type: "AUTH_DETECTED" } };
    expect(parseExtMessage(ok)).toEqual({ taskId: "t_1", event: { type: "AUTH_DETECTED" } });
    expect(parseExtMessage({ ...ok, source: "evil" })).toBeNull();
    expect(parseExtMessage({ ...ok, event: { type: "CANCEL" } })).toBeNull();
    expect(parseExtMessage({ ...ok, taskId: "../x" })).toBeNull();
    expect(parseExtMessage({ ...ok, event: { type: "RECEIPT_CONFIRMED", evidence: { note: "x".repeat(3000) } } })).toBeNull();
    expect(extSupportsTasks("0.1.0")).toBe(false);
    expect(extSupportsTasks("0.2.0")).toBe(true);
  });
});
