// P1 최소 비용 안전장치 — 가짜 모델로만 검사 (유료 호출 없음)
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_BUDGET, AI_CALLS, aiEmbed, aiGenerate, claimRequest, dayKey, estimateInputTokens, LIMITS, monthKey, setAiLimitsForTests, withAiContext, type AiContext } from "@/lib/server/aiGateway";
import { setEmbedForTests, setGenerateForTests } from "@/lib/server/gemini";
import { costMilliWon } from "@/lib/server/pricing";
import { store } from "@/lib/server/store";
import { fresh } from "../helpers";

const MODEL = "gemini-3.8-flash";
const USAGE = { promptTokenCount: 5000, candidatesTokenCount: 300, thoughtsTokenCount: 100, totalTokenCount: 5400 };
const ok = (usage: object | null = USAGE) => (async () => ({ candidates: [{ content: { role: "model", parts: [{ text: "답" }] } }], ...(usage ? { usageMetadata: usage } : {}) })) as never;
const params = (text = "어린이집 알려줘") => ({ model: MODEL, contents: [{ role: "user", parts: [{ text }] }], config: { maxOutputTokens: 2048 } });
const chat = (turnId: string, uid = "parent-1"): AiContext => ({ feature: "chat", uid, turnId });
const call = (ctx: AiContext, now?: Date, p = params()) => withAiContext(ctx, () => aiGenerate(p as never, now));
const budget = (id: string) => store().get<{ spent: number; reserved: number }>(AI_BUDGET, id);
const NOW = new Date("2026-12-09T03:00:00Z"); // KST 12:00

beforeEach(() => {
  fresh();
  setGenerateForTests(ok());
  setEmbedForTests(async (texts) => texts.map(() => [1, 0, 0]));
  delete process.env.FEATURE_FLAGS;
});
afterEach(() => {
  setGenerateForTests(null);
  setEmbedForTests(null);
  setAiLimitsForTests(null);
  delete process.env.FEATURE_FLAGS;
});

describe("AI 게이트웨이 — 입구·킬스위치", () => {
  it("문맥 없이 부르면 거절 (게이트웨이를 거치지 않은 사용자 호출 차단)", async () => {
    await expect(aiGenerate(params() as never)).rejects.toMatchObject({ code: "NO_CONTEXT" });
  });

  it("킬스위치(ai=off)면 신규 유료 호출을 막고 모델을 부르지 않는다", async () => {
    let called = 0;
    setGenerateForTests((async () => (called++, {})) as never);
    process.env.FEATURE_FLAGS = "ai=off";
    await expect(call(chat("t1"))).rejects.toMatchObject({ code: "KILL_SWITCH", status: 503 });
    expect(called).toBe(0);
  });

  it("단가를 모르는 모델은 부르지 않는다 (무료로 가정하지 않음)", async () => {
    await expect(call(chat("t1"), NOW, { ...params(), model: "gemini-unknown" })).rejects.toThrow(/단가를 모르는/);
  });

  it("입력이 너무 크면 예약 없이 거절", async () => {
    await expect(call(chat("t1"), NOW, params("가".repeat(LIMITS.maxInputTokens + 10)))).rejects.toMatchObject({ code: "INPUT_TOO_LARGE" });
    expect(await budget(`m_${monthKey(NOW)}`)).toBeNull();
  });

  it("모델 SDK 직접 호출은 게이트웨이에만 있다", () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name) && /rawGenerate|rawEmbed|generateContent\(|embedContent\(/.test(fs.readFileSync(p, "utf8"))) hits.push(p.replace(/\\/g, "/"));
      }
    };
    for (const d of ["lib", "server", "functions/src", "eligibility", "agent", "adapters", "app", "components"]) if (fs.existsSync(d)) walk(d);
    expect(hits.sort()).toEqual(["lib/server/aiGateway.ts", "lib/server/gemini.ts"]);
  });
});

describe("사용자 한도 — 질문 20/일 · 호출 80/일 · 질문당 8회", () => {
  it("질문(turn)과 호출을 따로 센다: 한 질문의 도구 단계 여러 번 = 1질문", async () => {
    for (let i = 0; i < 3; i++) await call(chat("turn-a"), NOW);
    const u = (await store().list<{ turns: Record<string, number>; calls: number }>(AI_BUDGET)).find((d) => d.id.startsWith("u_"))!;
    expect(u.turns).toEqual({ "turn-a": 3 });
    expect(u.calls).toBe(3);
  });

  it("21번째 새 질문은 막고, 진행 중인 질문은 이어서 된다", async () => {
    setAiLimitsForTests({ monthGeneralWon: 1_000_000 });
    for (let i = 0; i < 20; i++) await call(chat(`turn-${i}`), NOW);
    await expect(call(chat("turn-20"), NOW)).rejects.toMatchObject({ code: "USER_TURNS", status: 429 });
    await expect(call(chat("turn-19"), NOW)).resolves.toBeTruthy();
  });

  it("질문당 상담 호출 8회까지 (지식 검색 임베딩은 질문당 상한에 안 들어감)", async () => {
    setAiLimitsForTests({ monthGeneralWon: 1_000_000 });
    for (let i = 0; i < 8; i++) await call(chat("long"), NOW);
    await expect(call(chat("long"), NOW)).rejects.toMatchObject({ code: "TURN_CALLS" });
    await expect(withAiContext(chat("long"), () => aiEmbed(["검색어"], "RETRIEVAL_QUERY"))).resolves.toHaveLength(1);
  });

  it("하루 모델 호출 80회 (임베딩 포함): 20질문 × 4회 = 80 → 다음 호출 막힘", async () => {
    setAiLimitsForTests({ monthGeneralWon: 1_000_000 }); // 사용자 한도만 보려고 전역 예산을 넉넉히
    for (let t = 0; t < 20; t++) for (let i = 0; i < 4; i++) await call(chat(`q${t}`), NOW);
    await expect(call(chat("q0"), NOW)).rejects.toMatchObject({ code: "USER_CALLS" });
    // aiEmbed 는 현재 시각을 쓴다 → 같은 날(NOW)로 시계를 맞춰야 한다 (KST 자정 넘어 돌리면 다음 날이 되던 문제)
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      await expect(withAiContext(chat("q0"), () => aiEmbed(["x"], "RETRIEVAL_QUERY"))).rejects.toMatchObject({ code: "USER_CALLS" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("사용자마다 따로, 날짜(KST)가 바뀌면 다시", async () => {
    setAiLimitsForTests({ monthGeneralWon: 1_000_000 });
    for (let i = 0; i < 20; i++) await call(chat(`t${i}`), NOW);
    await expect(call(chat("x", "parent-2"), NOW)).resolves.toBeTruthy();
    await expect(call(chat("next-day"), new Date("2026-12-09T15:30:00Z"))).resolves.toBeTruthy(); // KST 12-10 00:30
  });

  it("시스템 작업(구 요약·지식 색인)은 사용자 한도와 분리, 전역 예산에는 포함", async () => {
    for (let i = 0; i < 5; i++) await withAiContext({ feature: "summary" }, () => aiGenerate(params() as never, NOW));
    await withAiContext({ feature: "knowledge_index" }, () => aiEmbed(["문서"], "RETRIEVAL_DOCUMENT"));
    expect((await store().list(AI_BUDGET)).some((d) => d.id.startsWith("u_"))).toBe(false);
    expect((await budget(`m_${monthKey(NOW)}`))!.spent).toBeGreaterThan(0);
  });
});

describe("전역 예산 — 원자적 예약·정산", () => {
  it("기본 예산(일반 월 17,000원)에서 하루 몫이 먼저 닫힌다 — 보수 단가 기준 상담 호출 약 46회/일 (서비스 전체)", async () => {
    let ok = 0;
    for (let i = 0; i < 70; i++) {
      try {
        await call(chat(`g${i}`, `user-${i}`), NOW);
        ok++;
      } catch (e) {
        expect((e as { code: string }).code).toBe("BUDGET_DAY");
        break;
      }
    }
    expect(ok).toBeGreaterThanOrEqual(40);
    expect(ok).toBeLessThanOrEqual(52);
  });

  it("실제 사용량(usageMetadata)으로 정산: 예약은 풀리고 실제 금액만 남는다", async () => {
    await call(chat("t"), NOW);
    const m = (await budget(`m_${monthKey(NOW)}`))!;
    const d = (await budget(`d_${dayKey(NOW)}`))!;
    const expected = costMilliWon(MODEL, { input: 5000, output: 400 });
    expect(m).toMatchObject({ spent: expected, reserved: 0 });
    expect(d).toMatchObject({ spent: expected, reserved: 0 });
    const [c] = await store().list<Record<string, unknown>>(AI_CALLS);
    expect(c).toMatchObject({ state: "SETTLED", feature: "chat", model: MODEL, actualMilli: expected, usage: { prompt: 5000, candidates: 300, thoughts: 100 } });
    expect(JSON.stringify(c)).not.toContain("parent-1"); // 원 uid·대화 원문 없음
    expect(JSON.stringify(c)).not.toContain("어린이집");
  });

  it("사용량이 안 오면 예약 금액을 쓴 것으로 (0 으로 가정하지 않음)", async () => {
    setGenerateForTests(ok(null));
    await call(chat("t"), NOW);
    const [c] = await store().list<{ actualMilli: number; reservedMilli: number; estimatedUsage: boolean }>(AI_CALLS);
    expect(c.actualMilli).toBe(c.reservedMilli);
    expect(c.estimatedUsage).toBe(true);
  });

  it("동시에 몰려도 하루 예산을 넘겨 예약하지 않는다", async () => {
    const one = costMilliWon(MODEL, { input: estimateInputTokens(params() as never), output: 2048 });
    // 월 예산을 '오늘 몫이 예약 3건 반' 이 되게 맞춘다 (남은 날 23일: 12-09 ~ 12-31)
    setAiLimitsForTests({ monthGeneralWon: Math.floor((one * 3.5 * 23) / 1000) });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    setGenerateForTests((async () => (await gate, { usageMetadata: USAGE })) as never);
    const runs = Array.from({ length: 6 }, (_, i) => call(chat(`c${i}`, `p${i}`), NOW).then(() => "ok", (e) => e.code));
    await new Promise((r) => setTimeout(r, 30));
    release();
    const out = await Promise.all(runs);
    expect(out.filter((x) => x === "ok")).toHaveLength(3);
    expect(out.filter((x) => x === "BUDGET_DAY")).toHaveLength(3);
  });

  it("월 예산을 넘으면 막는다 (일 한도와 따로)", async () => {
    setAiLimitsForTests({ monthGeneralWon: 0 });
    await expect(call(chat("t"), NOW)).rejects.toMatchObject({ code: "BUDGET_MONTH", status: 503 });
  });

  it("달이 바뀌면 새 예산 (KST 기준: 12-31 23:30 과 01-01 00:30 은 다른 달)", async () => {
    await call(chat("a"), new Date("2026-12-31T14:30:00Z"));
    await call(chat("b"), new Date("2026-12-31T15:30:00Z"));
    expect(await budget("m_202612")).toMatchObject({ reserved: 0 });
    expect(await budget("m_202701")).toMatchObject({ reserved: 0 });
    expect((await budget("m_202701"))!.spent).toBeGreaterThan(0);
  });

  it("시간 초과·응답 유실은 과금 미확정(UNKNOWN): 예약을 유지하고 다시 부르지 않는다", async () => {
    let n = 0;
    setGenerateForTests((async () => {
      n++;
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    }) as never);
    await expect(call(chat("t"), NOW)).rejects.toThrow("aborted");
    expect(n).toBe(1);
    const [c] = await store().list<{ state: string; reason: string }>(AI_CALLS);
    expect(c).toMatchObject({ state: "UNKNOWN", reason: "timeout" });
    expect((await budget(`m_${monthKey(NOW)}`))!.reserved).toBeGreaterThan(0);
  });

  it("공급자가 거절한 요청(4xx)은 예약을 푼다", async () => {
    setGenerateForTests((async () => {
      throw Object.assign(new Error("bad request"), { status: 400 });
    }) as never);
    await expect(call(chat("t"), NOW)).rejects.toThrow("bad request");
    const [c] = await store().list<{ state: string }>(AI_CALLS);
    expect(c.state).toBe("RELEASED");
    expect(await budget(`m_${monthKey(NOW)}`)).toMatchObject({ reserved: 0, spent: 0 });
  });

  it("평가 호출은 기본으로 꺼져 있다 (별도 승인 예산)", async () => {
    await expect(withAiContext({ feature: "eval" }, () => aiGenerate(params() as never, NOW))).rejects.toMatchObject({ code: "KILL_SWITCH" });
  });
});

describe("중복 실행 방지 (requestId)", () => {
  it("같은 requestId 는 한 번만, 내용이 다르면 다른 안내", async () => {
    await claimRequest("parent-1", "req-00000001", { a: 1 }, NOW);
    await expect(claimRequest("parent-1", "req-00000001", { a: 1 }, NOW)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("이미") });
    await expect(claimRequest("parent-1", "req-00000001", { a: 2 }, NOW)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("다른 내용") });
    await expect(claimRequest("parent-2", "req-00000001", { a: 1 }, NOW)).resolves.toBeUndefined();
    await expect(claimRequest("parent-1", "x", {}, NOW)).rejects.toMatchObject({ status: 400 });
  });

  it("상담 API: 같은 요청을 두 번 보내면 두 번째는 409, 모델은 한 번만", async () => {
    const { POST } = await import("@/server/api/agent/route");
    const { req } = await import("../helpers");
    const { signup } = await import("@/lib/server/users");
    await signup("parent-1", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 20 }], interestDongs: ["1159051000"] });
    let n = 0;
    setGenerateForTests((async () => (n++, { candidates: [{ content: { role: "model", parts: [{ text: "답" }] } }], usageMetadata: USAGE })) as never);
    const body = { contents: [{ role: "user", parts: [{ text: "안녕" }] }], turnId: "turn-route-1", requestId: "req-route-0001" };
    expect((await POST(req("/api/agent", { uid: "parent-1", json: body }))).status).toBe(200);
    expect((await POST(req("/api/agent", { uid: "parent-1", json: body }))).status).toBe(409);
    expect(n).toBe(1);
  });
});
