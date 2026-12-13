// 카카오 장소 검색 결과 → 화면 값 (웹 lib/kakao·lib/extras 와 모바일 지도 공용, 순수 값).
// 검색 실행은 각자: 웹은 브라우저의 카카오 SDK, 앱은 지도 WebView 안의 같은 SDK. 결과를 저장·재배포하지 않는다(카카오 약관).
import { KIND_META } from "./kinds";
import { AGES, type Bounds, type Facility, type FacilityKind } from "./types";

/** 카카오 keywordSearch 결과 한 건에서 쓰는 칸 */
export interface KakaoDoc {
  id: string;
  place_name: string;
  category_name?: string;
  road_address_name?: string;
  address_name: string;
  phone?: string;
  place_url?: string;
  x: string;
  y: string;
}

export interface PlaceHit {
  label: string;
  sub: string;
  lat: number;
  lng: number;
}

/** 장소 검색(집·직장·역) 결과 상위 6개 */
export const toPlaceHits = (docs: KakaoDoc[]): PlaceHit[] =>
  docs.slice(0, 6).map((d) => ({ label: d.place_name, sub: d.road_address_name || d.address_name, lat: Number(d.y), lng: Number(d.x) }));

// 다함께돌봄센터: 서울 전체 공개 데이터가 없어 카카오맵 장소 정보로 위치만 채운다.
// name: 시설 이름 패턴, category: 카카오 카테고리 패턴(애견유치원 같은 동명 업종을 걸러낸다)
export const EXTRA_SEARCHES: { kind: FacilityKind; type: string; keyword: string; name: RegExp; category: RegExp }[] = [
  { kind: "togethercare", type: "다함께돌봄센터", keyword: "다함께돌봄센터", name: /다함께돌봄/, category: /사회복지시설|아동/ },
];

/** 한 검색어에서 모으는 최대 쪽 수 (쪽당 15건) */
export const EXTRA_MAX_PAGES = 3;

// 이름에 휴원·폐업이 표시된 곳은 지도에서 뺀다
const CLOSED = /휴원|폐원|폐업|휴업|폐쇄/;

function ageOpenFor(kind: FacilityKind): boolean[] {
  const [lo, hi] = KIND_META[kind].ages;
  return AGES.map((a) => a >= lo && a <= hi);
}

/** 화면 영역을 약 1km 격자로 맞춘 캐시 키 (지도를 조금 움직여도 다시 검색하지 않는다) */
export function extrasKey(b: Bounds): string {
  const r = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
  return [b.swLat, b.swLng, b.neLat, b.neLng].map(r).join(",");
}

/** EXTRA_SEARCHES 순서대로 받은 검색 결과 → 시설 목록 (이름·카테고리 거르기, 중복 제거) */
export function extrasFromDocs(results: KakaoDoc[][]): Facility[] {
  const found = new Map<string, Facility>();
  EXTRA_SEARCHES.forEach((s, i) => {
    for (const d of results[i] ?? []) {
      if (!s.name.test(d.place_name)) continue;
      if (!s.category.test(d.category_name ?? "") || CLOSED.test(d.place_name)) continue;
      const id = `kakao:${d.id}`;
      if (found.has(id)) continue;
      found.set(id, {
        id,
        kind: s.kind,
        name: d.place_name,
        type: s.type,
        address: d.road_address_name || d.address_name,
        phone: d.phone ?? "",
        homepage: "",
        lat: Number(d.y),
        lng: Number(d.x),
        capacity: null,
        enrolled: null,
        vacancy: null,
        ageOpen: ageOpenFor(s.kind),
        extended: {},
        asOf: "",
        detailUrl: d.place_url,
        source: "kakao-places",
      });
    }
  });
  return [...found.values()];
}

/** 공공데이터로 이미 받은 같은 종류 시설(약 60m 안)과 겹치는 카카오 검색 결과는 뺀다 */
export function dropDuplicates(extras: Facility[], known: Iterable<Facility>): Facility[] {
  const official = [...known].filter((f) => f.source !== "kakao-places");
  const near = (a: Facility, b: Facility) => Math.abs(a.lat - b.lat) < 0.00055 && Math.abs(a.lng - b.lng) < 0.0007;
  return extras.filter((e) => !official.some((o) => o.kind === e.kind && near(o, e)));
}
