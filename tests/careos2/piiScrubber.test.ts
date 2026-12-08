import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLeak, guardOutbound, PiiLeakError, restore, safeLog, scrubForLog, scrubPII } from "@/security/piiScrubber";

// 속성 기반: 무작위 이름·전화·주소·소득을 만들어 어떤 문장에 넣어도 원래 값이 남지 않아야 한다
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const SUR = ["김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오", "서", "신", "권"];
const GIV = ["하늘", "민준", "서연", "도윤", "지우", "하윤", "예준", "수아", "시우", "지호", "은서", "유나", "건우", "채원"];
const ROAD = ["노량진로", "상도로", "테헤란로", "압구정로14길", "양녕로36길", "성대로", "만양로"];
const name = () => pick(SUR) + pick(GIV);
const phone = () => `010-${1000 + Math.floor(Math.random() * 8999)}-${1000 + Math.floor(Math.random() * 8999)}`;
const addr = () => `서울특별시 동작구 ${pick(ROAD)} ${1 + Math.floor(Math.random() * 200)}`;
const income = () => `월 ${100 + Math.floor(Math.random() * 900)}만원`;
const TEMPLATES = [
  (p: Record<string, string>) => `제 이름은 ${p.user}이고 아이 이름은 ${p.child}예요. ${p.addr}에 살아요. 연락처 ${p.phone}, 소득은 ${p.income}이에요.`,
  (p: Record<string, string>) => `${p.child} 엄마 ${p.user}입니다. 전화 ${p.phone.replace(/-/g, "")} / 주소: ${p.addr} 101동 1203호 / 가구소득 ${p.income}`,
  (p: Record<string, string>) => `보호자 성함은 ${p.user}, 둘째 이름은 ${p.child}. ${p.income} 벌어요. ${p.addr}`,
];

describe("security/piiScrubber", () => {
  afterEach(() => vi.restoreAllMocks());

  it("속성 기반: 이름·아이 이름·주소·전화·소득 누락 0 (프로필을 알 때, 300회)", () => {
    for (let i = 0; i < 300; i++) {
      const p = { user: name(), child: name(), phone: phone(), addr: addr(), income: income() };
      if (p.child === p.user) continue;
      const text = pick(TEMPLATES)(p);
      const r = scrubPII(text, { userName: p.user, childNames: [p.child], phone: p.phone, address: p.addr, incomeAmounts: [p.income] });
      for (const v of [p.user, p.child, p.addr, p.phone, p.phone.replace(/-/g, ""), p.income]) expect(r.text, text).not.toContain(v);
      expect(r.text).toMatch(/\[(USER_NAME|CHILD_NAME|ADDR|PHONE|INCOME)\]/);
    }
  });

  it("프로필 없이도 문맥·패턴으로 가린다 (아이 이름·전화·상세주소·소득·주민번호)", () => {
    const r = scrubPII("우리 아이 이름은 김지우예요. 010 1234 5678, 101동 1203호, 월 350만원, 900101-1234567");
    expect(r.text).toBe("우리 아이 이름은 [CHILD_NAME]예요. [PHONE], [ADDR], [INCOME], [RRN]");
  });

  it("복원은 기기 안에서만 (FILL_FIELDS 직전)", () => {
    const r = scrubPII("아이 이름은 김하늘이고 전화 010-1111-2222", { childNames: ["김하늘"], phone: "010-1111-2222" });
    expect(restore("이름: [CHILD_NAME] / 연락처: [PHONE]", r.map)).toBe("이름: 김하늘 / 연락처: 010-1111-2222");
  });

  it("LLM 응답에 실제 값이 섞여 오면 유출로 잡고 복원하지 않는다", () => {
    const r = scrubPII("아이 이름은 김하늘", { childNames: ["김하늘"] });
    expect(detectLeak("김하늘 어린이는 대상입니다", r.map)).toEqual(["김하늘"]);
    expect(detectLeak("[CHILD_NAME] 어린이는 대상입니다", r.map)).toEqual([]);
  });

  it("guardOutbound: 가린 뒤 보내고, 프로필 값은 반드시 사라진다", () => {
    const r = guardOutbound("박민수 아빠예요. 아이는 박서연", { userName: "박민수", childNames: ["박서연"] });
    expect(r.text).toBe("[USER_NAME] 아빠예요. 아이는 [CHILD_NAME]");
    expect(PiiLeakError).toBeDefined();
  });

  it("로그·오류 경로도 마스킹", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    safeLog.error(new Error("저장 실패: 아이 이름은 이도윤, 010-9999-8888"), { phone: "010-9999-8888" });
    const logged = spy.mock.calls.flat().join(" ");
    expect(logged).not.toContain("이도윤");
    expect(logged).not.toContain("9999");
    expect(scrubForLog({ addr: "상도로 12 101동 202호" })).not.toMatch(/상도로 12|202호/);
  });

  it("공공 정보(시설 이름·구 이름)는 가리지 않는다", () => {
    const r = scrubPII("동작구 구립상도어린이집, 평일 07:30~19:30, 정원 46명");
    expect(r.count).toBe(0);
  });
});

describe("AI 상담 연동 (LLM 호출 직전 강제)", () => {
  it("부모 글은 가리고, 도구 결과(공개 시설 주소)는 그대로", async () => {
    const { maskForLlm } = await import("@/lib/server/agent");
    const out = maskForLlm([
      { role: "user", parts: [{ text: "아이 이름은 김하늘이고 010-1234-5678 로 연락 주세요" }] },
      { role: "model", parts: [{ functionCall: { name: "search_facilities", args: {} } }] },
      { role: "user", parts: [{ functionResponse: { name: "search_facilities", response: { address: "동작구 노량진로14길 44" } } }] },
    ]);
    expect(out[0].parts![0].text).toBe("아이 이름은 [CHILD_NAME]이고 [PHONE] 로 연락 주세요");
    expect(JSON.stringify(out[2])).toContain("노량진로14길 44");
  }, 30_000); // agent 모듈 첫 import 가 전체 실행 중엔 5초를 넘길 수 있다
});
