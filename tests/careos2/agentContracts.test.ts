// 실행 계약 9개 — 스키마·소유자·상태·감사, 제출은 부모가 (가상 데이터)
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONTRACTS, contractAuditFor, runContract, startApplication } from "@/lib/server/agentContracts";
import { TOOLS } from "@/lib/server/agent";
import { setAdapterReadyForTests } from "@/lib/server/sites";
import { applyClientEvent, createTask, runCheck } from "@/lib/server/tasks";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { fresh } from "../helpers";

const DAYCARE = { id: "11590000001", kind: "daycare", name: "가상 해님 어린이집", type: "국공립", address: "서울특별시 동작구 가상로 1", phone: "", homepage: "", lat: 37.51, lng: 126.94, capacity: 20, enrolled: 18, vacancy: 2, ageOpen: [true, true, true, true, true, true, false, false, false], extended: {}, asOf: "2026-12-08", sigunguCode: "11590", source: "seoul-childcare", geohash: "wydm9" };
const DIGEST = "e".repeat(32);
const join = (uid: string) => signup(uid, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: ["1159051000"] });

beforeEach(async () => {
  fresh();
  await store().set("facilities", DAYCARE.id, DAYCARE);
  await store().set("services", "GOV24_V1", { name: "가상 양육 지원", source: "GOV24", target: "가상 대상", criteria: "가상 기준", content: "가상 내용", howToApply: "가상 방법", citation: { sourceUrl: "https://www.gov.kr/x", lastModYmd: "20261201" }, onlineUrl: null, regionCodes: [] });
  await join("parent-a");
  await join("parent-b");
});
afterEach(() => {
  delete process.env.SITE_LEVELS;
  setAdapterReadyForTests("isarang", false);
});

async function taskAt(state: "SUBMIT" | "REVIEW") {
  setAdapterReadyForTests("isarang", true);
  process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
  let t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
  const evs = [{ type: "AUTH_DETECTED" }, { type: "AUTH_DONE" }, { type: "PREFILL_DONE" }, ...(state === "SUBMIT" ? [{ type: "REVIEW_APPROVED", reviewId: DIGEST }] : [])];
  for (const e of evs) t = await applyClientEvent("parent-a", t.id, e, t.stateVersion);
  return t;
}

describe("실행 계약 9개", () => {
  it("9개 계약이 모두 있고, 모든 입력 스키마는 모르는 필드를 거부한다", async () => {
    expect(Object.keys(CONTRACTS).sort()).toEqual(["get_official_requirements", "match_benefits", "prepare_application", "request_approval", "request_user_action", "search_facilities", "submit_application", "track_application", "verify_receipt"]);
    await expect(runContract("parent-a", "get_official_requirements", { targetType: "benefit", targetId: "GOV24_V1", extra: "x" })).rejects.toMatchObject({ status: 400 });
    const audit = await contractAuditFor("parent-a");
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain("GOV24_V1"); // 감사 기록에 입력 값 없음
  });

  it("공식 원문 요약·링크·기준일·지원 수준 (혜택·시설)", async () => {
    expect(await runContract("parent-a", "get_official_requirements", { targetType: "benefit", targetId: "GOV24_V1" })).toMatchObject({ name: "가상 양육 지원", official_url: "https://www.gov.kr/x", as_of: "2026.12.01", support_level: "L2" });
    expect(await runContract("parent-a", "get_official_requirements", { targetType: "facility", targetId: DAYCARE.id })).toMatchObject({ official_url: "https://www.childcare.go.kr/?menuno=175", site: "아이사랑" });
  });

  it("남의 작업은 404, 단계가 안 맞으면 409 (감사에 실패 사유)", async () => {
    const t = await taskAt("REVIEW");
    await expect(runContract("parent-b", "track_application", { taskId: t.id })).rejects.toMatchObject({ status: 404 });
    await expect(runContract("parent-a", "verify_receipt", { taskId: t.id, evidence: { source: "result_page", receiptNo: "123456789" } })).rejects.toMatchObject({ status: 409 });
    expect((await contractAuditFor("parent-a")).some((a) => (a as { why?: string }).why === "state_REVIEW")).toBe(true);
    await expect(runContract("parent-a", "request_approval", { taskId: t.id, summary: [{ label: "희망 어린이집", value: "가상 해님 어린이집" }] })).resolves.toMatchObject({ card: { kind: "REVIEW" } });
  });

  it("submit_application 은 제출하지 않는다: 검토와 화면이 같은지 '준비 완료'만 알려 준다", async () => {
    const t = await taskAt("SUBMIT");
    expect(await runContract("parent-a", "submit_application", { taskId: t.id, reviewId: DIGEST })).toMatchObject({ ready: true, by: "parent" });
    expect(await runContract("parent-a", "submit_application", { taskId: t.id, reviewId: "f".repeat(32) })).toMatchObject({ ready: false, why: "CHANGED" });
    const after = await runContract("parent-a", "track_application", { taskId: t.id });
    expect((after as { task: { machine: { state: string } } }).task.machine.state).toBe("SUBMIT"); // 상태가 '제출됨'으로 바뀌지 않음
    // 부모 제출 안내 카드는 SUBMIT 단계에서만
    await expect(runContract("parent-a", "request_user_action", { taskId: t.id, actionType: "SUBMIT", guide: "제출 버튼을 직접 눌러 주세요" })).resolves.toMatchObject({ card: { by: "parent" } });
  });

  it("prepare_application: 값을 받지 않고 브라우저 안 채우기('내 신청' 1회 입력 → 미리보기·승인)를 안내한다", async () => {
    setAdapterReadyForTests("isarang", true);
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
    const t = await runCheck("parent-a", (await createTask("parent-a", "facility", DAYCARE.id)).id);
    expect(t.machine.state).toBe("EXECUTE");
    const r = (await runContract("parent-a", "prepare_application", { taskId: t.id, filledFields: ["childName", "applicantPhone"] })) as { fields: number; guide: Record<string, unknown> };
    expect(r.fields).toBe(2);
    expect(r.guide).toMatchObject({ available: true, mode: "BROWSER_ONLY", server_stores_values: false });
    expect(r.guide.fields).toContain("보호자 연락처");
    // 값은 스키마에서 거절 (칸 이름만)
    await expect(runContract("parent-a", "prepare_application", { taskId: t.id, filledFields: ["childName"], values: { childName: "가상아동" } })).rejects.toMatchObject({ status: 400 });
    await expect(runContract("parent-a", "prepare_application", { taskId: t.id, filledFields: ["가상 아동 이름"] })).rejects.toMatchObject({ status: 400 });
    // 감사 기록에 칸 이름·값 없음
    expect(JSON.stringify(await contractAuditFor("parent-a"))).not.toMatch(/childName|applicantPhone|가상아동/);
    // 서버 저장 기능은 꺼져 있다 (법률 검토 전)
    const { PERSONAL_DETAIL_INPUT_ENABLED } = await import("@/lib/server/agentContracts");
    expect(PERSONAL_DETAIL_INPUT_ENABLED).toBe(false);
  });

  it("사전 작성 단계가 아니거나 인계(L2)면 채우기 안내를 하지 않는다", async () => {
    const handed = await startApplication("parent-a", "benefit", "GOV24_V1");
    expect(handed).not.toHaveProperty("prefill");
    await expect(runContract("parent-a", "prepare_application", { taskId: handed.task_id, filledFields: [] })).rejects.toMatchObject({ status: 409 });
    const review = await taskAt("REVIEW");
    await expect(runContract("parent-a", "prepare_application", { taskId: review.id, filledFields: [] })).rejects.toMatchObject({ status: 409 });
  });

  it("상담 도구: 사전 작성 단계 작업이면 start·track 결과에 채우기 안내(prefill, 값 없음)", async () => {
    setAdapterReadyForTests("isarang", true);
    process.env.SITE_LEVELS = JSON.stringify({ isarang: "L4" });
    const r = await startApplication("parent-a", "facility", DAYCARE.id);
    expect(r).toMatchObject({ state: "EXECUTE", prefill: { available: true, where: expect.stringContaining("내 신청") } });
    const { runTool } = await import("@/lib/server/agent");
    const tr = (await runTool("parent-a", "track_application", {})) as { tasks: { state: string; prefill?: { available: boolean } }[] };
    expect(tr.tasks.find((x) => x.state === "EXECUTE")?.prefill?.available).toBe(true);
  });

  it("verify_receipt: 접수 증거가 있으면 완료, 접수번호는 가려진다", async () => {
    let t = await taskAt("SUBMIT");
    t = await applyClientEvent("parent-a", t.id, { type: "RESULT_SEEN" }, t.stateVersion);
    const r = (await runContract("parent-a", "verify_receipt", { taskId: t.id, evidence: { source: "result_page", receiptNo: "2026120399887" } })) as { task: { machine: { state: string; evidence: { receiptNo: string } } } };
    expect(r.task.machine.state).toBe("COMPLETED");
    expect(r.task.machine.evidence.receiptNo).not.toContain("0399");
  });

  it("상담 모델에는 제출·승인·사전 작성 도구를 노출하지 않는다", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["match_benefits", "get_official_requirements", "start_application", "track_application"]));
    for (const hidden of ["submit_application", "request_approval", "prepare_application", "verify_receipt"]) expect(names).not.toContain(hidden);
  });

  it("상담의 신청 시작: 지금은 모든 기관 L2 → 공식 사이트 인계 안내", async () => {
    const r = await startApplication("parent-a", "benefit", "GOV24_V1");
    expect(r).toMatchObject({ state: "HANDED_OFF", support_level: "L2", site: "정부24", official_url: "https://www.gov.kr/x" });
    expect(r.next).toContain("부모님이 직접");
  });
});
