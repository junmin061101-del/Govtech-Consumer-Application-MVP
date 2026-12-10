// CareOS 2.0 §6.4 B2G 비식별 격리 — 지자체 대시보드로 가는 이벤트에는 식별자가 들어가지 않는다.
// 3중 차단: ① 타입(zod .strict()) ② 런타임(직렬화 결과에서 금지 키 스캔 → 적재 거부 + 알람, 조용히 지우지 않는다)
//          ③ 저장소(앱 DB 와 물리적으로 다른 스키마·계정. 이 파일은 B2GSink 인터페이스로만 쓴다)
// 집계는 셀당 k<5 비표시, 월 단위. 개별 이벤트는 90일 뒤 삭제(집계만 보존).
import { z } from "zod";

/** 신청 작업 단계 (agent/stateMachine 8단계) */
export const STAGES = ["PLAN", "CHECK", "EXECUTE", "WAIT_USER", "REVIEW", "SUBMIT", "VERIFY", "RECOVER"] as const;
export type Stage = (typeof STAGES)[number];
/** 작업이 끝난 모습 */
export const OUTCOMES = ["COMPLETED", "CANCELLED", "HANDED_OFF", "REVIEW_EXPIRED", "UNKNOWN"] as const;
export type Outcome = (typeof OUTCOMES)[number];
/**
 * 이탈 분류 — 사용자 중단을 '돌봄 수요 포기'로 단정하지 않고, 기술 문제를 수요 지표에 섞지 않는다.
 * USER_STOPPED 사용자 중단 · INELIGIBLE 자격 불충족 · SYSTEM_ERROR 시스템 오류 · UNSUPPORTED_HANDOFF 미지원 인계 · RESULT_UNKNOWN 제출 결과 불명
 */
export const DROP_CATEGORIES = ["NONE", "USER_STOPPED", "INELIGIBLE", "SYSTEM_ERROR", "UNSUPPORTED_HANDOFF", "RESULT_UNKNOWN"] as const;
export type DropCategory = (typeof DROP_CATEGORIES)[number];
export const REASONS_BY_CATEGORY = {
  NONE: ["NONE"],
  USER_STOPPED: ["USER_ABORT", "AUTH_ABORT", "DOC_MISSING", "REVIEW_NOT_SUBMITTED"],
  INELIGIBLE: ["INCOME", "HOUSEHOLD", "RESIDENCY", "CHILD_ORDER", "AGE", "PERIOD_CLOSED"],
  SYSTEM_ERROR: ["SITE_ERROR", "EXT_DISCONNECTED", "SESSION_EXPIRED", "AUTH_ERROR", "UNEXPECTED_SCREEN", "ACTION_LIMIT", "AI_LIMIT"],
  UNSUPPORTED_HANDOFF: ["SITE_UNSUPPORTED", "PREFILL_NOT_ALLOWED"],
  RESULT_UNKNOWN: ["RESULT_UNCONFIRMED", "EXT_DISCONNECTED", "SESSION_EXPIRED", "SITE_ERROR"],
} as const satisfies Record<DropCategory, readonly string[]>;
export const DROP_REASONS = [...new Set(Object.values(REASONS_BY_CATEGORY).flat())] as [string, ...string[]];
export type DropReason = (typeof REASONS_BY_CATEGORY)[DropCategory][number];
export const AGE_GROUPS = ["PREGNANT", "AGE_0", "AGE_1", "AGE_2", "AGE_3", "AGE_4", "AGE_5", "AGE_6P"] as const;

export const B2GEvent = z
  .object({
    regionCode: z.string().regex(/^\d{5}$/),
    serviceId: z.string().max(40),
    stage: z.enum(STAGES),
    outcome: z.enum(OUTCOMES),
    dropCategory: z.enum(DROP_CATEGORIES),
    dropReason: z.enum(DROP_REASONS),
    ageGroup: z.enum(AGE_GROUPS),
    timestampBucket: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}$/), // 시간 단위
  })
  .strict() // 미정의 필드 유입 자체를 차단
  .refine((e) => (REASONS_BY_CATEGORY[e.dropCategory] as readonly string[]).includes(e.dropReason), { message: "dropReason 이 dropCategory 와 맞지 않아요" })
  .refine((e) => (e.outcome === "COMPLETED") === (e.dropCategory === "NONE"), { message: "완료면 NONE, 그 밖은 분류가 있어야 해요" })
  .refine((e) => e.outcome !== "UNKNOWN" || e.dropCategory === "RESULT_UNKNOWN", { message: "결과 불명은 RESULT_UNKNOWN" });
export type B2GEvent = z.infer<typeof B2GEvent>;

/** 들어오면 안 되는 키 (대소문자·구분자 무시하고 비교) */
export const FORBIDDEN_KEYS = ["userId", "deviceId", "sessionId", "name", "phone", "address", "birthDate", "conversationText", "ip"] as const;
const norm = (k: string) => k.toLowerCase().replace(/[_\-\s]/g, "");
const FORBIDDEN = new Set(FORBIDDEN_KEYS.map(norm));

export class B2GRejectedError extends Error {
  constructor(public readonly reason: string) {
    super(`B2G 적재 거부: ${reason}`);
    this.name = "B2GRejectedError";
  }
}

/** 직렬화한 결과에서 금지 키를 찾는다 (중첩·배열 포함) */
export function scanForbidden(payload: unknown): string[] {
  const found = new Set<string>();
  let json: string;
  try {
    json = JSON.stringify(payload);
  } catch {
    return ["<직렬화 불가>"];
  }
  for (const m of json.matchAll(/"([^"\\]+)"\s*:/g)) if (FORBIDDEN.has(norm(m[1]))) found.add(m[1]);
  return [...found];
}

/** 시각 → 시간 단위 버킷 (KST) */
export function toBucket(d: Date): string {
  const kst = new Date(d.getTime() + 9 * 3_600_000);
  return kst.toISOString().slice(0, 13);
}

/** 아이 개월 수 → 연령대 (임신 중이면 PREGNANT) */
export function ageGroupOf(childAgeMonths: number | null, pregnant = false): (typeof AGE_GROUPS)[number] {
  if (pregnant || childAgeMonths === null) return "PREGNANT";
  const y = Math.floor(childAgeMonths / 12);
  return y >= 6 ? "AGE_6P" : (`AGE_${Math.max(0, y)}` as (typeof AGE_GROUPS)[number]);
}

/** 격리 저장소 (앱 DB 와 다른 스키마·계정). 구현체는 PII 컬럼 자체를 만들지 않는다 */
export interface B2GSink {
  write(e: B2GEvent & { receivedAt: string }): Promise<void>;
  list(since?: Date): Promise<(B2GEvent & { receivedAt: string })[]>;
  deleteBefore(cutoff: Date): Promise<number>;
}

export type Alarm = (reason: string, detail: { keys?: string[]; issues?: string[] }) => void;
const defaultAlarm: Alarm = (reason, detail) => console.error("[B2G ALARM]", reason, detail);

/** 적재기: 검사 → 거부면 알람 + 던짐, 통과면 격리 저장소에 쓴다 */
export function createAnalyticsLogger(sink: B2GSink, alarm: Alarm = defaultAlarm, now = () => new Date()) {
  return {
    async log(payload: unknown): Promise<B2GEvent> {
      const bad = scanForbidden(payload);
      if (bad.length) {
        alarm("forbidden_keys", { keys: bad });
        throw new B2GRejectedError(`금지 필드 ${bad.join(", ")}`);
      }
      const parsed = B2GEvent.safeParse(payload);
      if (!parsed.success) {
        const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
        alarm("schema", { issues });
        throw new B2GRejectedError(issues.join("; "));
      }
      await sink.write({ ...parsed.data, receivedAt: now().toISOString() });
      return parsed.data;
    },
  };
}

export interface AggregateCell {
  month: string; // YYYY-MM
  regionCode: string;
  serviceId: string;
  stage: B2GEvent["stage"];
  outcome: B2GEvent["outcome"];
  dropCategory: B2GEvent["dropCategory"];
  dropReason: B2GEvent["dropReason"];
  count: number | null; // k 미만이면 null (비표시)
  suppressed: boolean;
}

/**
 * 월 × 지역 × 서비스 × 단계 × 이탈 사유 집계. 셀 건수가 k(기본 5) 미만이면 숫자를 숨긴다.
 * (가정: 이벤트에 사용자 식별자가 없으므로 '셀당 사용자 수' 대신 이벤트 건수를 쓴다 — 보수적으로 같거나 크다)
 */
export function aggregate(events: B2GEvent[], k = 5): AggregateCell[] {
  const m = new Map<string, AggregateCell & { n: number }>();
  for (const e of events) {
    const month = e.timestampBucket.slice(0, 7);
    const key = [month, e.regionCode, e.serviceId, e.stage, e.outcome, e.dropCategory, e.dropReason].join("|");
    const c = m.get(key) ?? { month, regionCode: e.regionCode, serviceId: e.serviceId, stage: e.stage, outcome: e.outcome, dropCategory: e.dropCategory, dropReason: e.dropReason, count: 0, suppressed: false, n: 0 };
    c.n++;
    m.set(key, c);
  }
  return [...m.values()].map(({ n, ...c }) => ({ ...c, count: n < k ? null : n, suppressed: n < k }));
}

export const RETENTION_DAYS = 90;

/** 개별 이벤트 90일 보관 후 삭제 (집계는 별도 보존) */
export async function purgeOld(sink: B2GSink, now = new Date()): Promise<number> {
  return sink.deleteBefore(new Date(now.getTime() - RETENTION_DAYS * 86_400_000));
}

/** 테스트·로컬용 메모리 저장소 */
export function memorySink(): B2GSink & { rows: (B2GEvent & { receivedAt: string })[] } {
  const rows: (B2GEvent & { receivedAt: string })[] = [];
  return {
    rows,
    async write(e) {
      rows.push(e);
    },
    async list(since) {
      return since ? rows.filter((r) => r.receivedAt >= since.toISOString()) : [...rows];
    },
    async deleteBefore(cutoff) {
      const keep = rows.filter((r) => r.receivedAt >= cutoff.toISOString());
      const n = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return n;
    },
  };
}
