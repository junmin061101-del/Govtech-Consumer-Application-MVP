// 시설 저장소(facilities)와 매일 수집. 지도는 화면 영역(bounds)으로만 조회한다.
import { encodeGeohash, geohashCover } from "@/lib/geohash";
import type { Bounds, Facility } from "@/lib/types";
import { coordToDong, nearestDong } from "./regions";
import { facilityHash } from "./facilityHash";
import { SOURCES, type FacilitySource } from "./sources";
import { store } from "./store";

export const FACILITIES = "facilities";
const META = "sync_runs";

type StoredFacility = Facility & { geohash: string; [k: string]: unknown };

export interface FacilityChange {
  id: string;
  prevVacancy: number | null;
  vacancy: number | null;
}

export interface SyncReport {
  startedAt: string;
  finishedAt: string;
  total: number;
  sample: boolean;
  sources: { id: string; label: string; count: number; written?: number; removed?: number; parts: { key: string; count: number; error?: string; skipped?: string }[] }[];
  changes: FacilityChange[];
}

/**
 * 원천 행 → 저장 문서. 좌표로 행정동을 찾는다.
 * - 원천이 시도를 알려 준 시설(전국 SHEET)은 좌표의 시도가 다르면 좌표를 믿지 않는다 (원천에서 주소로 다시 찾는다)
 * - 단순화한 경계 밖(해안·섬)에 떨어지면 원천 시군구 안에서 가장 가까운 행정동
 * - 그래도 못 찾으면 null (저장하지 않는다)
 */
export function locate(f: Facility, collectedAt: string): StoredFacility | null {
  let region = coordToDong(f.lat, f.lng);
  if (region && f.sidoCode && region.sidoCode !== f.sidoCode) region = null;
  if (!region && f.sigunguCode) region = nearestDong(f.lat, f.lng, f.sigunguCode.slice(0, 4));
  if (!region) return null;
  return {
    ...f,
    sidoCode: region.sidoCode,
    sigunguCode: region.sigunguCode,
    emdCode: region.emdCode,
    geohash: encodeGeohash(f.lat, f.lng),
    collectedAt,
  };
}

// --- 바뀐 시설만 쓰기: 원천별 목록표(manifest) = { 시설 ID: [해시, 빈자리, 시군구] } ---
// 매일 원천 전체를 다시 쓰지도, 이전 문서를 다 읽지도 않는다 (읽기 = 목록표 문서 몇 개).
export const MANIFESTS = "facility_manifests";
const CHUNK = 4000;
type Entry = [hash: string, vacancy: number | null, sigunguCode: string];
export interface ManifestMeta {
  chunks: number;
  count: number;
  updatedAt: string;
  /** 원천이 같은 입력인지 알아보는 값 (전국 SHEET: 기준일·파일 해시·변환 버전) */
  fingerprint?: string;
}

export async function readManifest(source: string): Promise<{ meta: ManifestMeta; entries: Map<string, Entry> } | null> {
  const meta = await store().get<ManifestMeta & Record<string, unknown>>(MANIFESTS, source);
  if (!meta) return null;
  const docs = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => store().get<{ e: Record<string, Entry> }>(MANIFESTS, `${source}_${i}`)));
  return { meta, entries: new Map(docs.flatMap((d) => Object.entries(d?.e ?? {}))) };
}

async function writeManifest(source: string, entries: Map<string, Entry>, now: string, fingerprint?: string, prevChunks = 0) {
  const list = [...entries].sort(([a], [b]) => a.localeCompare(b));
  const chunks = Math.ceil(list.length / CHUNK);
  await store().setMany(
    MANIFESTS,
    Array.from({ length: chunks }, (_, i) => [`${source}_${i}`, { e: Object.fromEntries(list.slice(i * CHUNK, (i + 1) * CHUNK)) }] as [string, Record<string, unknown>]),
  );
  for (let i = chunks; i < prevChunks; i++) await store().delete(MANIFESTS, `${source}_${i}`);
  const meta: ManifestMeta = { chunks, count: list.length, updatedAt: now, ...(fingerprint ? { fingerprint } : {}) };
  await store().set(MANIFESTS, source, meta as unknown as Record<string, unknown>);
}

export async function syncFacilities(sources: FacilitySource[] = SOURCES, now = new Date()): Promise<SyncReport> {
  const startedAt = now.toISOString();
  const s = store();
  const report: SyncReport = { startedAt, finishedAt: startedAt, total: 0, sample: false, sources: [], changes: [] };

  for (const src of sources) {
    const run = await src.run();
    report.sample ||= run.sample === true;
    const located = run.facilities.flatMap((f) => locate(f, startedAt) ?? []);

    // 이전 상태: 목록표가 있으면 그것만, 없으면(처음 한 번) 저장된 문서에서 만든다
    const manifest = await readManifest(src.id);
    const prev: Map<string, Entry> =
      manifest?.entries ??
      new Map(
        (await s.list<StoredFacility>(FACILITIES, [["source", "==", src.id]])).map((d) => [d.id, ["", d.vacancy ?? null, String(d.sigunguCode ?? "")] as Entry]),
      );

    const next = new Map(prev);
    const changed: StoredFacility[] = [];
    for (const f of located) {
      const h = facilityHash({ ...f, geohash: undefined } as unknown as Facility);
      const p = prev.get(f.id);
      if (p && p[1] !== f.vacancy) report.changes.push({ id: f.id, prevVacancy: p[1], vacancy: f.vacancy });
      if (!p || p[0] !== h) changed.push(f);
      next.set(f.id, [h, f.vacancy, f.sigunguCode ?? ""]);
    }
    await s.setMany(FACILITIES, changed.map((f) => [f.id, f] as [string, StoredFacility]));

    // 이번에 성공적으로 받은 구에서 사라진 시설(폐지 등)은 지운다. 실패·건너뛴 구는 그대로 둔다.
    const okParts = new Set(run.parts.filter((p) => !p.error && !p.skipped).map((p) => p.key));
    let removed = 0;
    if (!run.partial) {
      const seen = new Set(located.map((f) => f.id));
      for (const [id, p] of prev) {
        if (seen.has(id)) continue;
        if (run.complete || (p[2] && okParts.has(p[2]))) {
          await s.delete(FACILITIES, id);
          next.delete(id);
          removed++;
        }
      }
    }
    // 다른 소스를 대신하는 소스(정보공개포털 API ← CSV): 예전 ID 에 걸린 리뷰·빈자리 알림·신청 작업을 새 ID 로 옮기고,
    // 이번에 받은 시군구(전부 받았으면 전체)의 예전 자료를 지운다. 못 받은 시군구는 예전 자료를 그대로 둔다
    if (run.supersedes) {
      const old = await s.list<StoredFacility>(FACILITIES, [["source", "==", run.supersedes]]);
      const gone = old.filter((d) => run.complete || okParts.has(String(d.sigunguCode ?? "")));
      if (run.aliases) await migrateFacilityIds(Object.fromEntries(gone.flatMap((d) => (run.aliases![d.id] ? [[d.id, run.aliases![d.id]]] : []))));
      for (const d of gone) await s.delete(FACILITIES, d.id);
      if (gone.length) {
        const om = await readManifest(run.supersedes);
        if (om) {
          for (const d of gone) om.entries.delete(d.id);
          await writeManifest(run.supersedes, om.entries, startedAt, om.meta.fingerprint, om.meta.chunks);
        }
      }
      removed += gone.length;
    }
    // 건너뛴 회차(입력 그대로)는 목록표도 그대로 둔다
    if (!(run.partial && located.length === 0)) await writeManifest(src.id, next, startedAt, run.fingerprint, manifest?.meta.chunks ?? 0);

    report.sources.push({ id: src.id, label: src.label, count: located.length, written: changed.length, removed, parts: run.parts });
    report.total += located.length;
  }

  report.finishedAt = new Date().toISOString();
  await s.set(META, "latest", report as unknown as Record<string, unknown>);
  return report;
}

/**
 * 시설 ID 가 바뀔 때(CSV 해시 → 공식 시설코드) 그 시설을 가리키는 기록을 새 ID 로 옮긴다.
 * 시설 리뷰(문서 ID = 시설ID_uid) · 시설 빈자리 알림 · 신청 작업(시설 대상). 개인정보 내용은 바꾸지 않는다.
 */
export async function migrateFacilityIds(map: Record<string, string>): Promise<{ reviews: number; alerts: number; tasks: number }> {
  const s = store();
  const out = { reviews: 0, alerts: 0, tasks: 0 };
  for (const [from, to] of Object.entries(map)) {
    if (!from || !to || from === to) continue;
    for (const r of await s.list<Record<string, unknown>>("reviews", [["facilityId", "==", from]])) {
      const { id, ...rest } = r as { id: string } & Record<string, unknown>;
      await s.set("reviews", `${to}_${String(rest.uid)}`, { ...rest, facilityId: to });
      await s.delete("reviews", id);
      out.reviews++;
    }
    for (const a of await s.list<Record<string, unknown>>("vacancy_alerts", [["target.facilityId", "==", from]])) {
      const { id, ...rest } = a as { id: string; target: Record<string, unknown> } & Record<string, unknown>;
      await s.set("vacancy_alerts", id, { ...rest, target: { ...(rest.target as Record<string, unknown>), facilityId: to } });
      out.alerts++;
    }
    for (const t of await s.list<Record<string, unknown>>("agent_tasks", [["target.id", "==", from]])) {
      const { id, ...rest } = t as { id: string; target: Record<string, unknown> } & Record<string, unknown>;
      if ((rest.target as { type?: string }).type !== "facility") continue;
      await s.set("agent_tasks", id, { ...rest, target: { ...(rest.target as Record<string, unknown>), id: to } });
      out.tasks++;
    }
  }
  return out;
}

export async function lastSync(): Promise<SyncReport | null> {
  return store().get<SyncReport & Record<string, unknown>>(META, "latest");
}

/** 한 번에 보내는 최대 시설 수. 넘으면 화면 중심에서 가까운 순으로 자른다. */
export const MAX_IN_VIEW = 600;

export async function facilitiesInBounds(b: Bounds): Promise<{ facilities: Facility[]; truncated: boolean }> {
  // geohash 접두사별 범위 쿼리로 화면 근처만 읽고, 좌표로 한 번 더 거른다
  const lists = await Promise.all(
    geohashCover(b).map((p) =>
      store().list<StoredFacility>(FACILITIES, [
        ["geohash", ">=", p],
        ["geohash", "<", `${p}~`],
      ]),
    ),
  );
  const seen = new Set<string>();
  const inside = lists
    .flat()
    .filter((f) => !seen.has(f.id) && seen.add(f.id) && f.lat >= b.swLat && f.lat <= b.neLat && f.lng >= b.swLng && f.lng <= b.neLng);
  const truncated = inside.length > MAX_IN_VIEW;
  if (truncated) {
    const c = { lat: (b.swLat + b.neLat) / 2, lng: (b.swLng + b.neLng) / 2 };
    const d = (f: Facility) => (f.lat - c.lat) ** 2 + (f.lng - c.lng) ** 2;
    inside.sort((a, z) => d(a) - d(z));
  }
  return { facilities: inside.slice(0, MAX_IN_VIEW).map(({ geohash: _g, ...f }) => f as Facility), truncated };
}

export async function facilityById(id: string): Promise<Facility | null> {
  return store().get<StoredFacility>(FACILITIES, id);
}
