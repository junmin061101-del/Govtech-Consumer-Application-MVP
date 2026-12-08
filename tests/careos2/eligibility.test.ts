import { describe, expect, it } from "vitest";
import { buildPrompt, FINAL_NOTICE, finalize, step1, step2, type CandidateService, type FamilyProfile } from "@/eligibility";

const NOW = new Date("2026-12-08T03:00:00Z");
const svc = (over: Partial<CandidateService> = {}): CandidateService => ({
  serviceId: "S1",
  name: "아이돌봄서비스 본인부담금 지원",
  agency: "경상북도",
  audience: "PARENT",
  regionCodes: [],
  ageMinMonths: null,
  ageMaxMonths: null,
  householdTags: [],
  incomeBrackets: [],
  target: "도내 거주 아이돌봄서비스 이용 가구",
  criteria: "해당 없음",
  content: "중위 75% 이하 전액, 초과 90%",
  howToApply: "신분증·신청서·양육공백입증서류·통장사본 지참 후 방문",
  citation: { source: "GOV24", serviceId: "S1", lastModYmd: "20261201", sourceUrl: "https://www.gov.kr/x" },
  ...over,
});
const profile: FamilyProfile = { regionCode: "11590", childBirthYm: "2024-06", household: ["DUAL_INCOME"], incomeBracket: "UNKNOWN" };

describe("eligibility", () => {
  it("Step 1: 지역·연령·가구·소득 태그 컷, 기관 대상 제외, 소득 '모름'이면 소득 필터 미적용", () => {
    const list = [
      svc({ serviceId: "ok" }),
      svc({ serviceId: "other-region", regionCodes: ["47170"] }),
      svc({ serviceId: "too-old", ageMinMonths: 72, ageMaxMonths: 107 }),
      svc({ serviceId: "provider", audience: "PROVIDER" }),
      svc({ serviceId: "single-parent-only", householdTags: ["SINGLE_PARENT"] }),
      svc({ serviceId: "low-income", incomeBrackets: ["MEDIAN_0_50"] }),
    ];
    expect(step1(list, profile, NOW).candidates.map((s) => s.serviceId)).toEqual(["ok", "low-income"]);
    expect(step1(list, { ...profile, incomeBracket: "MEDIAN_101_200" }, NOW).candidates.map((s) => s.serviceId)).toEqual(["ok"]);
  });

  it("Step 1: 30건 초과면 30건으로 자르고, 그래도 많으면 '더 좁히기' 질문 1개", () => {
    const many = Array.from({ length: 60 }, (_, i) => svc({ serviceId: `S${i}`, regionCodes: ["11590"] }));
    const r = step1(many, profile, NOW);
    expect(r.candidates).toHaveLength(30);
    expect(r.narrowing?.options.length).toBeGreaterThan(1);
  });

  it("Step 2: 인용이 원문에 없으면 NEEDS_CONFIRMATION 으로 강등, 질문 최대 2개, citation 은 DB 에서", () => {
    const s = svc();
    const raw = {
      results: [
        {
          serviceId: "S1",
          verdict: "ELIGIBLE",
          reason: "소득 기준 충족",
          evidenceQuote: "소득 기준 없음", // 원문에 없는 문장
          unknownConditions: [
            { question: "경상북도에 거주 중이신가요?", answerType: "YES_NO" },
            { question: "q2", answerType: "YES_NO" },
            { question: "q3", answerType: "YES_NO" },
          ],
          requiredDocs: ["신분증", "신청서", "양육공백입증서류", "통장사본"],
          applyChannel: { type: "VISIT", url: null, note: "읍면동 방문" },
        },
      ],
    };
    const [r] = finalize(raw, [s], NOW);
    expect(r).toMatchObject({ verdict: "NEEDS_CONFIRMATION", downgraded: true, evidenceQuote: "", blocked: false, stale: false, notice: FINAL_NOTICE });
    expect(r.unknownConditions).toHaveLength(2);
    expect(r.requiredDocs).toEqual(["신분증", "신청서", "양육공백입증서류", "통장사본"]);
    expect(r.citation).toEqual(s.citation);
  });

  it("Step 2: 원문 그대로 인용하면 판정 유지, citation 없으면 막고, 90일 지나면 오래됨", () => {
    const quoteOk = { serviceId: "S1", verdict: "ELIGIBLE", reason: "r", evidenceQuote: "중위 75% 이하 전액", applyChannel: { type: "VISIT", url: null, note: "" } };
    expect(finalize({ results: [quoteOk] }, [svc()], NOW)[0]).toMatchObject({ verdict: "ELIGIBLE", downgraded: false });
    expect(finalize({ results: [quoteOk] }, [svc({ citation: null })], NOW)[0]).toMatchObject({ verdict: "NEEDS_CONFIRMATION", blocked: true });
    const old = svc({ citation: { source: "GOV24", serviceId: "S1", lastModYmd: "20260801", sourceUrl: "u" } });
    expect(finalize({ results: [quoteOk] }, [old], NOW)[0].stale).toBe(true);
  });

  it("Step 2: LLM 실패·깨진 응답·모르는 serviceId → 모두 NEEDS_CONFIRMATION, 프롬프트에 개인 식별 정보 없음", async () => {
    const r = await step2([svc()], profile, async () => {
      throw new Error("timeout");
    }, NOW);
    expect(r[0].verdict).toBe("NEEDS_CONFIRMATION");
    expect(finalize({ results: [{ serviceId: "ZZZ", verdict: "ELIGIBLE" }] }, [svc()], NOW)[0].verdict).toBe("NEEDS_CONFIRMATION");
    const prompt = buildPrompt([svc()], profile, NOW);
    expect(prompt).toContain('"아이_개월수":30');
    expect(prompt).not.toMatch(/childBirthYm|2024-06/);
  });
});
