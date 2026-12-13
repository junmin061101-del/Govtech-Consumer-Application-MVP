// 지도 화면 공통 규칙 (웹 지도 홈·모바일 앱 공용). 순수 값.
import type { Bounds, Facility } from "./types";

/** 이보다 넓게 보면(축소하면) 시설 조회를 멈추고 확대를 안내한다 */
export const MAX_LEVEL_FOR_FETCH = 8;
/** 카카오 장소 검색(유치원·센터)은 더 가까이 볼 때만 */
export const MAX_LEVEL_FOR_EXTRAS = 6;

/** 지도가 없을 때(카카오 키 없음 등) 기준점 주변 약 ±2km 를 조회한다 */
export const boxAround = (c: { lat: number; lng: number }): Bounds => ({
  swLat: c.lat - 0.018,
  swLng: c.lng - 0.023,
  neLat: c.lat + 0.018,
  neLng: c.lng + 0.023,
});

export const inBounds = (f: Facility, b: Bounds) => f.lat >= b.swLat && f.lat <= b.neLat && f.lng >= b.swLng && f.lng <= b.neLng;

/**
 * 화면 영역 → 시설 조회 주소의 bounds 값. 0.02° 격자로 바깥쪽으로 맞춘다 → 비슷한 화면은 같은 주소라 CDN 캐시를 같이 쓴다.
 * 공개 시설 정보라 로그인 토큰 없이 부른다 (토큰이 붙으면 캐시가 사용자마다 갈린다)
 */
export function facilitiesQuery(b: Bounds): string {
  const G = 0.02;
  const q = [Math.floor(b.swLat / G) * G, Math.floor(b.swLng / G) * G, Math.ceil(b.neLat / G) * G, Math.ceil(b.neLng / G) * G];
  return `/api/facilities?bounds=${q.map((n) => n.toFixed(2)).join(",")}`;
}
