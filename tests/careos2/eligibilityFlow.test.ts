// 자격 판별 2단계 연결: 혜택 상세 · AI 상담 도구(get_official_requirements) · 신청 작업 확인(runCheck). 가상 데이터
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runContract } from "@/lib/server/agentContracts";
import { benefitDetail, saveBenefitProfile } from "@/lib/server/benefits";
import { setAdapterReadyForTests } from "@/lib/server/sites";
import { createTask, runCheck } from "@/lib/server/tasks";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { fresh } from "../helpers";

const DONG = "1159051000";
const svc = (o: Record<string, unknown>) => ({ name: "가상 지원", agency: "가상 기관", source: "GOV24", target: "", criteria: "", content: "가상 지원 내용", howToApply: "", regionCodes: [], citation: { sourceUrl: "https://www.gov.kr/x", lastModYmd: "20261201" }, onlineUrl: "https://www.gov.kr/x", ...o });

// 혜택 선택 정보는 볼트로 암호화 저장 → 테스트용 로컬 키
beforeAll(() => {
  process.env.CAREOS_VAULT_KEY = btoa(String.fromCharCode(...globalThis.crypto.getRandomValues(new Uint8Array(32))));
});
afterAll(() => {
  delete process.env.CAREOS_VAULT_KEY;
});

beforeEach(async () => {
  fresh();
  await signup("parent-a", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 30 }], interestDongs: [DONG] });
  await store().set("services", "GOV24_INFANT", svc({ name: "가상 영아 수당", target: "만 2세 미만 영아", howToApply: "복지로 온라인 신청\n구비서류: 신청서, 통장 사본" }));
  await store().set("services", "GOV24_CHILD", svc({ name: "가상 아동 수당", target: "만 8세 미만 아동", criteria: "기준 중위소득 150% 이하 가구" }));
  await store().set("services", "GOV24_LOCAL", svc({ name: "가상 동작구 돌봄", target: "동작구에 주민등록하고 거주하는 만 5세 이하 아동", regionCodes: ["11590"] }));
});
afterEach(() => {
  delete process.env.SITE_LEVELS;
  setAdapterReadyForTests("gov24", false);
});

describe("혜택 상세의 2단계 판정", () => {
  it("나이 불충족은 근거 문장과 함께, 서류·신청 경로도", async () => {
    const d = await benefitDetail("parent-a", "GOV24_INFANT");
    expect(d.eligibility).toMatchObject({ verdict: "INELIGIBLE", requiredDocs: ["신청서", "통장 사본"] });
    expect(d.eligibility!.conditions[0]).toMatchObject({ kind: "AGE", status: "NOT_MET", evidence: "만 2세 미만 영아" });
    expect(d.eligibility!.channel.online).toBe(true);
  });
  it("소득 구간을 알려 주면 확인 필요 → 충족으로 바뀐다", async () => {
    expect((await benefitDetail("parent-a", "GOV24_CHILD")).eligibility!.verdict).toBe("NEEDS_CONFIRMATION");
    await saveBenefitProfile("parent-a", { income: "MEDIAN_76_100", household: [] });
    expect((await benefitDetail("parent-a", "GOV24_CHILD")).eligibility!.verdict).toBe("ELIGIBLE");
  });
  it("지역 사업: 관심 동네가 그 시군구면 거주 조건 충족", async () => {
    const d = await benefitDetail("parent-a", "GOV24_LOCAL");
    expect(d.eligibility!.conditions.find((c) => c.kind === "RESIDENCE_LOCAL")!.status).toBe("MET");
    expect(d.eligibility!.verdict).toBe("ELIGIBLE");
  });
});

describe("AI 상담 도구: 공식 조건 + 2단계 판정 (모델 호출 없음)", () => {
  it("조건별 상태·근거·부모에게 물을 것·구비서류", async () => {
    const r = (await runContract("parent-a", "get_official_requirements", { targetType: "benefit", targetId: "GOV24_CHILD" })) as { eligibility: Record<string, unknown> };
    expect(r.eligibility).toMatchObject({ verdict: "NEEDS_CONFIRMATION", rules_found: true });
    expect(JSON.stringify(r.eligibility.ask_parent)).toContain("중위소득 150%");
    // 가족 정보 원문(개월 수·소득 구간)은 도구 결과에 넣지 않는다 — 조건 상태만
    expect(JSON.stringify(r)).not.toMatch(/MEDIAN_|"months"/);
  });
});

describe("신청 작업 확인 단계 (runCheck)", () => {
  beforeEach(() => {
    process.env.SITE_LEVELS = JSON.stringify({ gov24: "L4" });
    setAdapterReadyForTests("gov24", true);
  });
  it("원문 조건이 확실히 안 맞으면 CHECK 에 멈추고 사유(AGE) — 부모가 그만두기/직접 진행을 고른다", async () => {
    const t = await runCheck("parent-a", (await createTask("parent-a", "benefit", "GOV24_INFANT")).id);
    expect(t.machine).toMatchObject({ state: "CHECK", ineligible: true, ineligibleReason: "AGE" });
  });
  it("불명확하면(확인 필요) 진행한다 — 탈락 단정 금지", async () => {
    const t = await runCheck("parent-a", (await createTask("parent-a", "benefit", "GOV24_CHILD")).id);
    expect(t.machine.state).toBe("EXECUTE");
  });
});

describe("신청 계획 (준비 체크리스트)", () => {
  const DAYCARE = { id: "11590000001", kind: "daycare", name: "가상 해님 어린이집", type: "국공립", address: "서울특별시 동작구 가상로 1", phone: "", homepage: "", lat: 37.51, lng: 126.94, capacity: 20, enrolled: 18, vacancy: 2, ageOpen: [true, true, true, true, true, true, false, false, false], extended: {}, asOf: "2026-12-08", sigunguCode: "11590", source: "seoul-childcare" };

  it("혜택: 자격(원문 조건)·서류(원문)·입력 정보(일반)·경로·인증·확인·제출(부모)·접수 확인 순서", async () => {
    const { buildPlan } = await import("@/lib/server/plan");
    const p = await buildPlan("parent-a", "benefit", "GOV24_INFANT");
    expect(p.steps.map((s) => s.kind)).toEqual(["CHECK", "DOCS", "INPUTS", "CHANNEL", "AUTH", "REVIEW", "SUBMIT", "VERIFY"]);
    expect(p.steps[0].items[0]).toMatch(/^✕ /); // 나이 조건 불충족 표시
    expect(p.steps[1]).toMatchObject({ fromSource: true, items: ["신청서", "통장 사본"] });
    expect(p.steps[2].fromSource).toBe(false); // 일반 안내 표시
    expect(p.steps.find((s) => s.kind === "SUBMIT")!.by).toBe("parent");
    expect(p.steps.find((s) => s.kind === "AUTH")!.by).toBe("parent");
    expect(p.steps.at(-1)!.items[0]).toContain("정부24");
  });

  it("어린이집: 아이사랑 신청 순서(원문 메뉴 기준)와 신청현황 확인", async () => {
    await store().set("facilities", DAYCARE.id, DAYCARE);
    const { buildPlan } = await import("@/lib/server/plan");
    const p = await buildPlan("parent-a", "facility", DAYCARE.id);
    expect(p.site).toBe("아이사랑");
    expect(JSON.stringify(p.steps)).toContain("가상 해님 어린이집");
    expect(p.steps.at(-1)!.items[0]).toContain("신청현황");
  });

  it("API: 본인 작업만 (남의 작업 404), AI 도구에도 계획 요약", async () => {
    const { GET } = await import("@/server/api/agent/tasks/[id]/plan/route");
    const { req, params } = await import("../helpers");
    const t = await createTask("parent-a", "benefit", "GOV24_CHILD");
    expect((await GET(req(`/api/agent/tasks/${t.id}/plan`, { uid: "parent-a" }), params(t.id))).status).toBe(200);
    await signup("parent-b", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 10 }], interestDongs: [DONG] });
    expect((await GET(req(`/api/agent/tasks/${t.id}/plan`, { uid: "parent-b" }), params(t.id))).status).toBe(404);
    const r = (await runContract("parent-a", "get_official_requirements", { targetType: "benefit", targetId: "GOV24_CHILD" })) as { plan: { step: string }[] };
    expect(r.plan.map((x) => x.step)).toContain("제출");
  });
});
