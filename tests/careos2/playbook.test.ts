import { describe, expect, it } from "vitest";
import { ADAPTERS, assertValidAdapter, PlaybookDefinitionError, runPlaybook, type PageDriver, type PlaybookAdapter } from "@/adapters/playbook";
import { BridgeViolation, maskTail, validateOutgoing } from "@/adapters/playbook/bridge/protocol";

/** 화면 흉내: url·text 를 바꾸며 호출을 기록 */
function fakePage(script: { onGoto?: (u: string) => { url: string; text: string }; failFill?: string; clickShows?: boolean } = {}) {
  let url = "about:blank";
  let text = "";
  const calls: string[] = [];
  const page: PageDriver = {
    async goto(u) {
      calls.push(`goto ${u}`);
      ({ url, text } = script.onGoto?.(u) ?? { url: u, text: "" });
    },
    async click(s) {
      calls.push(`click ${s}`);
      if (script.clickShows) text += ` ${s}`;
    },
    async fill(s, v) {
      if (s === script.failFill) throw new Error("칸 없음");
      calls.push(`fill ${s}=${v}`);
      text += ` ${s}:${v}`;
    },
    async select(s, v) {
      calls.push(`select ${s}=${v}`);
    },
    async upload(s) {
      calls.push(`upload ${s}`);
    },
    async waitFor() {
      return true;
    },
    async exists() {
      return true;
    },
    url: () => url,
    text: async () => text,
  };
  return { page, calls };
}

const base = ADAPTERS.find((a) => a.id === "isarang.waitlist")!;
const adapter = (steps: PlaybookAdapter["steps"]): PlaybookAdapter => ({ ...base, id: "test", steps });

describe("adapters/playbook", () => {
  it("핵심 6종 어댑터가 정의돼 있고 모두 단계별 성공 검증을 가진다", () => {
    expect(ADAPTERS.map((a) => a.id)).toEqual(["bokjiro.childcare_fee", "bokjiro.home_care_allowance", "bokjiro.idolbom", "isarang.waitlist", "bokjiro.child_allowance", "isarang.timecare"]);
    expect(ADAPTERS.find((a) => a.id === "isarang.waitlist")).toMatchObject({ verified: true, entryUrl: "https://www.childcare.go.kr/?menuno=175" });
  });

  it("최종 제출 클릭·성공 검증 없는 단계는 정의 단계에서 거부 (부모가 직접 제출)", () => {
    expect(() => assertValidAdapter(adapter([{ action: "CLICK", selector: "role=button[name=신청하기]", expected: { text: "완료" } }]))).toThrow(PlaybookDefinitionError);
    expect(() => assertValidAdapter(adapter([{ action: "CLICK", selector: "role=button[name=다음]", expected: {} }]))).toThrow(PlaybookDefinitionError);
  });

  it("인증 화면을 만나면 멈춘다 (1차 HITL), 이어서 채우다 제출 확인 화면에서 멈춘다 (2차 HITL)", async () => {
    const a = adapter([
      { action: "NAVIGATE", selector: "https://www.childcare.go.kr/?menuno=175", expected: { url: "childcare.go.kr" } },
      { action: "FILL", selector: "label=보호자 성명", profileKey: "applicantName", expected: { text: "보호자 성명" } },
      { action: "CLICK", selector: "role=button[name=다음]", expected: { text: "다음" } },
    ]);
    const { page, calls } = fakePage({ onGoto: (u) => ({ url: u, text: "로그인이 필요합니다. 간편인증으로 로그인" }), clickShows: true });
    const r1 = await runPlaybook(a, page, { applicantName: "[USER_NAME]" });
    expect(r1).toMatchObject({ status: "WAIT_AUTH", at: 0 });
    const r2 = await runPlaybook({ ...a, detectAuth: () => false, detectSubmit: (t) => /다음/.test(t) }, page, { applicantName: "김하늘" }, 1);
    expect(r2.status).toBe("WAIT_SUBMIT");
    expect(calls.some((c) => /신청하기|제출/.test(c))).toBe(false);
  });

  it("단계 실패·값 없음·결과 확인 실패 → 즉시 MANUAL (추측 클릭 없음), 채움률 기록", async () => {
    const a = adapter([
      { action: "NAVIGATE", selector: "https://www.childcare.go.kr/?menuno=175", expected: { url: "childcare.go.kr" } },
      { action: "FILL", selector: "label=보호자 성명", profileKey: "applicantName", expected: { text: "보호자 성명" } },
      { action: "FILL", selector: "label=연락처", profileKey: "applicantPhone", expected: { text: "연락처" } },
      { action: "CLICK", selector: "role=button[name=다음]", expected: { text: "다음" } },
    ]);
    const nAuth = { ...a, detectAuth: () => false, detectSubmit: () => false };
    const failed = await runPlaybook(nAuth, fakePage({ failFill: "label=연락처" }).page, { applicantName: "a", applicantPhone: "010" });
    expect(failed).toMatchObject({ status: "MANUAL", at: 2, filled: 1, fillable: 2, fillRate: 0.5 });
    const missing = await runPlaybook(nAuth, fakePage().page, { applicantName: "a" });
    expect(missing).toMatchObject({ status: "MANUAL", at: 2, reason: expect.stringContaining("applicantPhone") });
    const { page, calls } = fakePage();
    const unverified = await runPlaybook(nAuth, page, { applicantName: "a", applicantPhone: "010" });
    expect(unverified).toMatchObject({ status: "MANUAL", at: 3 });
    expect(calls.filter((c) => c.startsWith("click"))).toHaveLength(1);
  });

  it("브리지: 비밀 칸·주민번호 값·가리지 않은 계좌는 싣지 않는다", () => {
    expect(validateOutgoing({ type: "FILL_FIELDS", fields: [{ selector: "label=보호자 성명", value: "김하늘" }] }).type).toBe("FILL_FIELDS");
    for (const f of [
      { selector: "label=주민등록번호 뒷자리", value: "1234567" },
      { selector: "input[name=certPassword]", value: "x" },
      { selector: "label=계좌 비밀번호", value: "1234" },
      { selector: "label=비고", value: "900101-1234567" },
    ])
      expect(() => validateOutgoing({ type: "FILL_FIELDS", fields: [f] })).toThrow(BridgeViolation);
    expect(() => validateOutgoing({ type: "FILL_FIELDS", fields: [], extra: 1 })).toThrow();
    const summary = { serviceName: "가정양육수당", applicant: "[USER_NAME]", child: "[CHILD_NAME]", docs: [] };
    expect(() => validateOutgoing({ type: "SHOW_SUBMIT_CONFIRM", summary: { ...summary, account: "110-123-456789" }, docs: [] })).toThrow(BridgeViolation);
    expect(validateOutgoing({ type: "SHOW_SUBMIT_CONFIRM", summary: { ...summary, account: maskTail("110-123-456789") }, docs: [] }).type).toBe("SHOW_SUBMIT_CONFIRM");
    expect(maskTail("110-123-456789")).toBe("•••-•••-••6789");
  });
});
