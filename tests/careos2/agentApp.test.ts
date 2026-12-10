// 앱 내장 Agent Browser ↔ 서버: via:"app" 사건 (확장 프로그램과 같은 허용 목록), serverSync 가 실제 라우트로 상태를 맞춘다
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as eventsRoute from "@/server/api/agent/tasks/[id]/events/route";
import { serverSync } from "@/agent/browserHost/sync";
import { setAdapterReadyForTests } from "@/lib/server/sites";
import { createTask, getTask, runCheck } from "@/lib/server/tasks";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { fresh, req } from "../helpers";

const DAYCARE = { id: "11590000001", kind: "daycare", name: "가상 해님 어린이집", type: "국공립", address: "서울특별시 동작구 가상로 1", phone: "", homepage: "", lat: 37.51, lng: 126.94, capacity: 20, enrolled: 18, vacancy: 2, ageOpen: [true, true, true, true, true, true, false, false, false], extended: {}, asOf: "2026-12-08", sigunguCode: "11590", source: "seoul-childcare", geohash: "wydm9" };

/** serverSync 의 fetch 를 실제 라우트 처리기로 (네트워크 없음) */
const routeFetch = (uid: string) =>
  (async (url: string, init: RequestInit) => {
    const id = decodeURIComponent(String(url).split("/api/agent/tasks/")[1].split("/")[0]);
    return eventsRoute.POST(req(`/api/agent/tasks/${id}/events`, { uid, json: JSON.parse(String(init.body)) }), { params: Promise.resolve({ id }) });
  }) as unknown as typeof fetch;

describe("via: app", () => {
  beforeEach(async () => {
    fresh();
    await store().set("facilities", DAYCARE.id, DAYCARE);
    await signup("parent-a", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: ["1159051000"] });
    setAdapterReadyForTests("isarang", true);
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
  });
  afterEach(() => {
    delete process.env.SITE_LEVELS;
    setAdapterReadyForTests("isarang", false);
  });

  it("serverSync 로 관찰 사건을 보내면 서버 상태 머신이 움직이고, 감사 기록은 'app'", async () => {
    const t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    expect(t.machine.state).toBe("EXECUTE");
    const sync = serverSync({ base: "http://localhost", taskId: t.id, token: async () => "test:parent-a", fetch: routeFetch("parent-a") });
    let r = await sync.apply({ type: "AUTH_DETECTED" }, t.stateVersion);
    expect(r.state).toBe("WAIT_USER");
    r = await sync.apply({ type: "AUTH_DONE" }, r.stateVersion);
    r = await sync.apply({ type: "PREFILL_DONE" }, r.stateVersion);
    r = await sync.apply({ type: "REVIEW_APPROVED", reviewId: "a".repeat(32) }, r.stateVersion);
    expect(r.state).toBe("SUBMIT");
    const saved = (await getTask("parent-a", t.id))!;
    expect(saved.audit.filter((a) => a.event !== "PLAN_READY" && a.event !== "CHECK_DONE").every((a) => a.actor === "app")).toBe(true);
    // 값·확인값 필드는 저장되지 않는다 (무작위 승인 번호만)
    expect(JSON.stringify(saved)).not.toMatch(/[0-9a-f]{64}/);
  });

  it("앱도 부모 화면 전용 사건(그만두기 등)은 보낼 수 없고, 오래된 stateVersion 은 409", async () => {
    const t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    const sync = serverSync({ base: "http://localhost", taskId: t.id, token: async () => "test:parent-a", fetch: routeFetch("parent-a") });
    await expect(sync.apply({ type: "CANCEL" }, t.stateVersion)).rejects.toThrow(/보낼 수 없는/);
    await sync.apply({ type: "AUTH_DETECTED" }, t.stateVersion);
    await expect(sync.apply({ type: "AUTH_DONE" }, t.stateVersion)).rejects.toThrow(/이미 바뀌었어요/);
  });

  it("남의 작업에는 보낼 수 없다", async () => {
    await signup("parent-b", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: ["1159051000"] });
    const t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    const sync = serverSync({ base: "http://localhost", taskId: t.id, token: async () => "test:parent-b", fetch: routeFetch("parent-b") });
    await expect(sync.apply({ type: "AUTH_DETECTED" }, t.stateVersion)).rejects.toThrow(/찾을 수 없어요/);
  });
});
