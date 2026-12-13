// 지역은 코드로만 다룬다: 시·도(sido_code 2자리) > 시·군·구(sigungu_code 5자리) > 행정동(emd_code 10자리).
// 경계·좌표 원본은 data/regions/*.json 이고, 서버(lib/server/regions.ts)가 읽어 /api/regions 로 가볍게 내려준다.

export interface Sido {
  code: string;
  name: string;
  center: { lat: number; lng: number };
}

export interface Sigungu {
  code: string;
  name: string;
  sidoCode: string;
  center: { lat: number; lng: number };
}

export interface Dong {
  code: string;
  name: string;
  sigunguCode: string;
  center: { lat: number; lng: number };
}

export interface RegionsPayload {
  sido: Sido[];
  sigungu: Sigungu[];
  dongs: Dong[];
  /** 경계 데이터 출처 표기 (라이선스상 필수) */
  attribution: string;
}

/** 지역 데이터가 바뀌면 올린다 → 브라우저·CDN 이 하루 캐시한 옛 목록(서울만)을 바로 버린다 */
export const REGIONS_VERSION = "20261001-kr";

let cache: Promise<RegionsPayload> | null = null;

/** 브라우저에서 지역 목록을 한 번만 받아 둔다. */
export function loadRegions(): Promise<RegionsPayload> {
  if (!cache) {
    cache = fetch(`/api/regions?v=${REGIONS_VERSION}`).then(async (r) => {
      if (!r.ok) {
        cache = null;
        throw new Error("지역 정보를 불러오지 못했어요");
      }
      return r.json();
    });
  }
  return cache;
}

export function dongLabel(regions: RegionsPayload | null, code: string): string {
  const d = regions?.dongs.find((x) => x.code === code);
  if (!d) return code;
  const g = regions?.sigungu.find((x) => x.code === d.sigunguCode);
  return g ? `${g.name} ${d.name}` : d.name;
}

/** 시·도 이름을 짧게 (서울특별시 → 서울, 전남광주통합특별시 → 전남광주) */
export const shortSido = (name: string) => name.replace(/(특별자치시|특별자치도|통합특별시|특별시|광역시|도)$/, "");

/** 선택한 동 표시: 서울은 '구 동', 그 밖은 '시도 시군구 동' (웹 DongPicker·모바일 공용) */
export function dongFullLabel(regions: RegionsPayload | null, code: string): string {
  const d = regions?.dongs.find((x) => x.code === code);
  if (!d || !regions) return code;
  const g = regions.sigungu.find((x) => x.code === d.sigunguCode);
  const sd = !d.code.startsWith("11") ? regions.sido.find((x) => x.code === d.code.slice(0, 2))?.name : "";
  return `${sd ? `${shortSido(sd)} ` : ""}${g?.name ?? ""} ${d.name}`;
}

/** 전국 시군구 이름표(data/regions/sigungu-kr.json: "시도 시군구" → 코드) → 시도별 목록 (혜택 '사는 곳' 선택 상자) */
export function sidoGroups(sigungu: Record<string, string>): { sido: string; list: { code: string; name: string }[] }[] {
  const g = new Map<string, { code: string; name: string }[]>();
  for (const [name, code] of Object.entries(sigungu)) {
    const [sido, ...rest] = name.split(" ");
    if (!rest.length) continue;
    g.set(sido, [...(g.get(sido) ?? []), { code, name: rest.join(" ") }]);
  }
  return [...g].map(([sido, list]) => ({ sido, list: list.sort((a, b) => a.name.localeCompare(b.name, "ko")) }));
}

/** 시군구 코드 → 짧은 이름 ("서울특별시 동작구" → "동작구"). 모르면 코드 그대로 */
export function sigunguShortName(sigungu: Record<string, string>): (code: string) => string {
  const nameOf = new Map(Object.entries(sigungu).map(([name, code]) => [code, name]));
  return (code) => (nameOf.get(code) ?? code).split(" ").slice(-1)[0];
}
