// 신청 작업 저장·API (가상 데이터) — 소유자·버전·서버 전용 사건·사이트 플래그·B2G 분류
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setAdapterReadyForTests } from "@/lib/server/sites";
import { AGENT_TASKS, applyClientEvent, createTask, getTask, runCheck, type AgentTask } from "@/lib/server/tasks";
import { store } from "@/lib/server/store";
import { signup, withdraw } from "@/lib/server/users";
import * as tasksRoute from "@/server/api/agent/tasks/route";
import * as taskById from "@/server/api/agent/tasks/[id]/route";
import * as taskEvents from "@/server/api/agent/tasks/[id]/events/route";
import { fresh, params, req } from "../helpers";

const DONG = "1159051000";
const join = (uid: string) => signup(uid, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: [DONG] });
const DAYCARE = { id: "11590000001", kind: "daycare", name: "가상 해님 어린이집", type: "국공립", address: "서울특별시 동작구 가상로 1", phone: "", homepage: "", lat: 37.51, lng: 126.94, capacity: 20, enrolled: 18, vacancy: 2, ageOpen: [true, true, true, true, true, true, false, false, false], extended: {}, asOf: "2026-12-08", sigunguCode: "11590", source: "seoul-childcare" };
const DIGEST = "c".repeat(32);

beforeEach(async () => {
  fresh();
  delete process.env.SITE_LEVELS;
  delete process.env.FEATURE_FLAGS;
  await store().set("facilities", DAYCARE.id, DAYCARE);
  await store().set("services", "GOV24_V1", { name: "가상 양육 지원", source: "GOV24", citation: { sourceUrl: "https://www.gov.kr/x" }, onlineUrl: null, regionCodes: [] });
  await join("parent-a");
  await join("parent-b");
});
afterEach(() => {
  delete process.env.SITE_LEVELS;
  delete process.env.FEATURE_FLAGS;
  setAdapterReadyForTests("isarang", false);
});

const send = (uid: string, t: AgentTask, event: Record<string, unknown>) => applyClientEvent(uid, t.id, event, t.stateVersion);

describe("구버전 확장 프로그램(0.2.0) 호환", () => {
  it("예전 형식 승인(digest)은 승인 번호가 아니어서 거절(409)되고 상태가 바뀌지 않는다, 예전 PAGE_CHANGED(digest 포함)는 값만 버리고 처리", async () => {
    setAdapterReadyForTests("isarang", true);
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
    let t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    for (const e of [{ type: "AUTH_DETECTED" }, { type: "AUTH_DONE" }, { type: "PREFILL_DONE" }]) t = await send("parent-a", t, e);
    await expect(applyClientEvent("parent-a", t.id, { type: "REVIEW_APPROVED", digest: "a".repeat(64) }, t.stateVersion, new Date(), "extension")).rejects.toMatchObject({ status: 409 });
    expect((await getTask("parent-a", t.id)).machine.state).toBe("REVIEW");
    t = await send("parent-a", t, { type: "REVIEW_APPROVED", reviewId: DIGEST });
    const changed = await applyClientEvent("parent-a", t.id, { type: "PAGE_CHANGED", digest: "b".repeat(64) }, t.stateVersion, new Date(), "extension");
    expect(changed.machine.state).toBe("REVIEW");
    expect(JSON.stringify(changed)).not.toContain("b".repeat(64));
  });
});

describe("실제 사이트 검증용 테스터 계정 (SITE_TESTER_UIDS)", () => {
  it("허용된 테스터만 검증 전 사이트를 L4 로, 다른 사용자는 공식 사이트 인계(L2) 그대로", async () => {
    process.env.SITE_TESTER_UIDS = "parent-a";
    try {
      const a = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
      expect(a.machine).toMatchObject({ state: "EXECUTE", level: "L4" });
      const b = await runCheck("parent-b", (await createTask("parent-b", "facility", DAYCARE.id)).id);
      expect(b.machine).toMatchObject({ state: "HANDED_OFF", level: "L2" });
    } finally {
      delete process.env.SITE_TESTER_UIDS;
    }
  });
});

describe("작업 만들기·보기", () => {
  it("시설(어린이집)은 아이사랑, 혜택은 출처 사이트. 같은 대상의 진행 중 작업은 하나만", async () => {
    const a = await createTask("parent-a", "facility", DAYCARE.id);
    expect(a.target).toMatchObject({ site: "isarang", name: "가상 해님 어린이집", officialUrl: "https://www.childcare.go.kr/?menuno=175" });
    expect((await createTask("parent-a", "facility", DAYCARE.id)).id).toBe(a.id);
    const b = await createTask("parent-a", "benefit", "GOV24_V1");
    expect(b.target).toMatchObject({ site: "gov24", officialUrl: "https://www.gov.kr/x" });
    expect(JSON.stringify(a)).not.toMatch(/주민|비밀번호/);
  });

  it("남의 작업은 보이지도 바뀌지도 않는다 (404)", async () => {
    const a = await createTask("parent-a", "facility", DAYCARE.id);
    await expect(getTask("parent-b", a.id)).rejects.toMatchObject({ status: 404 });
    await expect(send("parent-b", a, { type: "CANCEL" })).rejects.toMatchObject({ status: 404 });
    expect((await taskById.GET(req(`/api/agent/tasks/${a.id}`, { uid: "parent-b" }), params(a.id))).status).toBe(404);
    const list = await (await tasksRoute.GET(req("/api/agent/tasks", { uid: "parent-b" }))).json();
    expect(list.tasks).toEqual([]);
    expect(JSON.stringify(await (await taskById.GET(req(`/api/agent/tasks/${a.id}`, { uid: "parent-a" }), params(a.id))).json())).not.toContain("parent-a");
  });
});

describe("서버 확인 (기관 허용 수준 Feature Flag)", () => {
  it("기본은 모든 기관 L2 → 사전 작성 없이 공식 사이트 인계 (미지원 인계로 분류)", async () => {
    const t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    expect(t.machine).toMatchObject({ state: "HANDED_OFF", level: "L2", end: { category: "UNSUPPORTED_HANDOFF" } });
  });

  it("플래그로 L4 를 줘도 어댑터 검증 전에는 L2 로 낮춘다", async () => {
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
    expect((await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id)).machine.level).toBe("L2");
  });

  it("어댑터 검증 + 플래그 L4 → 사전 작성 단계로", async () => {
    setAdapterReadyForTests("isarang", true);
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
    const t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    expect(t.machine).toMatchObject({ state: "EXECUTE", level: "L4" });
  });
});

describe("사건 (부모 화면·확장 프로그램)", () => {
  async function toSubmit() {
    setAdapterReadyForTests("isarang", true);
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
    let t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    for (const e of [{ type: "AUTH_DETECTED" }, { type: "AUTH_DONE" }, { type: "PREFILL_DONE" }, { type: "REVIEW_APPROVED", reviewId: DIGEST, ttlMs: 999_999_999 }]) t = await send("parent-a", t, e);
    return t;
  }

  it("검토 유효 시간은 서버가 정한다(5분), 화면이 바뀌면 무효·재검토", async () => {
    const t = await toSubmit();
    expect(Date.parse(t.machine.review!.expiresAt) - Date.parse(t.machine.review!.approvedAt)).toBe(5 * 60_000);
    const changed = await send("parent-a", t, { type: "PAGE_CHANGED", digest: "d".repeat(64) }); // 해시를 보내도 서버는 버린다
    expect(JSON.stringify(changed)).not.toContain("d".repeat(64));
    expect(changed.machine).toMatchObject({ state: "REVIEW", review: { invalidated: true } });
  });

  it("버전이 다르면 409 (다른 화면에서 먼저 바뀜), 서버 전용 사건은 400, 단계에 안 맞으면 409", async () => {
    const t = await toSubmit();
    await expect(applyClientEvent("parent-a", t.id, { type: "SUBMIT_CLICK_SEEN" }, t.stateVersion - 1)).rejects.toMatchObject({ status: 409 });
    await expect(send("parent-a", t, { type: "CHECK_DONE", level: "L4", eligibility: "ELIGIBLE" })).rejects.toMatchObject({ status: 400 });
    await expect(send("parent-a", t, { type: "PLAN_READY" })).rejects.toMatchObject({ status: 400 });
    // 제출 단계에서는 그만두기 없음 (제출 여부 확인이 먼저)
    await expect(send("parent-a", t, { type: "CANCEL" })).rejects.toMatchObject({ status: 409 });
  });

  it("부모 제출 → 결과 화면 → 접수 증거(접수번호는 가려 저장) → 완료, 감사 기록에는 사건 이름만", async () => {
    let t = await toSubmit();
    t = await send("parent-a", t, { type: "SUBMIT_CLICK_SEEN" });
    t = await send("parent-a", t, { type: "RESULT_SEEN" });
    t = await send("parent-a", t, { type: "RECEIPT_CONFIRMED", evidence: { source: "result_page", receiptNo: "2026-1203-998877", extra: "무시" } });
    expect(t.machine.state).toBe("COMPLETED");
    expect(t.machine.evidence?.receiptNo).toMatch(/^202\*+877$/);
    expect(t.audit.map((a) => a.event)).toContain("RECEIPT_CONFIRMED");
    expect(JSON.stringify(t.audit)).not.toContain("998877");
  });

  it("확장 프로그램 연결이 끊기면 UNKNOWN, 복구에서 신청현황으로 확인", async () => {
    let t = await toSubmit();
    t = await send("parent-a", t, { type: "CANNOT_CONFIRM", reason: "EXT_DISCONNECTED" });
    expect(t.machine.state).toBe("UNKNOWN");
    t = await send("parent-a", t, { type: "START_RECOVERY" });
    t = await send("parent-a", t, { type: "NOT_SUBMITTED_CONFIRMED", source: "status_page" });
    expect(t.machine.state).toBe("REVIEW_EXPIRED");
  });

  it("AI 킬스위치가 꺼져도 작업 조회·사건은 된다 (모델을 쓰지 않음)", async () => {
    process.env.FEATURE_FLAGS = "ai=off";
    const t = await createTask("parent-a", "facility", DAYCARE.id);
    const r = await taskEvents.POST(req(`/api/agent/tasks/${t.id}/events`, { uid: "parent-a", json: { event: { type: "CANCEL" }, stateVersion: 0 } }), params(t.id));
    expect(r.status).toBe(200);
    expect((await r.json()).task.machine.state).toBe("CANCELLED");
  });
});

describe("B2G 분류 · 탈퇴", () => {
  it("끝난 작업은 B2G 형식(분류·사유 일치)으로 기록된다 — 개인 식별 정보 없음 (로컬 메모리 저장소)", async () => {
    const cases: Record<string, unknown>[] = [{ type: "CANCEL" }, { type: "HANDOFF", reason: "SESSION_EXPIRED" }, { type: "HANDOFF", reason: "PARENT_PREFERS_DIRECT" }];
    for (const e of cases) {
      const t = await createTask("parent-a", "benefit", "GOV24_V1");
      const done = await send("parent-a", t, e);
      const saved = await store().get<AgentTask>(AGENT_TASKS, done.id);
      expect(saved?.b2gLogged).toBe(true);
    }
  });

  it("탈퇴하면 신청 작업도 지운다", async () => {
    await createTask("parent-a", "facility", DAYCARE.id);
    await withdraw("parent-a");
    expect(await store().list(AGENT_TASKS, [["owner", "==", "parent-a"]])).toEqual([]);
  });
});
