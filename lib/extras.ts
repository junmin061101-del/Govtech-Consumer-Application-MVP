// 다함께돌봄센터: 서울 전체 공개 데이터가 없어 카카오맵 장소 정보로 위치만 채운다.
// (유치원·지역아동센터·우리동네키움센터는 서울 공개 데이터로 서버가 매일 수집한다 — lib/server/sources)
// 카카오 약관상 검색 결과를 저장·재배포하지 않고, 브라우저에서 실시간 조회해 지도에 그대로 표시한다.
// 거르기·변환 규칙은 모바일 앱과 공유 (lib/kakaoPlaces).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { loadKakao, type Kakao } from "./kakao";
import { EXTRA_MAX_PAGES, EXTRA_SEARCHES, extrasFromDocs, extrasKey, type KakaoDoc } from "./kakaoPlaces";
import type { Bounds, Facility } from "./types";

export { dropDuplicates } from "./kakaoPlaces";

const CACHE_PREFIX = "careos:extras:v3:";

/** 한 검색어의 결과를 마지막 페이지까지(최대 3쪽) 모은다. bounds 로 화면 영역 안만 찾는다. */
function searchAllPages(kakao: Kakao, ps: any, query: string, bounds: any): Promise<KakaoDoc[]> {
  return new Promise((resolve) => {
    const acc: KakaoDoc[] = [];
    const go = (page: number) => {
      ps.keywordSearch(
        query,
        (data: KakaoDoc[], status: string, pagination: any) => {
          if (status !== kakao.maps.services.Status.OK) return resolve(acc);
          acc.push(...data);
          if (pagination.current < pagination.last && page < EXTRA_MAX_PAGES) go(page + 1);
          else resolve(acc);
        },
        { page, size: 15, bounds },
      );
    };
    go(1);
  });
}

function readCache(key: string): Facility[] | null {
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + key);
    return raw ? (JSON.parse(raw) as Facility[]) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, list: Facility[]) {
  try {
    sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify(list));
  } catch {
    /* 저장소를 못 쓰는 환경이면 캐시 없이 동작 */
  }
}

/**
 * 화면 영역 안 유치원·센터를 카카오 장소 검색으로 찾는다.
 * 영역을 약 1km 격자로 맞춰 캐시 키로 쓰므로 지도를 조금 움직여도 다시 검색하지 않는다.
 */
export async function loadExtraFacilities(b: Bounds): Promise<Facility[]> {
  const key = extrasKey(b);
  const cached = readCache(key);
  if (cached) return cached;

  const kakao = await loadKakao();
  const ps = new kakao.maps.services.Places();
  const bounds = new kakao.maps.LatLngBounds(new kakao.maps.LatLng(b.swLat, b.swLng), new kakao.maps.LatLng(b.neLat, b.neLng));
  const results = await Promise.all(EXTRA_SEARCHES.map((s) => searchAllPages(kakao, ps, s.keyword, bounds)));
  const list = extrasFromDocs(results);
  writeCache(key, list);
  return list;
}
