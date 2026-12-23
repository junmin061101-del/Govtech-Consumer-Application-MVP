// 시설 이름(과 지역) 조회 (읽기 전용, 모델 호출 없음). 주변 조건 추천(search_facilities)과 다르다: 시간·나이·거리로 거르지 않는다.
// 같은 이름이 두 곳이면 고르지 않고 후보로 돌려준다. 못 찾은 것(NOT_FOUND)과 조회 실패(ERROR)를 구분한다.
import type { Facility } from "@/lib/types";
import { normName, regionCodesOf } from "./benefitLookup";
import { FACILITIES, facilityById } from "./facilities";
import { store } from "./store";
import { getProfile } from "./users";

export interface FacilityLookup {
  status: "FOUND" | "AMBIGUOUS" | "NOT_FOUND" | "ERROR";
  query: string;
  match: "id" | "exact" | "partial" | null;
  facilities: Facility[];
  total: number;
  /** 어디까지 찾아봤나 (0건일 때 이 범위만 말한다) */
  scope: string;
}

type Row = Facility & Record<string, unknown>;
const TTL = 10 * 60_000;
const byRegion = new Map<string, { at: number; rows: Row[] }>();
export function resetFacilityLookupCacheForTests() {
  byRegion.clear();
}

/** 한 시군구의 시설 (매일 새벽에만 바뀐다 → 10분 재사용) */
async function regionRows(code: string, now: number): Promise<Row[]> {
  const c = byRegion.get(code);
  if (c && now - c.at < TTL) return c.rows;
  const rows = await store().list<Row>(FACILITIES, [["sigunguCode", "==", code]]);
  if (byRegion.size > 40) byRegion.clear();
  byRegion.set(code, { at: now, rows });
  return rows;
}

const KIND_WORD = /(어린이집|유치원|지역아동센터|키움센터|다함께돌봄센터|돌봄센터)$/;

/**
 * place 는 동네·시군구 이름. resolvePlace(상담의 동네 찾기)로 시군구를 정한다.
 * 지역을 말하지 않으면: 전국에서 같은 이름 → 없으면 관심 지역 안에서 비슷한 이름.
 */
export async function lookupFacility(
  uid: string,
  input: { id?: string; name?: string; place?: string },
  resolvePlace: (raw: string) => { code: string }[],
  now = Date.now(),
): Promise<FacilityLookup> {
  const name = (input.name ?? "").normalize("NFC").trim().slice(0, 60);
  const base = { query: name, match: null, facilities: [], total: 0 };
  try {
    if (input.id) {
      const f = await facilityById(input.id.slice(0, 120));
      if (f) return { ...base, status: "FOUND", match: "id", facilities: [f], total: 1, scope: "시설 ID" };
      if (!name) return { ...base, status: "NOT_FOUND", scope: "시설 ID" };
    }
    const q = normName(name);
    if (q.length < 2) return { ...base, status: "NOT_FOUND", scope: "이름이 너무 짧음" };

    const place = (input.place ?? "").trim();
    const regions = place ? [...new Set([...regionCodesOf(place), ...resolvePlace(place).map((d) => d.code.slice(0, 5))])].slice(0, 12) : [];
    const interest = [...new Set(((await getProfile(uid).catch(() => null))?.interestDongs ?? []).map((d) => d.slice(0, 5)))];

    // 1) 같은 이름: 전국 (띄어쓰기 차이만 본다)
    const forms = [...new Set([name, name.replace(/\s+/g, "")])];
    const same = await store().list<Row>(FACILITIES, [["name", "in", forms]]);
    let exact = regions.length ? same.filter((f) => regions.includes(String(f.sigunguCode ?? ""))) : same;
    // 2) 지역 안에서 이름을 정규화해 찾기 (띄어쓰기·기호가 다르거나 이름 일부만 말한 경우)
    const areas = regions.length ? regions : interest;
    const rows = exact.length ? [] : (await Promise.all(areas.map((c) => regionRows(c, now)))).flat();
    if (!exact.length) exact = rows.filter((f) => normName(f.name) === q);
    const stem = q.replace(KIND_WORD, "");
    const partial = exact.length || stem.length < 2 ? [] : rows.filter((f) => normName(f.name).includes(stem) && (!KIND_WORD.test(q) || normName(f.name).endsWith(q.match(KIND_WORD)![1])));
    const hits = exact.length ? exact : partial;
    const scope = regions.length ? `'${place}' 안의 CareOS 수집 시설` : exact.length ? "CareOS 수집 시설(전국)" : "CareOS 수집 시설(전국은 같은 이름만, 관심 지역은 비슷한 이름까지)";
    if (!hits.length) return { ...base, status: "NOT_FOUND", scope };
    return { query: name, status: hits.length === 1 ? "FOUND" : "AMBIGUOUS", match: exact.length ? "exact" : "partial", facilities: hits.slice(0, 6), total: hits.length, scope };
  } catch (e) {
    console.error("facility lookup failed", (e as Error)?.name ?? "error");
    return { ...base, status: "ERROR", scope: "" };
  }
}
