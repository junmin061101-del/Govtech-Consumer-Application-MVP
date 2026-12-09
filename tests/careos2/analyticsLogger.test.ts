import { describe, expect, it, vi } from "vitest";
import { ageGroupOf, aggregate, B2GRejectedError, createAnalyticsLogger, memorySink, purgeOld, scanForbidden, toBucket } from "@/b2g/analyticsLogger";

const ev = (over: Record<string, unknown> = {}) => ({
  regionCode: "11590",
  serviceId: "134200005012",
  stage: "CHECK",
  outcome: "CANCELLED",
  dropCategory: "INELIGIBLE",
  dropReason: "INCOME",
  ageGroup: "AGE_1",
  timestampBucket: "2026-12-08T14",
  ...over,
});

describe("b2g/analyticsLogger", () => {
  it("정상 이벤트는 격리 저장소에 적재", async () => {
    const sink = memorySink();
    await createAnalyticsLogger(sink).log(ev());
    expect(sink.rows).toHaveLength(1);
    expect(Object.keys(sink.rows[0]).sort()).toEqual(["ageGroup", "dropCategory", "dropReason", "outcome", "receivedAt", "regionCode", "serviceId", "stage", "timestampBucket"]);
  });

  it("금지 키가 있으면 거부 + 알람 (중첩·표기 변형 포함, 조용히 지우지 않는다)", async () => {
    for (const extra of [{ userId: "u1" }, { meta: { session_id: "s" } }, { list: [{ Phone: "010" }] }, { ip: "1.2.3.4" }, { conversationText: "..." }]) {
      const sink = memorySink();
      const alarm = vi.fn();
      await expect(createAnalyticsLogger(sink, alarm).log({ ...ev(), ...extra })).rejects.toThrow(B2GRejectedError);
      expect(alarm).toHaveBeenCalledWith("forbidden_keys", expect.anything());
      expect(sink.rows).toHaveLength(0);
    }
    expect(scanForbidden({ a: { birth_date: 1 } })).toEqual(["birth_date"]);
  });

  it(".strict(): 정의하지 않은 필드·형식 오류도 거부", async () => {
    const alarm = vi.fn();
    const log = createAnalyticsLogger(memorySink(), alarm).log;
    await expect(log({ ...ev(), extra: 1 })).rejects.toThrow(B2GRejectedError);
    await expect(log(ev({ regionCode: "1159" }))).rejects.toThrow(B2GRejectedError);
    await expect(log(ev({ timestampBucket: "2026-12-08T14:05" }))).rejects.toThrow(B2GRejectedError);
    await expect(log(ev({ dropReason: "OTHER" }))).rejects.toThrow(B2GRejectedError);
    expect(alarm).toHaveBeenCalledTimes(4);
  });

  it("k<5 셀은 숫자를 숨기고, 월 단위로 묶는다", () => {
    const events = [
      ...Array.from({ length: 5 }, () => ev()),
      ...Array.from({ length: 3 }, () => ev({ dropCategory: "USER_STOPPED", dropReason: "DOC_MISSING" })),
      ev({ timestampBucket: "2026-11-02T09" }),
    ] as never[];
    const cells = aggregate(events);
    expect(cells.find((c) => c.month === "2026-12" && c.dropReason === "INCOME")).toMatchObject({ count: 5, suppressed: false });
    expect(cells.find((c) => c.dropReason === "DOC_MISSING")).toMatchObject({ count: null, suppressed: true });
    expect(cells.find((c) => c.month === "2026-11")).toMatchObject({ count: null, suppressed: true });
  });

  it("개별 이벤트는 90일 뒤 삭제, 시간 버킷·연령대 변환", async () => {
    const sink = memorySink();
    let t = new Date("2026-08-01T00:00:00Z");
    const log = createAnalyticsLogger(sink, undefined, () => t).log;
    await log(ev());
    t = new Date("2026-12-01T00:00:00Z");
    await log(ev());
    expect(await purgeOld(sink, new Date("2026-12-08T00:00:00Z"))).toBe(1);
    expect(sink.rows).toHaveLength(1);
    expect(toBucket(new Date("2026-12-08T05:30:00Z"))).toBe("2026-12-08T14");
    expect([ageGroupOf(null, true), ageGroupOf(5), ageGroupOf(30), ageGroupOf(80)]).toEqual(["PREGNANT", "AGE_0", "AGE_2", "AGE_6P"]);
  });

  it("이탈 분류: 사유와 분류가 맞아야 하고, 기술 문제·결과 불명은 수요 포기와 따로", async () => {
    const sink = memorySink();
    const log = createAnalyticsLogger(sink, vi.fn()).log;
    await expect(log(ev({ outcome: "HANDED_OFF", dropCategory: "SYSTEM_ERROR", dropReason: "EXT_DISCONNECTED" }))).resolves.toBeTruthy();
    await expect(log(ev({ outcome: "UNKNOWN", dropCategory: "RESULT_UNKNOWN", dropReason: "RESULT_UNCONFIRMED", stage: "RECOVER" }))).resolves.toBeTruthy();
    await expect(log(ev({ outcome: "HANDED_OFF", dropCategory: "UNSUPPORTED_HANDOFF", dropReason: "SITE_UNSUPPORTED" }))).resolves.toBeTruthy();
    // 사유가 분류와 안 맞으면 거부 (예: 시스템 오류를 사용자 중단으로)
    await expect(log(ev({ dropCategory: "USER_STOPPED", dropReason: "EXT_DISCONNECTED" }))).rejects.toThrow(B2GRejectedError);
    // 결과 불명은 RESULT_UNKNOWN 으로만
    await expect(log(ev({ outcome: "UNKNOWN", dropCategory: "USER_STOPPED", dropReason: "USER_ABORT" }))).rejects.toThrow(B2GRejectedError);
    // 완료는 분류 NONE
    await expect(log(ev({ outcome: "COMPLETED", dropCategory: "INELIGIBLE", dropReason: "INCOME" }))).rejects.toThrow(B2GRejectedError);
    const cells = aggregate(sink.rows);
    expect(new Set(cells.map((c) => c.dropCategory))).toEqual(new Set(["SYSTEM_ERROR", "RESULT_UNKNOWN", "UNSUPPORTED_HANDOFF"]));
  });
});
