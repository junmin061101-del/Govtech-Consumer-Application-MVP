import { describe, expect, it } from "vitest";
import { coordToDong, isKnownDong, regionsPayload } from "@/lib/server/regions";

describe("행정동 경계·코드", () => {
  it("전국 16개 시도·시군구·행정동 코드 테이블 (서울 25개 구 코드는 그대로)", () => {
    const r = regionsPayload();
    expect(r.sido).toHaveLength(16);
    expect(r.sigungu.filter((g) => g.sidoCode === "11")).toHaveLength(25);
    expect(r.sigungu.length).toBeGreaterThan(250);
    expect(r.dongs.length).toBeGreaterThan(3500);
    expect(r.dongs.every((d) => /^\d{10}$/.test(d.code) && d.code.startsWith(d.sigunguCode))).toBe(true);
    expect(new Set(r.dongs.map((d) => d.code)).size).toBe(r.dongs.length);
    expect(r.sigungu.find((g) => g.code === "41111")?.name).toBe("수원시 장안구");
    expect(r.attribution).toContain("SGIS");
    // 화면용 목록에는 경계가 없다
    expect(JSON.stringify(r).length).toBeLessThan(600_000);
  });

  it("좌표를 행정동으로 바꾼다 (구 경계와 무관하게 서울 전역)", () => {
    expect(coordToDong(37.5131, 126.9426)?.sigunguCode).toBe("11590"); // 노량진역 → 동작구
    expect(coordToDong(37.5663, 126.9779)?.sigunguCode).toBe("11140"); // 서울시청 → 중구
    expect(coordToDong(37.4979, 127.0276)?.sigunguCode).toBe("11650"); // 강남역 서쪽 → 서초구
    const hit = coordToDong(37.5131, 126.9426)!;
    expect(isKnownDong(hit.emdCode)).toBe(true);
  });

  it("서울 밖도 행정동으로 바꾼다", () => {
    expect(coordToDong(35.1796, 129.0756)?.sigunguCode).toBe("26470"); // 부산시청 → 연제구
    expect(coordToDong(37.2636, 127.0286)?.sigunguCode).toMatch(/^4111/); // 수원시청 → 수원시 팔달구 일대
    expect(coordToDong(33.4996, 126.5312)?.sidoCode).toBe("50"); // 제주시청
  });

  it("나라 밖·바다·잘못된 값이면 null", () => {
    expect(coordToDong(35.6762, 139.6503)).toBeNull(); // 도쿄
    expect(coordToDong(36.0, 125.0)).toBeNull(); // 서해
    expect(coordToDong(NaN, 127)).toBeNull();
  });
});
