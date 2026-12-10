// 맞춤형 혜택 판단 개선: 원문 지역·신청 기간·'확인 필요' 원인·가족 질문 모으기·목록=상세 일관성. 가상 데이터
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { evaluatePolicy, type FamilyContext, type PolicyText } from "@/eligibility/rules";
import { benefitDetail, buildBenefitIndex, listBenefits, saveBenefitProfile } from "@/lib/server/benefits";
import { regionDict } from "@/lib/server/regionDict";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { fresh } from "../helpers";

const fam = (o: Partial<FamilyContext> = {}): FamilyContext => ({ childMonths: [30], pregnant: false, household: [], income: "MEDIAN_76_100", inServiceRegion: null, regionCodes: ["11590"], today: "2026-12-10", ...o });
const pol = (o: Partial<PolicyText>): PolicyText => ({ name: "가상 지원", target: "", criteria: "", content: "", howToApply: "", ...o });

describe("원문 지역명 조건", () => {
  const dict = regionDict();
  it("'논산시에 주소를 둔' → 동작구 사는 가족은 불충족, 논산 사는 가족은 충족", () => {
    const p = pol({ target: "논산시에 주소를 두고 실제 거주 중인 12세 이하 아동" });
    const away = evaluatePolicy(p, fam(), dict);
    expect(away.conditions.find((c) => c.kind === "RESIDENCE_REGION")).toMatchObject({ status: "NOT_MET" });
    expect(away.verdict).toBe("INELIGIBLE");
    const here = evaluatePolicy(p, fam({ regionCodes: ["44230"] }), dict);
    expect(here.conditions.find((c) => c.kind === "RESIDENCE_REGION")!.status).toBe("MET");
  });
  it("여러 시도에 있는 이름(중구 등)은 지역 조건으로 읽지 않는다, 시도 이름은 읽는다", () => {
    expect(evaluatePolicy(pol({ target: "중구에 주민등록을 둔 영유아" }), fam(), dict).conditions.some((c) => c.kind === "RESIDENCE_REGION")).toBe(false);
    const seoul = evaluatePolicy(pol({ target: "서울특별시에 거주하는 만 5세 이하 아동" }), fam(), dict);
    expect(seoul.conditions.find((c) => c.kind === "RESIDENCE_REGION")).toMatchObject({ status: "MET", regions: ["11"] });
  });
  it("합쳐진 시도(전남광주)의 예전 이름도 같은 지역", () => {
    expect(evaluatePolicy(pol({ target: "광주광역시에 주소를 둔 영유아" }), fam({ regionCodes: ["12010"] }), dict).conditions.find((c) => c.kind === "RESIDENCE_REGION")!.status).toBe("MET");
  });
});

describe("신청 기간", () => {
  it("지났으면 불충족(PERIOD_CLOSED), 시작 전이면 확인 필요(TIMING), 출생일 범위는 신청 기간이 아니다", () => {
    const closed = evaluatePolicy(pol({ target: "만 5세 이하 아동", howToApply: "신청기간: 2026. 3. 1. ~ 2026. 4. 30. 주민센터 방문" }), fam());
    expect(closed.conditions.find((c) => c.kind === "APPLY_WINDOW")).toMatchObject({ status: "NOT_MET", from: "2026-03-01", to: "2026-04-30" });
    expect(closed.verdict).toBe("INELIGIBLE");
    const later = evaluatePolicy(pol({ target: "만 5세 이하 아동", howToApply: "접수 기간 2027.1.5.~1.31." }), fam());
    expect(later.conditions.find((c) => c.kind === "APPLY_WINDOW")).toMatchObject({ status: "UNKNOWN", cause: "TIMING", to: "2027-01-31" });
    expect(evaluatePolicy(pol({ target: "2026.1.1.~2026.6.30. 출생아" }), fam()).conditions.some((c) => c.kind === "APPLY_WINDOW")).toBe(false);
    expect(evaluatePolicy(pol({ target: "만 5세 이하", howToApply: "연중 상시 신청 (2026.1.1.~12.31. 예산 소진 시 마감)" }), fam()).conditions.some((c) => c.kind === "APPLY_WINDOW")).toBe(false);
  });
});

describe("'확인 필요' 원인 구분", () => {
  it("정보 부족(가족 정보) / 앱이 모으지 않는 정보 / 복합 조건 / 원문 해석 불가", () => {
    const info = evaluatePolicy(pol({ target: "만 8세 미만 아동", criteria: "기준 중위소득 150% 이하" }), fam({ income: "UNKNOWN" }));
    expect(info).toMatchObject({ verdict: "NEEDS_CONFIRMATION", checkCause: "INFO_MISSING", missingInfo: ["income"] });
    const notCollected = evaluatePolicy(pol({ target: "관내 6개월 이상 거주한 만 5세 이하 아동" }), fam());
    expect(notCollected.checkCause).toBe("NOT_COLLECTED");
    const complex = evaluatePolicy(pol({ target: "한부모, 다문화 가정 등의 만 12세 이하 아동" }), fam({ household: [] }));
    expect(complex.checkCause).toBe("COMPLEX");
    expect(evaluatePolicy(pol({ target: "지원이 필요한 가정" }), fam()).checkCause).toBe("UNPARSED");
    // 충족·불충족이면 원인 없음
    expect(evaluatePolicy(pol({ target: "만 5세 이하 아동" }), fam()).checkCause).toBeNull();
  });
});

describe("목록: 지역 먼저·불충족 분리·가족 질문 모으기·목록=상세", () => {
  const DONG = "1159051000";
  const base = { agency: "가상 기관", audience: "PARENT", field: "보육·교육", regionCodes: [] as string[], variants: [], ageMinMonths: null, ageMaxMonths: null, householdTags: [], incomeBrackets: [], citation: { sourceUrl: "https://www.gov.kr/x", lastModYmd: "20261201" }, onlineUrl: null, collectedAt: "2026-12-01T00:00:00Z", content: "가상 지원 내용", howToApply: "" };
  beforeAll(() => {
    process.env.CAREOS_VAULT_KEY = btoa(String.fromCharCode(...globalThis.crypto.getRandomValues(new Uint8Array(32))));
  });
  afterAll(() => {
    delete process.env.CAREOS_VAULT_KEY;
  });
  beforeEach(async () => {
    fresh();
    await signup("parent-a", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 30 }], interestDongs: [DONG] });
    const put = (id: string, o: Record<string, unknown>) => store().set("services", id, { ...base, source: "GOV24", serviceId: id.slice(6), ...o });
    await put("GOV24_A", { name: "가상 아동 돌봄 지원", target: "만 5세 이하 아동" });
    await put("GOV24_B", { name: "가상 아동 수당", target: "만 8세 미만 아동", criteria: "기준 중위소득 150% 이하 가구" });
    await put("GOV24_C", { name: "가상 영아 양육 지원", target: "기준 중위소득 100% 이하 가구의 만 5세 이하 아동" });
    await put("GOV24_D", { name: "가상 논산 아이 돌봄", target: "논산시에 주소를 두고 실제 거주 중인 12세 이하 아동" });
    await put("GOV24_E", { name: "가상 영아 수당", target: "만 2세 미만 영아" });
    // 다른 지역 사업이지만 같은 이름의 지역 변형에 우리 구(동작구)가 있다 (운영에서 목록·상세가 갈렸던 경우)
    await put("GOV24_F", {
      name: "가상 교통약자 지원",
      target: "해당 구에 주민등록을 두고 거주하는 만 5세 이하 아동",
      regionCodes: ["28125"],
      variants: [{ serviceId: "F2", regionCodes: ["11590"], regionLabel: "동작구", content: "가상" }],
    });
    await buildBenefitIndex(new Date("2026-12-10T00:00:00Z"));
  });

  it("원문 조건 불충족(나이·원문 지역)은 목록에서 빠지고 따로, 소득 모르면 한 번에 묻는다", async () => {
    const r = await listBenefits("parent-a", new Date("2026-12-10T03:00:00Z"));
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();
    expect(ids(r.items)).toEqual(["GOV24_A", "GOV24_B", "GOV24_C", "GOV24_F"]);
    expect(ids(r.notMatched!)).toEqual(["GOV24_D", "GOV24_E"]);
    expect(r.items.find((i) => i.id === "GOV24_A")!.status).toBe("ELIGIBLE");
    expect(r.items.find((i) => i.id === "GOV24_B")).toMatchObject({ status: "CHECK", checkCause: "INFO_MISSING", missingInfo: ["income"] });
    expect(r.familyQuestions).toEqual([{ field: "income", count: 2 }]);
    expect(r.counts).toMatchObject({ check: 2, notMatched: 2 });
  });

  it("소득 구간을 한 번 알려 주면 여러 혜택이 함께 판정된다", async () => {
    await saveBenefitProfile("parent-a", { income: "MEDIAN_101_200", household: [] });
    const r = await listBenefits("parent-a", new Date("2026-12-10T03:00:00Z"));
    expect(r.items.find((i) => i.id === "GOV24_B")!.status).toBe("CHECK"); // 101~200% 는 150% 기준에 걸침 → 기관 확인
    expect(r.items.find((i) => i.id === "GOV24_B")!.checkCause).toBe("NOT_COLLECTED");
    expect(r.notMatched!.map((i) => i.id)).toContain("GOV24_C"); // 100% 이하 기준 → 불충족
    expect(r.familyQuestions).toEqual([]);
  });

  it("목록과 상세의 판정이 같다 (같은 규칙·같은 가족 정보)", async () => {
    const now = new Date("2026-12-10T03:00:00Z");
    const r = await listBenefits("parent-a", now);
    const map = { ELIGIBLE: "ELIGIBLE", CHECK: "NEEDS_CONFIRMATION", INELIGIBLE: "INELIGIBLE" } as const;
    for (const i of [...r.items, ...r.notMatched!]) {
      const d = await benefitDetail("parent-a", i.id, now);
      expect(d.eligibility?.verdict, i.id).toBe(map[i.status]);
      expect(d.status).toBe(i.status);
    }
  });
});

describe("한 번 묻는 가족 사실(어린이집 이용·고용보험·아이 국적) + 실데이터 오판 수정", () => {
  const dict = regionDict();
  // 실데이터 문장 (가정양육수당·시간제보육·부모급여·아동수당)
  const homeCare = pol({ name: "가정양육수당 지원", target: "○ 어린이집, 유치원(특수학교 포함), 종일제 아이돌봄서비스 등을 이용하지 않는 취학 전 24개월~86개월 미만 가정양육 영유아" });
  const parentPay = pol({ name: "부모급여 지원", target: "2세 미만의 아동(0~23개월)에게 지원합니다.※ 2세부터는 가정양육수당을 지원합니다.", criteria: "별도의 소득인정액 기준 없음\n - 「국적법」에 따른 복수국적자 포함\n - 「난민법」에 따른 난민인정자 포함(난민인정 신청에 대한 심사 진행 중인 경우 등은 제외)" });
  const childAllowance = pol({ name: "아동수당 지급", target: "만 9세미만 아동에게 지급합니다.", criteria: "대한민국 국적을 보유한 아동에게 지급합니다.\n「국적법」에 따른 복수국적자 포함\n* 단, 난민인정 신청에 대한 심사진행 중인 경우 등은 제외\n「재한외국인처우기본법」에 따른 특별기여자" });

  it("어린이집 이용 여부를 모르면 INFO_MISSING(childcare), 답하면 판정", () => {
    const v = evaluatePolicy(homeCare, fam(), dict);
    expect(v.checkCause).toBe("INFO_MISSING");
    expect(v.missingInfo).toContain("childcare");
    expect(evaluatePolicy(homeCare, fam({ childcare: true }), dict).verdict).toBe("INELIGIBLE");
    expect(evaluatePolicy(homeCare, fam({ childcare: false }), dict).conditions.find((c) => c.kind === "CHILDCARE")!.status).toBe("MET");
  });
  it("'가정양육수당' 단어는 어린이집 미이용 조건이 아니다 (부모급여 오판 수정)", () => {
    expect(evaluatePolicy(parentPay, fam(), dict).conditions.some((c) => c.kind === "CHILDCARE")).toBe(false);
  });
  it("다른 주제의 '제외' 문장 때문에 나이 불충족을 흐리지 않는다: 30개월 → 부모급여(0~23개월) 불충족", () => {
    const v = evaluatePolicy(parentPay, fam(), dict);
    expect(v.conditions.find((c) => c.kind === "AGE")).toMatchObject({ status: "NOT_MET" });
    expect(v.verdict).toBe("INELIGIBLE");
    // 나이와 관련된 예외가 있으면 여전히 단정하지 않는다
    const withAgeException = pol({ target: "만 5세 이하 아동. 단, 장애아동은 만 12세까지" });
    expect(evaluatePolicy(withAgeException, fam({ childMonths: [80] }), dict).verdict).toBe("NEEDS_CONFIRMATION");
  });
  it("'기준 없음'·'…포함' 줄은 요건이 아니고, 국적 요건은 '아이 국적' 질문 하나로 (외국인 특례가 있으면 국적 아님 ≠ 불충족)", () => {
    expect(evaluatePolicy(parentPay, fam({ childMonths: [10] }), dict).uncovered).toEqual([]);
    const unknown = evaluatePolicy(childAllowance, fam(), dict);
    expect(unknown.missingInfo).toContain("citizen");
    expect(unknown.uncovered).toEqual([]);
    expect(evaluatePolicy(childAllowance, fam({ citizen: true }), dict).verdict).toBe("ELIGIBLE");
    expect(evaluatePolicy(childAllowance, fam({ citizen: false }), dict).verdict).toBe("NEEDS_CONFIRMATION");
  });
  it("대상 무리가 여러 줄로 나열되면(유공자·장애인·수급자…) 한 줄만 보고 불충족 단정 안 함, 같은 무리 설명 줄은 그대로", () => {
    const energy = pol({ target: "○ 독립유공자 예우에 관한 법률에 의한 독립유공자\n○ 장애의 정도가 심한 장애인\n○ 한부모가족 지원법에 따른 한부모가족 가구" });
    expect(evaluatePolicy(energy, fam(), dict).verdict).not.toBe("INELIGIBLE");
    const speech = pol({ target: "○ 장애 부모의 12세 미만 비장애아동 가구\n - 장애 부모 : 한쪽 부모가 시각, 청각 등록 장애인" });
    expect(evaluatePolicy(speech, fam(), dict).verdict).toBe("INELIGIBLE");
  });
  it("동반 아이 나이·전 국민 대상 문장은 나이 불충족 근거가 아니다", () => {
    expect(evaluatePolicy(pol({ target: "만 10세 이상 남자아동을 동반하여 보호시설 입소가 곤란한 자" }), fam(), dict).conditions.some((c) => c.kind === "AGE")).toBe(false);
    expect(evaluatePolicy(pol({ target: "○ 만3~5세유아와 학부모, 20~30대 청년 1인가구 및 전 국민" }), fam(), dict).verdict).not.toBe("INELIGIBLE");
  });
  it("전국 사업의 '거주불명자 포함' 문장은 지역 거주 요건이 아니다", () => {
    const v = evaluatePolicy(pol({ target: "만 9세미만 아동", criteria: "「주민등록법」에 따른 거주불명자 포함" }), fam(), dict);
    expect(v.conditions.some((c) => c.kind === "RESIDENCE_LOCAL" && c.status !== "MET")).toBe(false);
  });
});

describe("1회성 답은 요청 헤더로만 (주소·저장 없음)", () => {
  it("헤더 왕복, 이상한 값은 무시", async () => {
    const { onceAnswersDecode, onceAnswersHeaders, ONCE_HEADER } = await import("@/lib/benefits");
    expect(onceAnswersHeaders({ childcare: true, insured: false })).toEqual({ [ONCE_HEADER]: "childcare=1&insured=0" });
    expect(onceAnswersDecode("childcare=1&insured=0&citizen=yes")).toEqual({ childcare: true, insured: false });
    expect(onceAnswersDecode(null)).toEqual({});
    expect(onceAnswersHeaders({})).toEqual({});
  });
  it("답을 주면 판정에 쓰고, 어디에도 저장하지 않는다", async () => {
    const now = new Date("2026-12-10T03:00:00Z");
    const before = JSON.stringify(await store().list("benefit_profiles"));
    await listBenefits("parent-a", now, { childcare: true, insured: true, citizen: true });
    expect(JSON.stringify(await store().list("benefit_profiles"))).toBe(before);
  });
});
