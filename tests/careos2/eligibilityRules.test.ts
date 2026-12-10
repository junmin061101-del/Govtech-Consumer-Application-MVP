// 자격 판별 2단계 — 규칙 엔진 (LLM 0회). 정부24 실응답 표본 + 문장 단위 사례
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyChannel, evaluatePolicy, extractConditions, extractDocs, ineligibleReason, type FamilyContext, type PolicyText } from "@/eligibility/rules";

const fam = (o: Partial<FamilyContext> = {}): FamilyContext => ({ childMonths: [30], pregnant: false, household: [], income: "UNKNOWN", inServiceRegion: null, ...o });
const pol = (o: Partial<PolicyText>): PolicyText => ({ name: "가상 지원", target: "", criteria: "", content: "", howToApply: "", ...o });

describe("정부24 실응답 표본에서 조건 읽기", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/careos2/gov24-sample.json"), "utf8")) as { serviceDetail: Record<string, string>[] };
  const byName = (n: string) => {
    const r = raw.serviceDetail.find((x) => x["서비스명"] === n)!;
    return pol({ name: n, target: r["지원대상"] ?? "", criteria: r["선정기준"] ?? "", content: r["지원내용"] ?? "", howToApply: [r["신청방법"] ?? "", r["구비서류"] ? `구비서류: ${r["구비서류"]}` : ""].join("\n") });
  };

  it("아이돌봄 확대지원: 만3개월~만12세 나이, '맞벌이·다자녀·한부모 등' 열린 목록", () => {
    const c = extractConditions(byName("아이돌봄 신규 및 120시간 이용자 확대지원"));
    const age = c.find((x) => x.kind === "AGE")!;
    expect(age).toMatchObject({ minMonths: 3, maxMonths: 12 * 12 + 11 });
    const hh = c.find((x) => x.kind === "HOUSEHOLD")!;
    expect(hh.households).toEqual(expect.arrayContaining(["DUAL_INCOME", "MULTI_CHILD", "SINGLE_PARENT", "DISABLED"]));
    expect(hh.strict).toBe(false); // '등' → 불충족 단정 안 함
    // 30개월 아이, 가구 '해당 없음' → 가구는 확인 필요, 탈락 아님
    const v = evaluatePolicy(byName("아이돌봄 신규 및 120시간 이용자 확대지원"), fam({ household: [] }));
    expect(v.verdict).toBe("NEEDS_CONFIRMATION");
    expect(v.conditions.find((x) => x.kind === "AGE")!.status).toBe("MET");
    expect(v.conditions.find((x) => x.kind === "HOUSEHOLD")!.status).toBe("UNKNOWN");
    expect(v.questions.length).toBeGreaterThan(0);
  });

  it("논산형 아이돌봄: 12세 이하 + 관내 거주", () => {
    const v = evaluatePolicy(byName("아이돌봄지원사업(논산형)"), fam());
    expect(v.conditions.map((c) => c.kind)).toEqual(expect.arrayContaining(["AGE", "RESIDENCE_LOCAL"]));
    expect(v.verdict).toBe("NEEDS_CONFIRMATION"); // 거주 확인 전
    expect(evaluatePolicy(byName("아이돌봄지원사업(논산형)"), fam({ inServiceRegion: true })).verdict).toBe("ELIGIBLE");
    expect(evaluatePolicy(byName("아이돌봄지원사업(논산형)"), fam({ childMonths: [13 * 12 + 2] })).verdict).toBe("INELIGIBLE");
  });

  it("어떤 표본에서도 원문에 없는 조건을 만들지 않는다 (근거 문장은 원문 안에 있다)", () => {
    for (const r of raw.serviceDetail) {
      const p = pol({ target: r["지원대상"] ?? "", criteria: r["선정기준"] ?? "", content: r["지원내용"] ?? "" });
      const src = [p.target, p.criteria, p.content].join(" ").replace(/\s+/g, " ");
      for (const c of extractConditions(p)) expect(src.includes(c.evidence.slice(0, 20)), `${r["서비스명"]}: ${c.evidence}`).toBe(true);
    }
  });
});

describe("나이", () => {
  it("'만 n세 이하'는 n세 11개월까지, '미만'은 그 전까지, 개월 단위", () => {
    expect(extractConditions(pol({ target: "만 5세 이하 아동" }))[0]).toMatchObject({ maxMonths: 71 });
    expect(extractConditions(pol({ target: "만 2세 미만 영아" }))[0]).toMatchObject({ maxMonths: 23 });
    expect(extractConditions(pol({ target: "생후 24개월 미만 아동" }))[0]).toMatchObject({ maxMonths: 23 });
    expect(extractConditions(pol({ target: "0~5세 영유아" }))[0]).toMatchObject({ minMonths: 0, maxMonths: 71 });
  });
  it("아이 정보가 없으면 확인 필요, 둘 중 한 아이라도 맞으면 충족", () => {
    const p = pol({ target: "만 2세 미만 영아" });
    expect(evaluatePolicy(p, fam({ childMonths: [] })).verdict).toBe("NEEDS_CONFIRMATION");
    expect(evaluatePolicy(p, fam({ childMonths: [40, 10] })).verdict).toBe("ELIGIBLE");
    expect(evaluatePolicy(p, fam({ childMonths: [40] })).verdict).toBe("INELIGIBLE");
  });
  it("단서(다만·예외)가 있으면 탈락 단정 안 함", () => {
    expect(evaluatePolicy(pol({ target: "만 2세 미만 영아. 다만 장애아동은 만 5세까지" }), fam({ childMonths: [40] })).verdict).toBe("NEEDS_CONFIRMATION");
  });
});

describe("소득", () => {
  const p = pol({ target: "만 8세 미만 아동", criteria: "기준 중위소득 150% 이하 가구" });
  it("소득 구간이 기준 아래면 충족, 위면 불충족, 걸치면·모르면 확인 필요", () => {
    expect(evaluatePolicy(p, fam({ income: "MEDIAN_76_100" })).verdict).toBe("ELIGIBLE");
    expect(evaluatePolicy(p, fam({ income: "MEDIAN_200_UP" })).verdict).toBe("INELIGIBLE");
    expect(evaluatePolicy(p, fam({ income: "MEDIAN_101_200" })).verdict).toBe("NEEDS_CONFIRMATION");
    const u = evaluatePolicy(p, fam({ income: "UNKNOWN" }));
    expect(u.verdict).toBe("NEEDS_CONFIRMATION");
    expect(u.questions[0]).toContain("중위소득 150%");
  });
  it("'소득과 관계없이'면 소득 조건 없음", () => {
    expect(extractConditions(pol({ target: "만 8세 미만 아동", content: "소득과 관계없이 지원. 기준 중위소득 100% 이하 가구는 추가 지원" })).some((c) => c.kind === "INCOME")).toBe(false);
  });
});

describe("가구·임신·거주·신청 기한", () => {
  it("단일 가구 요건은 불충족을 말할 수 있고, '우선·가산'은 요건이 아니다", () => {
    const p = pol({ target: "한부모가족 가구의 만 18세 미만 자녀" });
    expect(evaluatePolicy(p, fam({ household: [] })).verdict).toBe("INELIGIBLE");
    expect(evaluatePolicy(p, fam({ household: ["SINGLE_PARENT"] })).verdict).toBe("ELIGIBLE");
    expect(evaluatePolicy(p, fam({ household: null })).verdict).toBe("NEEDS_CONFIRMATION");
    expect(extractConditions(pol({ target: "만 5세 이하 아동 (맞벌이 가정 우선 선정)" })).some((c) => c.kind === "HOUSEHOLD")).toBe(false);
  });
  it("임신 요건은 확인 질문으로", () => {
    const v = evaluatePolicy(pol({ target: "임신 중인 임산부" }), fam({ pregnant: null }));
    expect(v.verdict).toBe("NEEDS_CONFIRMATION");
  });
  it("거주 기간은 늘 확인 필요(앱이 모르는 정보)", () => {
    const v = evaluatePolicy(pol({ target: "관내 6개월 이상 거주한 만 5세 이하 아동의 부모" }), fam({ inServiceRegion: true }));
    expect(v.conditions.find((c) => c.kind === "RESIDENCE_DURATION")!.status).toBe("UNKNOWN");
    expect(v.verdict).toBe("NEEDS_CONFIRMATION");
  });
  it("출생 후 신청 기한이 지나면 불충족(경계 1개월은 확인 필요)", () => {
    const p = pol({ target: "출생아", howToApply: "출생일로부터 1년 이내 신청" });
    expect(evaluatePolicy(p, fam({ childMonths: [5] })).conditions.find((c) => c.kind === "APPLY_PERIOD")!.status).toBe("MET");
    expect(evaluatePolicy(p, fam({ childMonths: [13] })).conditions.find((c) => c.kind === "APPLY_PERIOD")!.status).toBe("UNKNOWN");
    const late = evaluatePolicy(p, fam({ childMonths: [30] }));
    expect(late.verdict).toBe("INELIGIBLE");
    expect(ineligibleReason(late)).toBe("AGE");
  });
});

describe("구비서류·신청 경로", () => {
  it("'구비서류:' 뒤 목록을 짧은 항목으로", () => {
    const d = extractDocs(pol({ howToApply: "주민센터 방문 신청\n구비서류: 신청서 1부, 가족관계증명서, 통장 사본\n※ 해당없음" }));
    expect(d).toEqual(["신청서 1부", "가족관계증명서", "통장 사본"]);
  });
  it("온라인·방문 구분", () => {
    expect(applyChannel(pol({ howToApply: "복지로 또는 행정복지센터 방문" })).note).toBe("온라인 또는 방문");
    expect(applyChannel(pol({ howToApply: "담당 부서 문의" })).note).toBe("담당 기관 문의");
  });
  it("조건을 하나도 못 읽으면 확인 필요 + noRules", () => {
    const v = evaluatePolicy(pol({ target: "지원이 필요한 가정" }), fam());
    expect(v).toMatchObject({ verdict: "NEEDS_CONFIRMATION", noRules: true });
  });
});
