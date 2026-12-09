// B2G 저장소 = 별도 GCP/Firebase 프로젝트 (물리 분리, §6.5).
//   앱 프로젝트(careos-dev-1103174)        B2G 프로젝트(B2G_PROJECT_ID, 예: careos-b2g-dev)
//   users·contacts·agent_logs …   ─╳─>   b2g_events/{autoId}  (90일 TTL: expireAt)
//                                        b2g_aggregates/{month_region_service_stage_outcome_category_reason}  (k<5 숨김)
// · 앱 함수의 서비스 계정에는 B2G 프로젝트의 roles/datastore.user 만 준다 (B2G 쪽에서 앱 DB 로는 권한 없음).
// · 구청 대시보드는 B2G 프로젝트의 b2g_aggregates 만 읽는다 (개별 이벤트 읽기 권한 없음).
// · B2G_PROJECT_ID 가 없으면 운영에서는 적재를 멈춘다. 앱 DB 로 대신 쓰는 일은 절대 없다.
import { getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { aggregate, createAnalyticsLogger, memorySink, purgeOld, RETENTION_DAYS, type B2GEvent, type B2GSink } from "@/b2g/analyticsLogger";
import { projectId as appProjectId } from "@/lib/firebaseAdmin";
import { isLocal } from "./env";

export const B2G_EVENTS = "b2g_events";
export const B2G_AGGREGATES = "b2g_aggregates";
const APP_NAME = "b2g";

export class B2GUnavailableError extends Error {
  constructor(m: string) {
    super(m);
    this.name = "B2GUnavailableError";
  }
}

export const b2gProjectId = () => process.env.B2G_PROJECT_ID?.trim() || "";

/** B2G 프로젝트 전용 Admin 앱 (기본 앱과 이름·프로젝트가 다르다) */
export function b2gDb(): Firestore {
  const pid = b2gProjectId();
  if (!pid) throw new B2GUnavailableError("B2G_PROJECT_ID 가 없어요");
  if (pid === appProjectId()) throw new B2GUnavailableError("B2G 저장소는 앱과 다른 프로젝트여야 해요");
  const app: App = getApps().find((a) => a.name === APP_NAME) ?? initializeApp({ projectId: pid }, APP_NAME);
  const db = getFirestore(app);
  return db;
}

/** Firestore(B2G 프로젝트) 저장소. 문서 ID 는 자동 → 이벤트끼리도 연결할 수 없다 */
export function firestoreB2GSink(db: Firestore): B2GSink {
  const col = db.collection(B2G_EVENTS);
  return {
    async write(e) {
      // TTL 정책(expireAt)으로 90일 뒤 자동 삭제 + purgeOld 로 한 번 더
      await col.add({ ...e, expireAt: new Date(Date.parse(e.receivedAt) + RETENTION_DAYS * 86_400_000) });
    },
    async list(since) {
      const q = since ? col.where("receivedAt", ">=", since.toISOString()) : col;
      return (await q.get()).docs.map((d) => {
        const { expireAt: _expire, ...rest } = d.data(); // eslint-disable-line @typescript-eslint/no-unused-vars
        return rest as B2GEvent & { receivedAt: string };
      });
    },
    async deleteBefore(cutoff) {
      let n = 0;
      for (;;) {
        const snap = await col.where("receivedAt", "<", cutoff.toISOString()).limit(400).get();
        if (snap.empty) return n;
        const batch = db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        n += snap.size;
      }
    },
  };
}

let local: ReturnType<typeof memorySink> | null = null;

/** 운영: B2G 프로젝트 Firestore. 에뮬레이터: 메모리. 둘 다 아니면 null (적재 생략) */
export function b2gSink(): B2GSink | null {
  if (b2gProjectId()) return firestoreB2GSink(b2gDb());
  if (isLocal()) return (local ??= memorySink());
  return null;
}

/** 상태 머신 onDropped 등에서 부른다. 실패해도 사용자 흐름은 막지 않는다 */
export async function logB2G(payload: unknown): Promise<boolean> {
  const sink = b2gSink();
  if (!sink) return false;
  try {
    await createAnalyticsLogger(sink).log(payload);
    return true;
  } catch (e) {
    console.error("[B2G] 적재 거부·실패", e instanceof Error ? e.name : "unknown");
    return false;
  }
}

/** 매일: 90일 지난 이벤트 삭제 + 최근 3개월 집계(k<5 숨김)를 대시보드용으로 게시 */
export async function b2gDaily(now = new Date(), deps: { sink?: B2GSink; db?: Firestore } = {}) {
  const sink = deps.sink ?? b2gSink();
  if (!sink) return { skipped: "B2G_PROJECT_ID 없음" };
  const purged = await purgeOld(sink, now);
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  const cells = aggregate(await sink.list(since));
  const db = deps.db ?? (b2gProjectId() ? b2gDb() : null);
  if (db) {
    for (let i = 0; i < cells.length; i += 400) {
      const batch = db.batch();
      for (const c of cells.slice(i, i + 400)) {
        const id = [c.month, c.regionCode, c.serviceId, c.stage, c.outcome, c.dropCategory, c.dropReason].join("_");
        batch.set(db.collection(B2G_AGGREGATES).doc(id), { ...c, publishedAt: now.toISOString() });
      }
      await batch.commit();
    }
  }
  return { purged, cells: cells.length, suppressed: cells.filter((c) => c.suppressed).length };
}
