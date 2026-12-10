// 모든 유료 AI 호출의 단일 입구 (P1 최소 비용 안전장치).
//   킬스위치 → (사용자 작업) 질문 20/일·모델 호출 80/일·질문당 8회 → 전역 일·월 예산 원자적 예약
//   → [트랜잭션 밖] 모델 호출 → usageMetadata 로 정산 → 호출 기록(개인정보 없음)
// - 시스템 작업(구 요약·지식 색인)은 사용자 한도와 분리하되 전역 예산에 포함한다.
// - 시간 초과·응답 유실처럼 과금 여부를 모르면 예약을 그대로 두고(UNKNOWN) 자동으로 다시 부르지 않는다.
// - 호출 문맥(누가·무엇)은 AsyncLocalStorage 로 전달한다. 문맥 없는 호출은 거절 → 우회 경로를 막는다.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type { GenerateContentParameters, GenerateContentResponse } from "@google/genai";
import { EMBED_MODEL, rawEmbed, rawGenerate, type Embed } from "./gemini";
import { HttpError } from "./http";
import { readServerFlags } from "./flags";
import { costMilliWon, PRICE_VERSION, won } from "./pricing";
import { newId, store, type Tx } from "./store";

export type AiFeature = "chat" | "chat_embed" | "summary" | "knowledge_index" | "eval";
const USER_FEATURES: AiFeature[] = ["chat", "chat_embed"];

export interface AiContext {
  feature: AiFeature;
  /** 사용자 작업이면 필수 */
  uid?: string;
  /** 사용자 질문 1개 = 1턴 (도구 루프의 여러 요청이 같은 turnId) */
  turnId?: string;
  requestId?: string;
}

const als = new AsyncLocalStorage<AiContext>();
export function withAiContext<T>(ctx: AiContext, fn: () => Promise<T>): Promise<T> {
  return als.run(ctx, fn);
}

// --- 한도 (승인값 2026-12-09) ---
export const LIMITS = {
  userTurnsPerDay: 20,
  userCallsPerDay: 80,
  callsPerTurn: 8,
  /** AI 월 예산 20,000원(2026-12-09 승인, 전체 운영 목표 30,000원 안) = 일반 17,000 + 평가 2,000(기본 꺼짐) + 접수 확인 유보 1,000 */
  monthGeneralWon: Number(process.env.AI_MONTHLY_GENERAL_WON) || 17_000,
  monthEvalWon: Number(process.env.AI_MONTHLY_EVAL_WON) || 2_000,
  /** 한 호출 입력 상한(추정 토큰). 넘으면 부르지 않는다 */
  maxInputTokens: 100_000,
  /** maxOutputTokens 를 안 정한 호출의 예약용 출력 */
  defaultOutputTokens: 8192,
};
const DEFAULT_LIMITS = { ...LIMITS };
/** 테스트용: 한도 바꾸기 (null 이면 기본값) */
export function setAiLimitsForTests(patch: Partial<typeof LIMITS> | null) {
  Object.assign(LIMITS, DEFAULT_LIMITS, patch ?? {});
}

export const AI_BUDGET = "ai_budget";
export const AI_CALLS = "ai_calls";
export const AI_REQUESTS = "ai_requests";

export class AiLimitError extends HttpError {
  constructor(
    status: number,
    message: string,
    public readonly code: "KILL_SWITCH" | "USER_TURNS" | "USER_CALLS" | "TURN_CALLS" | "BUDGET_DAY" | "BUDGET_MONTH" | "INPUT_TOO_LARGE" | "NO_CONTEXT",
  ) {
    super(status, message);
  }
}

// --- 시간 (KST) ---
const kst = (d: Date) => new Date(d.getTime() + 9 * 3600_000);
export const dayKey = (d: Date) => kst(d).toISOString().slice(0, 10).replace(/-/g, "");
export const monthKey = (d: Date) => kst(d).toISOString().slice(0, 7).replace(/-/g, "");
function daysLeftInMonth(d: Date): number {
  const k = kst(d);
  const last = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() + 1, 0)).getUTCDate();
  return last - k.getUTCDate() + 1;
}

// --- 토큰 추정 (보수적): 한글 글자 ≈ 1토큰, 그 밖(영문·숫자·JSON 기호) ≈ 3글자에 1토큰 ---
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/g;
const tokensOf = (s: string) => {
  const h = s.match(HANGUL)?.length ?? 0;
  return h + (s.length - h) / 3;
};
export function estimateInputTokens(params: Pick<GenerateContentParameters, "contents" | "config">): number {
  let chars = 0;
  let media = 0;
  const walk = (v: unknown) => {
    if (typeof v === "string") chars += tokensOf(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.inlineData && typeof o.inlineData === "object") {
        const d = o.inlineData as { mimeType?: string; data?: string };
        const bytes = ((d.data?.length ?? 0) * 3) / 4;
        // 이미지 1장 ≈ 1,500, PDF 는 30KB 마다 한 쪽(≈ 600) 으로 넉넉히
        media += d.mimeType === "application/pdf" ? Math.ceil(bytes / 30_000) * 600 : 1500;
        return;
      }
      if (o.thoughtSignature) chars += 300; // 생각 서명(입력으로 다시 들어간다)
      for (const [k, x] of Object.entries(o)) if (k !== "thoughtSignature" && k !== "abortSignal") walk(x);
    }
  };
  walk(params.contents);
  const c = params.config as Record<string, unknown> | undefined;
  walk(c?.systemInstruction);
  walk(c?.tools);
  walk(c?.responseJsonSchema);
  return Math.ceil(chars) + media;
}

// --- 예약 문서 ---
interface Budget {
  spent: number; // 밀리원
  reserved: number;
  [k: string]: unknown;
}
interface UserDay {
  turns: Record<string, number>; // turnId → 그 턴의 호출 수
  calls: number;
  [k: string]: unknown;
}

const uidKey = (uid: string) => createHash("sha256").update(`ai:${uid}`).digest("hex").slice(0, 20);

interface Reservation {
  id: string;
  milli: number;
  month: string;
  day: string;
}

async function reserve(ctx: AiContext, model: string, estIn: number, estOut: number, now: Date): Promise<Reservation> {
  const milli = costMilliWon(model, { input: estIn, output: estOut });
  const month = monthKey(now);
  const day = dayKey(now);
  const isUser = USER_FEATURES.includes(ctx.feature);
  const isEval = ctx.feature === "eval";
  if (isUser && !ctx.uid) throw new AiLimitError(500, "AI 호출 문맥이 올바르지 않아요", "NO_CONTEXT");
  const id = newId();
  await store().transact(async (tx: Tx) => {
    const mId = `m_${month}${isEval ? "_eval" : ""}`;
    const dId = `d_${day}`;
    const uId = isUser ? `u_${day}_${uidKey(ctx.uid!)}` : null;
    const m = (await tx.get<Budget>(AI_BUDGET, mId)) ?? { spent: 0, reserved: 0 };
    const d = (await tx.get<Budget>(AI_BUDGET, dId)) ?? { spent: 0, reserved: 0 };
    const u = uId ? ((await tx.get<UserDay>(AI_BUDGET, uId)) ?? { turns: {}, calls: 0 }) : null;

    if (u) {
      const turn = ctx.turnId ?? "none";
      const turnCalls = u.turns[turn] ?? 0;
      if (turnCalls === 0 && Object.keys(u.turns).length >= LIMITS.userTurnsPerDay)
        throw new AiLimitError(429, `오늘 AI 상담 질문 ${LIMITS.userTurnsPerDay}개를 다 썼어요. 내일 다시 물어봐 주세요. 진행 중인 신청 확인과 공식 사이트 안내는 계속 쓸 수 있어요.`, "USER_TURNS");
      if (ctx.feature === "chat" && turnCalls >= LIMITS.callsPerTurn) throw new AiLimitError(429, "이 질문은 처리 단계가 너무 길어졌어요. 질문을 나눠 다시 물어봐 주세요.", "TURN_CALLS");
      if (u.calls >= LIMITS.userCallsPerDay)
        throw new AiLimitError(429, "오늘 AI 사용량을 다 썼어요. 내일 다시 이용해 주세요. 진행 중인 신청 확인과 공식 사이트 안내는 계속 쓸 수 있어요.", "USER_CALLS");
      // 질문당 8회는 상담 생성 호출만 센다 (상담 중 지식 검색 임베딩은 하루 80회에만 포함)
      if (ctx.feature === "chat") u.turns[turn] = turnCalls + 1;
      else u.turns[turn] = turnCalls;
      u.calls += 1;
    }

    const monthCap = (isEval ? LIMITS.monthEvalWon : LIMITS.monthGeneralWon) * 1000;
    if (m.spent + m.reserved + milli > monthCap)
      throw new AiLimitError(503, "이번 달 AI 사용 예산을 다 써서 AI 기능을 잠시 멈췄어요. 지도·혜택·신청 확인은 계속 쓸 수 있어요.", "BUDGET_MONTH");
    if (!isEval) {
      // 오늘 쓸 수 있는 몫 = (오늘 시작 시점 월 잔여) / (오늘 포함 남은 날)
      const startOfDayRemaining = monthCap - (m.spent + m.reserved) + (d.spent + d.reserved);
      const dayCap = Math.floor(startOfDayRemaining / daysLeftInMonth(now));
      if (d.spent + d.reserved + milli > dayCap)
        throw new AiLimitError(503, "오늘 AI 사용량이 많아 잠시 쉬어요. 내일 다시 이용해 주세요. 지도·혜택·신청 확인은 계속 쓸 수 있어요.", "BUDGET_DAY");
      tx.set(AI_BUDGET, dId, { ...d, reserved: d.reserved + milli, day });
    }
    tx.set(AI_BUDGET, mId, { ...m, reserved: m.reserved + milli, month });
    if (u && uId) tx.set(AI_BUDGET, uId, { ...u, day, expires_at: new Date(now.getTime() + 3 * 86_400_000) });
    tx.set(AI_CALLS, id, {
      state: "RESERVED",
      feature: ctx.feature,
      model,
      user: ctx.uid ? uidKey(ctx.uid) : null,
      turnId: ctx.turnId ?? null,
      reservedMilli: milli,
      estIn,
      estOut,
      priceVersion: PRICE_VERSION,
      month,
      day,
      at: now.toISOString(),
      expires_at: new Date(now.getTime() + 90 * 86_400_000),
    });
  });
  return { id, milli, month, day };
}

type Outcome =
  | { kind: "settled"; actualMilli: number; usage: Record<string, number | undefined>; estimated: boolean }
  | { kind: "released"; reason: string }
  | { kind: "unknown"; reason: string };

async function finish(r: Reservation, feature: AiFeature, o: Outcome) {
  await store().transact(async (tx) => {
    const mId = `m_${r.month}${feature === "eval" ? "_eval" : ""}`;
    const dId = `d_${r.day}`;
    const call = await tx.get<{ state: string } & Record<string, unknown>>(AI_CALLS, r.id);
    if (!call || call.state !== "RESERVED") return; // 같은 예약을 두 번 정산하지 않는다
    const m = (await tx.get<Budget>(AI_BUDGET, mId)) ?? { spent: 0, reserved: 0 };
    const d = feature === "eval" ? null : ((await tx.get<Budget>(AI_BUDGET, dId)) ?? { spent: 0, reserved: 0 });
    if (o.kind === "unknown") {
      // 과금 여부를 모른다 → 예약을 쓴 것으로 남긴다 (환급·재호출 없음)
      tx.set(AI_CALLS, r.id, { ...call, state: "UNKNOWN", reason: o.reason });
      return;
    }
    const spent = o.kind === "settled" ? o.actualMilli : 0;
    tx.set(AI_BUDGET, mId, { ...m, reserved: Math.max(0, m.reserved - r.milli), spent: m.spent + spent });
    if (d) tx.set(AI_BUDGET, dId, { ...d, reserved: Math.max(0, d.reserved - r.milli), spent: d.spent + spent });
    tx.set(AI_CALLS, r.id, {
      ...call,
      state: o.kind === "settled" ? "SETTLED" : "RELEASED",
      ...(o.kind === "settled" ? { actualMilli: o.actualMilli, usage: o.usage, estimatedUsage: o.estimated, overReserve: o.actualMilli > r.milli } : { reason: o.reason }),
    });
  });
}

/** 공급자가 요청을 받지 않았다고 확실한 오류(형식·권한·한도 4xx)만 예약을 푼다. 시간 초과·끊김·5xx 는 UNKNOWN */
function classifyError(e: unknown): Outcome {
  const status = (e as { status?: number; code?: number })?.status ?? (e as { code?: number })?.code;
  const name = (e as Error)?.name;
  if (typeof status === "number" && status >= 400 && status < 500 && status !== 408) return { kind: "released", reason: `http_${status}` };
  if (e instanceof HttpError) return { kind: "released", reason: "not_dispatched" };
  return { kind: "unknown", reason: name === "AbortError" || name === "TimeoutError" ? "timeout" : "error" };
}

async function guard(): Promise<AiContext> {
  const ctx = als.getStore();
  if (!ctx) throw new AiLimitError(500, "AI 호출 문맥이 없어요 (aiGateway 를 거치지 않은 호출)", "NO_CONTEXT");
  if (!(await readServerFlags()).ai) throw new AiLimitError(503, "AI 기능을 잠시 멈췄어요. 지도·혜택·신청 확인은 계속 쓸 수 있어요.", "KILL_SWITCH");
  if (ctx.feature === "eval" && process.env.AI_EVAL_ENABLED !== "true") throw new AiLimitError(503, "평가 호출이 꺼져 있어요", "KILL_SWITCH");
  return ctx;
}

/** 생성 호출 (상담·요약) */
export async function aiGenerate(params: GenerateContentParameters, now = new Date()): Promise<GenerateContentResponse> {
  const ctx = await guard();
  const estIn = estimateInputTokens(params);
  if (estIn > LIMITS.maxInputTokens) throw new AiLimitError(413, "대화가 너무 길어요. 새 대화를 시작해 주세요.", "INPUT_TOO_LARGE");
  const estOut = (params.config?.maxOutputTokens as number | undefined) ?? LIMITS.defaultOutputTokens;
  const r = await reserve(ctx, params.model, estIn, estOut, now);
  let res: GenerateContentResponse;
  try {
    res = await rawGenerate()(params);
  } catch (e) {
    await finish(r, ctx.feature, classifyError(e)).catch((x) => console.error("ai finish failed", x));
    throw e;
  }
  const u = res.usageMetadata;
  const input = (u?.promptTokenCount ?? 0) + (u?.toolUsePromptTokenCount ?? 0);
  const output = (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0);
  const estimated = !u || u.promptTokenCount === undefined;
  const actualMilli = estimated
    ? r.milli // 사용량이 안 오면 예약 금액을 그대로 쓴 것으로 (0 으로 가정하지 않는다)
    : costMilliWon(params.model, { input, cachedInput: u?.cachedContentTokenCount ?? 0, output });
  await finish(r, ctx.feature, {
    kind: "settled",
    actualMilli,
    estimated,
    usage: {
      prompt: u?.promptTokenCount,
      candidates: u?.candidatesTokenCount,
      thoughts: u?.thoughtsTokenCount,
      cached: u?.cachedContentTokenCount,
      toolUse: u?.toolUsePromptTokenCount,
      total: u?.totalTokenCount,
    },
  }).catch((x) => console.error("ai settle failed", x));
  return res;
}

/** 임베딩 호출 (지식 색인·질의). 응답에 토큰 수가 없어 추정치로 정산한다 */
export const aiEmbed: Embed = async (texts, task) => {
  const base = await guard();
  // 상담 중 검색 임베딩은 사용자 몫(chat_embed)으로, 그 밖은 문맥 그대로
  const ctx: AiContext = base.feature === "chat" ? { ...base, feature: "chat_embed" } : base;
  const now = new Date();
  const estIn = Math.ceil(texts.reduce((s, t) => s + tokensOf(t), 0));
  const r = await reserve(ctx, EMBED_MODEL(), estIn, 0, now);
  try {
    const out = await rawEmbed()(texts, task);
    await finish(r, ctx.feature, { kind: "settled", actualMilli: r.milli, estimated: true, usage: { prompt: estIn } }).catch((x) => console.error("ai settle failed", x));
    return out;
  } catch (e) {
    await finish(r, ctx.feature, classifyError(e)).catch((x) => console.error("ai finish failed", x));
    throw e;
  }
};

/** 같은 HTTP 요청(requestId)을 두 번 실행하지 않는다. 내용이 다르면 거절 */
/**
 * 탈퇴: AI 호출 기록을 이 회원과 끊는다. 비용 기록(ai_calls)은 예산 정산을 위해 남기되 회원 키를 지우고,
 * 회원별 하루 사용량(ai_budget u_*)·중복 요청 기록(ai_requests)은 지운다. (각각 TTL 90일·3일·1일로도 사라진다)
 */
export async function forgetAiUser(uid: string, now = new Date()): Promise<void> {
  const key = uidKey(uid);
  const s = store();
  for (const c of await s.list<Record<string, unknown>>(AI_CALLS, [["user", "==", key]])) {
    const { id, ...rest } = c;
    await s.set(AI_CALLS, id as string, { ...rest, user: null });
  }
  for (let i = 0; i <= 3; i++) await s.delete(AI_BUDGET, `u_${dayKey(new Date(now.getTime() - i * 86_400_000))}_${key}`);
  for (const r of await s.list(AI_REQUESTS, [["user", "==", key]])) await s.delete(AI_REQUESTS, r.id);
}

export async function claimRequest(uid: string, requestId: string, payload: unknown, now = new Date()): Promise<void> {
  if (!/^[\w-]{8,64}$/.test(requestId)) throw new HttpError(400, "요청 ID 가 올바르지 않아요");
  const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
  const id = `${uidKey(uid)}_${requestId}`;
  await store().transact(async (tx) => {
    const cur = await tx.get<{ digest: string }>(AI_REQUESTS, id);
    if (cur) throw new HttpError(409, cur.digest === digest ? "이미 처리 중이거나 처리한 요청이에요" : "같은 요청 ID 로 다른 내용을 보냈어요");
    tx.set(AI_REQUESTS, id, { digest, user: uidKey(uid), at: now.toISOString(), expires_at: new Date(now.getTime() + 86_400_000) });
  });
}

/** 보고용: 기간 사용량 */
export async function usageSummary(month: string) {
  const calls = await store().list<{ state: string; feature: string; actualMilli?: number; reservedMilli: number; usage?: Record<string, number> }>(AI_CALLS, [["month", "==", month]]);
  const by = new Map<string, { calls: number; won: number; prompt: number; output: number; unknown: number }>();
  for (const c of calls) {
    const b = by.get(c.feature) ?? { calls: 0, won: 0, prompt: 0, output: 0, unknown: 0 };
    b.calls++;
    b.won += won(c.actualMilli ?? (c.state === "UNKNOWN" ? c.reservedMilli : 0));
    b.prompt += c.usage?.prompt ?? 0;
    b.output += (c.usage?.candidates ?? 0) + (c.usage?.thoughts ?? 0);
    if (c.state === "UNKNOWN") b.unknown++;
    by.set(c.feature, b);
  }
  return Object.fromEntries(by);
}
