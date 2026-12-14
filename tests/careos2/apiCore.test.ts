// 공용 /api 호출 규칙: 서버 오류 문구·상태, 연결 실패 안내, 취소는 그대로
import { describe, expect, it } from "vitest";
import { createApi, OFFLINE_MESSAGE } from "@/lib/apiCore";

describe("createApi", () => {
  it("서버 오류는 서버 문구·status·code 를 담는다", async () => {
    const api = createApi(async () => new Response(JSON.stringify({ error: "없어요", code: "TIMEOUT" }), { status: 504 }));
    await expect(api("/x")).rejects.toMatchObject({ message: "없어요", status: 504, code: "TIMEOUT" });
  });
  it("연결 실패는 같은 안내(OFFLINE)로 바꾼다", async () => {
    const api = createApi(async () => {
      throw new TypeError("Network request failed");
    });
    await expect(api("/x")).rejects.toMatchObject({ message: OFFLINE_MESSAGE, code: "OFFLINE" });
  });
  it("화면이 취소한 요청과 다른 오류는 그대로 둔다", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const aborted = createApi(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(aborted("/x", { signal: ctrl.signal })).rejects.toThrow("fetch failed");
    const other = createApi(async () => {
      throw new Error("앱 검사 실패");
    });
    await expect(other("/x")).rejects.toThrow("앱 검사 실패");
  });
});

import { compareVersions, updateNotice } from "@/lib/appVersion";
describe("앱 버전 안내", () => {
  it("버전 비교와 필수·선택 안내", () => {
    expect(compareVersions("1.2.10", "1.2.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(updateNotice("1.0.0", { min: "1.1.0", latest: "1.2.0" })).toBe("required");
    expect(updateNotice("1.1.5", { min: "1.1.0", latest: "1.2.0" })).toBe("available");
    expect(updateNotice("1.2.0", { min: "1.1.0", latest: "1.2.0" })).toBeNull();
    expect(updateNotice("1.0.0", { min: null, latest: null })).toBeNull();
    expect(updateNotice("1.0.0", { min: "abc", latest: null })).toBeNull();
  });
});
