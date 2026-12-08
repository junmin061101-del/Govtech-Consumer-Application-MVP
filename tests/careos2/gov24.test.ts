import { describe, expect, it } from "vitest";
import { baseNameKey, classifyAudience, collectAll, conditionsToTags, forParents, localVariant, normalize } from "@/sources/gov24";

const row = (over: Record<string, string>) => ({
  서비스ID: "X",
  서비스명: "테스트",
  서비스분야: "보육·교육",
  소관기관명: "보건복지부",
  소관기관유형: "중앙행정기관",
  사용자구분: "개인",
  지원대상: "만 0~5세 아동을 양육하는 가구",
  선정기준: "해당 없음",
  지원내용: "",
  신청방법: "",
  수정일시: "20261201000000",
  ...over,
});

describe("sources/gov24 (보조금24)", () => {
  it("cond 필터를 믿지 않고 perPage=1000 으로 11쪽 전량 수집", async () => {
    const total = 10892;
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      const page = Number(new URL(u).searchParams.get("page"));
      const n = Math.max(0, Math.min(1000, total - (page - 1) * 1000));
      return new Response(JSON.stringify({ totalCount: total, data: Array.from({ length: n }, (_, i) => row({ 서비스ID: `${page}-${i}` })) }));
    }) as unknown as typeof fetch;
    const r = await collectAll("k", "list", f);
    expect(r.rows).toHaveLength(total);
    expect(r.pages).toBe(11);
    expect(urls.every((u) => u.includes("perPage=1000") && !u.includes("cond"))).toBe(true);
  });

  it("아이돌봄 본인부담금 지자체 변형 20건 → 상위 1건 + 지역 변형 배지", () => {
    const local = Array.from({ length: 19 }, (_, i) =>
      row({ 서비스ID: `L${i}`, 서비스명: `${["경상북도", "곡성군", "단양군", "서울특별시 동작구"][i % 4]} 아이돌봄서비스 본인부담금 지원`, 소관기관명: i % 4 === 3 ? "서울특별시 동작구" : "경상북도 곡성군", 소관기관유형: "지방자치단체", 서비스분야: "보호·돌봄", 지원내용: `지원 ${i}` }),
    );
    const national = row({ 서비스ID: "N1", 서비스명: "아이돌봄서비스 본인부담금 지원", 서비스분야: "보호·돌봄" });
    const out = normalize([...local, national], { sigunguByName: { "서울특별시 동작구": "11590", 동작구: "11590" } });
    expect(out).toHaveLength(1);
    expect(out[0].serviceId).toBe("N1");
    expect(out[0].variants).toHaveLength(19);
    expect(localVariant(out[0], "11590")?.regionCodes).toEqual(["11590"]);
    expect(baseNameKey("경상북도 아이돌봄서비스 본인부담금 지원(2026)")).toBe(baseNameKey("아이돌봄서비스 본인부담금 지원"));
  });

  it("기관 대상(PROVIDER) 사업은 부모 목록에서 뺀다", () => {
    const rows = [
      row({ 서비스ID: "P1", 서비스명: "어린이집 시설개선공사 지원", 사용자구분: "법인/시설/단체", 지원대상: "국공립 어린이집" }),
      row({ 서비스ID: "P2", 서비스명: "취사원 인건비 지원", 사용자구분: "", 지원대상: "어린이집 원장" }),
      row({ 서비스ID: "A1", 서비스명: "가정양육수당", 사용자구분: "개인" }),
    ];
    expect(rows.map(classifyAudience)).toEqual(["PROVIDER", "PROVIDER", "PARENT"]);
    expect(forParents(normalize(rows)).map((x) => x.serviceId)).toEqual(["A1"]);
  });

  it("돌봄 분야(보육·교육·임신·출산·보호·돌봄)만, 지역 정규화 실패는 전국으로", () => {
    const out = normalize([row({ 서비스ID: "J1", 서비스분야: "일자리" }), row({ 서비스ID: "C1", 서비스명: "다른 사업", 소관기관명: "전라남도 곡성군", 소관기관유형: "지방자치단체" })]);
    expect(out.map((x) => x.serviceId)).toEqual(["C1"]);
    expect(out[0]).toMatchObject({ regionCodes: [], regionLabel: "전라남도 곡성군" });
  });

  it("supportConditions: 연령(수치)·소득·가구 코드 → 태그", () => {
    expect(conditionsToTags({ JA0110: "0", JA0111: "5", JA0201: "Y", JA0202: "Y", JA0403: "Y", JA0411: "N" })).toEqual({
      ageMinMonths: 0,
      ageMaxMonths: 71,
      incomeBrackets: ["MEDIAN_0_50", "MEDIAN_51_75"],
      householdTags: ["SINGLE_PARENT"],
    });
  });
});
