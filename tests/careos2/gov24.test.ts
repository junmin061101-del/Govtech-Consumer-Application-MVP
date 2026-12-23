import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { baseNameKey, classifyAudience, collectAll, conditionsToTags, forParents, localVariant, normalize, normalizeRegion } from "@/sources/gov24";
import { F } from "@/sources/gov24/fields";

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
      row({ 서비스ID: `L${i}`, 서비스명: `${["경상북도", "곡성군", "단양군", "서울특별시 동작구"][i % 4]} 아이돌봄서비스 본인부담금 지원`, 소관기관명: i % 4 === 3 ? "서울특별시 동작구" : "경상북도 경주시", 소관기관유형: "시군구", 서비스분야: "보호·돌봄", 지원내용: `지원 ${i}` }),
    );
    const national = row({ 서비스ID: "N1", 서비스명: "아이돌봄서비스 본인부담금 지원", 서비스분야: "보호·돌봄" });
    const out = normalize([...local, national]);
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

  it("돌봄 분야만, 지역 정규화: 시군구·시도 전체·구가 있는 시·이름 속 시군구·새 시도(전남광주통합특별시)·실패는 전국", () => {
    const out = normalize([row({ 서비스ID: "J1", 서비스분야: "일자리" }), row({ 서비스ID: "C1", 서비스명: "다른 사업", 소관기관명: "경상남도 없는군", 소관기관유형: "시군구" })]);
    expect(out.map((x) => x.serviceId)).toEqual(["C1"]);
    expect(out[0]).toMatchObject({ regionCodes: [], regionLabel: "경상남도 없는군" });
    const reg = (소관기관명: string, 소관기관유형 = "시군구") => normalizeRegion(row({ 소관기관명, 소관기관유형 })).regionCodes;
    expect(reg("서울특별시 종로구")).toEqual(["11110"]);
    expect(reg("서울특별시", "광역시도")).toHaveLength(25);
    expect(reg("서울특별시교육청", "교육청")).toHaveLength(25);
    expect(reg("경기도 수원시")).toEqual(["41110", "41111", "41113", "41115", "41117"]);
    expect(reg("경기도 수원시 장안구")).toEqual(["41111"]);
    expect(reg("(재)달성교육재단", "지방출자_출연기관")).toEqual(["27710"]);
    expect(reg("재단법인전북특별자치도평생교육장학진흥원", "지방출자_출연기관")[0]).toMatch(/^52/);
    expect(reg("전남광주통합특별시 남구")).toEqual(["12270"]);
    // 시도 이름이 붙은 기관: 이름 속 '광주'·'제주'를 경기도 광주시·제주시로 잡지 않는다
    const gj = reg("전남광주통합특별시교육청", "교육청");
    expect(gj.length).toBeGreaterThan(5);
    expect(gj.every((c) => c.startsWith("12"))).toBe(true);
    expect(reg("재단법인전남광주통합특별시사회서비스원", "지방출자_출연기관")).toEqual(gj);
    expect(reg("제주특별자치도교육청", "교육청")).toEqual(["50110", "50130"]);
    expect(reg("(재)제주평생교육장학진흥원", "지방출자_출연기관")).toEqual(["50110", "50130"]);
    expect(reg("제주특별자치도서귀포의료원", "지방출자_출연기관")).toEqual(["50130"]);
    expect(reg("경상북도안동의료원", "지방출자_출연기관")).toEqual(["47170"]);
    expect(reg("경기도 광주시")).toEqual(["41610"]);
    expect(reg("보건복지부", "중앙행정기관")).toEqual([]);
  });

  it("실제 응답(2026-12-08 수집 표본): 필드·조건·상세 합치기", () => {
    const fx = JSON.parse(readFileSync("tests/fixtures/careos2/gov24-sample.json", "utf8"));
    expect(Object.keys(fx.serviceList[0])).toEqual(expect.arrayContaining(Object.values(F).filter((k) => !["온라인신청사이트URL", "구비서류", "공무원확인구비서류", "본인확인필요구비서류", "문의처", "법령", "자치법규", "행정규칙", "접수기관명"].includes(k))));
    const out = normalize(fx.serviceList, { conditions: fx.supportConditions, details: fx.serviceDetail });
    expect(out.length).toBeGreaterThan(5);
    expect(out.every((x) => /^\d{8}$/.test(x.lastModYmd))).toBe(true);
    expect(out.some((x) => x.ageMinMonths !== null)).toBe(true);
    expect(out.some((x) => x.audience === "PROVIDER")).toBe(true);
    expect(out.find((x) => x.name.includes("아이돌봄"))).toBeTruthy();
  });

  it("supportConditions: 연령(수치)·소득·가구 코드 → 태그", () => {
    expect(conditionsToTags({ JA0110: 0, JA0111: 5, JA0201: "Y", JA0202: "Y", JA0403: "Y", JA0411: null })).toEqual({
      ageMinMonths: 0,
      ageMaxMonths: 71,
      incomeBrackets: ["MEDIAN_0_50", "MEDIAN_51_75"],
      householdTags: ["SINGLE_PARENT"],
    });
  });
});
