import { afterEach, describe, expect, it } from "vitest";
import { memorySink } from "@/b2g/analyticsLogger";
import { b2gDaily, b2gDb, b2gSink, B2GUnavailableError, logB2G } from "@/lib/server/b2g";

const ev = (over: Record<string, unknown> = {}) => ({ regionCode: "11590", serviceId: "WLF00001188", stage: "WAIT_USER", outcome: "CANCELLED", dropCategory: "USER_STOPPED", dropReason: "AUTH_ABORT", ageGroup: "AGE_1", timestampBucket: "2026-12-08T10", ...over });
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("B2G 별도 프로젝트 저장소", () => {
  it("B2G_PROJECT_ID 가 없거나 앱 프로젝트와 같으면 열지 않는다 (앱 DB 로 대신 쓰지 않음)", () => {
    delete process.env.B2G_PROJECT_ID;
    expect(() => b2gDb()).toThrow(B2GUnavailableError);
    process.env.GCLOUD_PROJECT = "careos-dev-1103174";
    process.env.B2G_PROJECT_ID = "careos-dev-1103174";
    expect(() => b2gDb()).toThrow(/다른 프로젝트/);
  });

  it("에뮬레이터에선 메모리, 금지 키·스키마 밖 필드는 거부되고 사용자 흐름은 막지 않는다", async () => {
    delete process.env.B2G_PROJECT_ID;
    process.env.FIRESTORE_EMULATOR_HOST = "localhost:8080";
    expect(b2gSink()).not.toBeNull();
    expect(await logB2G(ev())).toBe(true);
    expect(await logB2G({ ...ev(), userId: "u1" })).toBe(false);
    expect(await logB2G({ ...ev(), extra: 1 })).toBe(false);
  });

  it("매일: 90일 지난 이벤트 삭제 + 집계(k<5 숨김)", async () => {
    const sink = memorySink();
    for (let i = 0; i < 6; i++) await sink.write({ ...(ev() as object), receivedAt: "2026-12-08T10:00:00.000Z" } as never);
    await sink.write({ ...(ev({ regionCode: "11110" }) as object), receivedAt: "2026-12-08T10:00:00.000Z" } as never);
    await sink.write({ ...(ev() as object), receivedAt: "2026-08-01T00:00:00.000Z" } as never);
    const r = await b2gDaily(new Date("2026-12-08T20:00:00Z"), { sink });
    expect(r).toEqual({ purged: 1, cells: 2, suppressed: 1 });
  });
});
