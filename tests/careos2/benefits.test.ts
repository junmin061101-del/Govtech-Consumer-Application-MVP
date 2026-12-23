// 혜택 탭: 가상 회원·가상 사업으로만 검사한다 (실제 개인정보 없음)
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { validateBenefitProfile, type BenefitProfile } from "@/lib/benefits";
import { buildBenefitIndex, classify, dedupe, effectiveHousehold, effectiveIncome, isForYoungFamilies, rank, type IndexItem, type MatchContext } from "@/lib/server/benefits";
import { memoryCache } from "@/sources/bokjiro";
import { syncServices } from "@/lib/server/services";
import { store } from "@/lib/server/store";
import { signup, withdraw } from "@/lib/server/users";
import * as benefitsRoute from "@/server/api/benefits/route";
import * as benefitById from "@/server/api/benefits/[id]/route";
import * as profileRoute from "@/server/api/me/benefit-profile/route";
import { fresh, params, req } from "../helpers";

const DONG = "1159051000"; // 서울 동작구 (관심 동네)
const join = (uid: string, months: number[]) =>
  signup(uid, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: months.map((m) => ({ months: m })), interestDongs: [DONG] });

const item = (over: Partial<IndexItem>): IndexItem => ({
  id: "GOV24_X",
  source: "GOV24",
  name: "가상 양육 지원",
  agency: "가상 기관",
  summary: "가상 요약",
  field: "보육·교육",
  regionCodes: [],
  variantRegions: [],
  ageMin: null,
  ageMax: null,
  householdTags: [],
  incomeBrackets: [],
  asOf: "20261201",
  registeredYmd: "",
  firstSeenAt: "2026-12-08T00:00:00.000Z",
  ...over,
});
const ctx = (p: Partial<BenefitProfile> = {}, over: Partial<MatchContext> = {}): MatchContext => ({
  regionCodes: ["11590"],
  childMonths: [30],
  profile: { ...validateBenefitProfile({}), ...p },
  now: new Date("2026-12-08T12:00:00Z"),
  firstSyncAt: "2026-12-08T00:00:00.000Z",
  ...over,
});

describe("혜택 1차 판정 (가상 데이터)", () => {
  it("영유아 가정 관련 사업만 남긴다 (대학 장학금 등 제외)", () => {
    expect(isForYoungFamilies({ name: "가정양육수당", target: "86개월 미만 아동", field: "보육·교육" })).toBe(true);
    expect(isForYoungFamilies({ name: "대학생 장학금 지원", target: "대학 재학생", field: "보육·교육" })).toBe(false);
    expect(isForYoungFamilies({ name: "청년 월세 지원", target: "청년", field: "주거·자립" })).toBe(false);
    expect(isForYoungFamilies({ name: "직장어린이집 설치 지원", target: "사업주", field: "보육·교육" })).toBe(false);
  });

  it("지역: 전국 또는 내 시군구(지역 변형 포함)만", () => {
    expect(classify(item({}), ctx())).toMatchObject({ status: "ELIGIBLE", local: false });
    expect(classify(item({ regionCodes: ["11590"] }), ctx())).toMatchObject({ local: true });
    expect(classify(item({ regionCodes: ["26110"] }), ctx())).toBeNull();
    expect(classify(item({ regionCodes: ["26110"], variantRegions: ["11590"] }), ctx())).toMatchObject({ local: true, scope: "SIGUNGU" });
    const seoulWide = Array.from({ length: 25 }, (_, i) => String(11110 + i * 20));
    expect(classify(item({ regionCodes: [...seoulWide, "11590"] }), ctx())).toMatchObject({ scope: "SIDO" });
    expect(classify(item({}), ctx())).toMatchObject({ scope: "NATIONAL" });
  });

  it("정렬: 신청 가능 > 혜택성 이름 > 우리 동네, 견학·행사는 뒤로 · 초등 사업은 학령기 아이가 있을 때만", () => {
    const list = [
      classify(item({ id: "a", name: "가상 태양광 견학", regionCodes: ["11590"] }), ctx())!,
      classify(item({ id: "b", name: "가상 양육수당" }), ctx())!,
      classify(item({ id: "c", name: "가상 동네 돌봄 지원", regionCodes: ["11590"] }), ctx())!,
    ];
    expect(rank(list).map((x) => x.id)).toEqual(["c", "b", "a"]);
    expect(classify(item({ name: "가상 초등 돌봄교실" }), ctx())).toBeNull();
    expect(classify(item({ name: "가상 초등 돌봄교실" }), ctx({}, { childMonths: [80] }))).not.toBeNull();
  });

  it("연령이 만 18세 이상으로 적힌 출산·육아 사업은 부모 나이다: 아이 나이로 빼지 않는다 (첫만남이용권·출산축하금)", () => {
    const adult = { ageMin: 216, ageMax: 539 };
    const baby = ctx({}, { childMonths: [5] });
    expect(classify(item({ ...adult, name: "첫만남이용권 지원", field: "임신·출산" }), baby)).not.toBeNull();
    expect(classify(item({ ...adult, name: "가상 육아휴직급여" }), baby)).not.toBeNull();
    expect(classify(item({ ...adult, name: "첫만남이용권 지원", field: "임신·출산" }), ctx({ pregnant: false }, { childMonths: [40] }))).toBeNull(); // 24개월이 지난 아이뿐이면 출산 사업은 뺀다
    for (const name of ["가상 직업훈련 지원", "다자녀(세 자녀 이상) 국가장학금"]) expect(classify(item({ ...adult, name }), baby), name).toBeNull();
  });

  it("정렬: 국적만 확인하면 되는 보편 혜택은 앞으로, 해당 가구인지 모르는 사업은 뒤로", () => {
    const rules = { conds: [{ kind: "CITIZEN", label: "대한민국 국적", evidence: "대한민국 국적 아동", strict: false, expect: true }], docs: [], uncovered: [], channel: { online: true, visit: true, note: "" } } as unknown as IndexItem["rules"];
    const list = [
      classify(item({ id: "foster", name: "가정위탁 아동양육보조금 지원" }), ctx())!,
      classify(item({ id: "local", name: "가상 결식아동 급식지원", regionCodes: ["11590"] }), ctx({ household: null }))!,
      classify(item({ id: "universal", name: "부모급여 지원", rules }), ctx())!,
    ];
    expect(list.find((x) => x.id === "universal")).toMatchObject({ status: "CHECK", checks: ["대한민국 국적"] });
    expect(rank(list)[0].id).toBe("universal");
  });

  it("연령: 아이 개월 수가 범위 밖이면 제외", () => {
    expect(classify(item({ ageMin: 0, ageMax: 23 }), ctx())).toBeNull();
    expect(classify(item({ ageMin: 24, ageMax: 71 }), ctx())).toMatchObject({ status: "ELIGIBLE" });
    expect(classify(item({ ageMin: 0, ageMax: 11 }), ctx({ pregnant: true }))).toMatchObject({ status: "ELIGIBLE" });
  });

  it("가구·소득 조건: 답하지 않았으면 '확인 필요', 답했는데 안 맞으면 제외", () => {
    const multi = item({ householdTags: ["MULTI_CHILD"] });
    expect(classify(multi, ctx())).toMatchObject({ status: "CHECK", checks: ["가구 상황"] });
    expect(classify(multi, ctx({ household: [] }))).toBeNull();
    expect(classify(multi, ctx({ household: ["MULTI_CHILD"] }))).toMatchObject({ status: "ELIGIBLE" });
    const low = item({ incomeBrackets: ["MEDIAN_0_50"] });
    expect(classify(low, ctx())).toMatchObject({ status: "CHECK", checks: ["소득 구간"] });
    expect(classify(low, ctx({ income: "MEDIAN_101_200" }))).toBeNull();
    expect(classify(low, ctx({ household: ["LOW_INCOME"] }))).toMatchObject({ status: "ELIGIBLE" });
  });

  it("임신·출산 사업: 임신 중이거나 24개월 이하 아이가 있을 때만", () => {
    const birth = item({ name: "가상 출산 지원금", field: "임신·출산" });
    expect(classify(birth, ctx())).toBeNull();
    expect(classify(birth, ctx({ pregnant: true }))).toMatchObject({ status: "ELIGIBLE" });
    expect(classify(birth, ctx({}, { childMonths: [10] }))).toMatchObject({ status: "ELIGIBLE" });
  });

  it("신규: 등록 60일 이내, 또는 첫 수집 다음 날 이후 처음 본 사업", () => {
    expect(classify(item({ registeredYmd: "20261101" }), ctx())?.isNew).toBe(true);
    expect(classify(item({ registeredYmd: "20250101" }), ctx())?.isNew).toBe(false);
    expect(classify(item({ firstSeenAt: "2026-12-08T01:00:00.000Z" }), ctx())?.isNew).toBe(false); // 첫 수집 날
    expect(classify(item({ firstSeenAt: "2026-12-20T00:00:00.000Z" }), ctx({}, { now: new Date("2026-12-21T00:00:00Z") }))?.isNew).toBe(true);
  });

  it("원천이 달라도 같은 사업은 하나만 (보조금24 우선)", () => {
    const a = classify(item({ id: "BOKJIRO_CENTRAL_1", source: "BOKJIRO_CENTRAL", name: "가정양육수당 지원사업" }), ctx())!;
    const b = classify(item({ id: "GOV24_1", name: "가정양육수당 지원" }), ctx())!;
    const c = classify(item({ id: "GOV24_2", name: "아동수당 지급" }), ctx())!;
    expect(dedupe(rank([a, b, c])).map((x) => x.id)).not.toContain("BOKJIRO_CENTRAL_1");
    expect(dedupe(rank([a, b, c]))).toHaveLength(2);
    const d1 = classify(item({ id: "GOV24_3", name: "그 밖의 연장형 보육료 지원" }), ctx())!;
    const d2 = classify(item({ id: "GOV24_4", name: "그 밖의 연장형 보육료 등 지원" }), ctx())!;
    expect(dedupe([d1, d2])).toHaveLength(1);
  });

  it("보조금24 조건 읽기: 소득 5구간 전부 = 조건 없음, 특수 가구 유형이 많으면 보편 사업 (실데이터: 영유아보육료·부모급여)", () => {
    expect(effectiveIncome(["MEDIAN_0_50", "MEDIAN_51_75", "MEDIAN_76_100", "MEDIAN_101_200", "MEDIAN_200_UP"])).toEqual([]);
    expect(effectiveIncome(["MEDIAN_0_50"])).toEqual(["MEDIAN_0_50"]);
    // 영유아보육료 지원(GOV24) 실제 표시
    expect(effectiveHousehold(["MULTICULTURAL", "NORTH_DEFECTOR", "SINGLE_PARENT", "ONE_PERSON", "MULTI_CHILD", "HOMELESS", "NEW_RESIDENT", "EXTENDED_FAMILY"])).toEqual([]);
    expect(effectiveHousehold(["WORKER"])).toEqual([]);
    expect(effectiveHousehold(["SINGLE_PARENT"])).toEqual(["SINGLE_PARENT"]);
  });

  it("이름에 대상 가구가 드러나면 그 상황을 골랐을 때만, 위탁·보호 아동 사업은 늘 '확인 필요'", () => {
    const meal = item({ name: "가상 결식아동 급식지원" });
    expect(classify(meal, ctx())).toMatchObject({ status: "CHECK", checks: ["대상 가구"] });
    expect(classify(meal, ctx({ household: ["DUAL_INCOME"] }))).toBeNull();
    expect(classify(meal, ctx({ household: ["LOW_INCOME"] }))).toMatchObject({ status: "ELIGIBLE" });
    expect(classify(item({ name: "가상 가정위탁 아동양육보조금" }), ctx({ household: [] }))).toMatchObject({ status: "CHECK", checks: ["대상 조건"] });
  });

  it("선택 정보 검증: 모르는 값은 버린다", () => {
    expect(validateBenefitProfile({ regionCode: "abc", pregnant: "yes", household: ["MULTI_CHILD", "HACK"], income: "RICH" })).toEqual({
      regionCode: null,
      pregnant: null,
      household: ["MULTI_CHILD"],
      income: "UNKNOWN",
    });
  });
});

describe("혜택 API (가상 회원 · 볼트 암호화)", () => {
  const gov = JSON.parse(readFileSync("tests/fixtures/careos2/gov24-sample.json", "utf8"));
  const fx = (f: string) => readFileSync(`tests/fixtures/careos2/${f}`, "utf8");
  const fakeFetch = (async (url: string) => {
    if (url.includes("odcloud")) {
      const ep = url.includes("serviceDetail") ? "serviceDetail" : url.includes("supportConditions") ? "supportConditions" : "serviceList";
      return new Response(JSON.stringify({ totalCount: gov[ep].length, data: gov[ep] }));
    }
    if (url.includes("NationalWelfarelist")) return new Response(fx("bokjiro-central-list.xml"));
    if (url.includes("NationalWelfaredetailed")) return new Response(fx("bokjiro-central-detail.xml"));
    if (url.includes("LcgvWelfarelist")) return new Response(fx("bokjiro-local-list.xml"));
    return new Response(fx("bokjiro-local-detail.xml"));
  }) as unknown as typeof fetch;

  beforeAll(() => {
    process.env.CAREOS_VAULT_KEY = btoa(String.fromCharCode(...globalThis.crypto.getRandomValues(new Uint8Array(32))));
    process.env.DATA_GO_KR_SERVICE_KEY = "test-key";
  });
  afterAll(() => {
    delete process.env.CAREOS_VAULT_KEY;
    delete process.env.DATA_GO_KR_SERVICE_KEY;
  });
  beforeEach(async () => {
    fresh();
    await syncServices(new Date("2026-12-08T20:00:00Z"), { fetch: fakeFetch, cache: memoryCache() });
    await buildBenefitIndex(new Date("2026-12-08T20:00:00Z"));
    await join("parent-a", [30]);
  });

  it("목록: 회원만, 상단 3카드 숫자와 목록이 맞는다", async () => {
    expect((await benefitsRoute.GET(req("/api/benefits"))).status).toBe(401);
    const r = await (await benefitsRoute.GET(req("/api/benefits", { uid: "parent-a" }))).json();
    expect(r.used).toEqual({ regionCodes: ["11590"], childMonths: [30] });
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.counts.eligible + r.counts.check).toBe(r.items.length);
    expect(r.items.every((i: { name: string }) => !/대학생|청년/.test(i.name))).toBe(true);
  });

  it("선택 정보는 암호문으로만 저장되고, 답하면 '확인 필요'가 줄어든다 · 지우기 · 탈퇴 시 삭제", async () => {
    const before = await (await benefitsRoute.GET(req("/api/benefits", { uid: "parent-a" }))).json();
    const put = await profileRoute.PUT(req("/api/me/benefit-profile", { uid: "parent-a", method: "PUT", json: { household: [], income: "MEDIAN_76_100", pregnant: false } }));
    expect(put.status).toBe(200);
    const raw = await store().get<Record<string, unknown>>("benefit_profiles", "parent-a");
    expect(JSON.stringify(raw)).not.toMatch(/MEDIAN_76_100|household|pregnant/);
    expect(raw).toMatchObject({ enc: { alg: "AES-256-GCM" } });
    const back = await (await profileRoute.GET(req("/api/me/benefit-profile", { uid: "parent-a" }))).json();
    expect(back.profile).toMatchObject({ household: [], income: "MEDIAN_76_100", pregnant: false });
    const after = await (await benefitsRoute.GET(req("/api/benefits", { uid: "parent-a" }))).json();
    expect(after.counts.check).toBeLessThanOrEqual(before.counts.check);
    expect(after.items.every((i: { checks: string[] }) => !i.checks.includes("소득 구간") && !i.checks.includes("가구 상황"))).toBe(true);

    expect((await profileRoute.DELETE(req("/api/me/benefit-profile", { uid: "parent-a", method: "DELETE" }))).status).toBe(200);
    expect(await store().get("benefit_profiles", "parent-a")).toBeNull();

    await profileRoute.PUT(req("/api/me/benefit-profile", { uid: "parent-a", method: "PUT", json: { income: "MEDIAN_0_50" } }));
    await withdraw("parent-a");
    expect(await store().get("benefit_profiles", "parent-a")).toBeNull();
    expect(await store().get("vault_keys", "users:parent-a")).toBeNull();
  });

  it("상세: 원문 출처·최종 판정 안내, 잘못된 ID 거부", async () => {
    const list = await (await benefitsRoute.GET(req("/api/benefits", { uid: "parent-a" }))).json();
    const id = list.items[0].id;
    const d = await (await benefitById.GET(req(`/api/benefits/${id}`, { uid: "parent-a" }), params(id))).json();
    expect(d.benefit).toMatchObject({ id, notice: "최종 자격은 담당 기관 판정입니다." });
    expect(d.benefit.sourceUrl).toMatch(/^https?:\/\//);
    expect((await benefitById.GET(req("/api/benefits/x", { uid: "parent-a" }), params("../users"))).status).toBe(400);
  });
});

describe("지도·혜택 → AI 상담 핸드오프 주소", () => {
  it("대상 종류·ID·행동·이름만 싣고, 형식이 틀리면 무시한다", async () => {
    const { agentHref, readAgentTopic } = await import("@/lib/benefits");
    const href = agentHref({ targetType: "facility", targetId: "11590000001", name: "가상 해님 어린이집", action: "apply" });
    expect(href).toMatch(/^\/agent\?targetType=facility&targetId=11590000001&action=apply&name=/);
    expect(readAgentTopic(href.split("?")[1])).toEqual({ targetType: "facility", targetId: "11590000001", action: "apply", name: "가상 해님 어린이집" });
    expect(readAgentTopic("targetType=user&targetId=x&action=apply")).toBeNull();
    expect(readAgentTopic("targetType=benefit&targetId=../x&action=apply")).toBeNull();
    // 이름의 대괄호·줄바꿈은 지운다 (숨김 문맥 줄을 깨지 않게)
    expect(readAgentTopic("targetType=benefit&targetId=GOV24_1&action=check&name=" + encodeURIComponent("가상]\n[오늘"))!.name).not.toMatch(/[\[\]\n]/);
  });
});
