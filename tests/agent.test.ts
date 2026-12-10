import type { Content, GenerateContentParameters, GenerateContentResponse } from "@google/genai";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as agentRoute from "@/server/api/agent/route";
import { agentStep, findDongs, prepareCall, profileLine, routeModel, runTool, SYSTEM, TOOLS, validateHistory } from "@/lib/server/agent";
import { setEmbedForTests, setGenerateForTests } from "@/lib/server/gemini";
import { resetKnowledgeCacheForTests } from "@/lib/server/knowledge";
import { listAlerts } from "@/lib/server/alerts";
import { EVENTS, type DemandEvent } from "@/lib/server/events";
import { FACILITIES, locate } from "@/lib/server/facilities";
import { store } from "@/lib/server/store";
import { signup } from "@/lib/server/users";
import { normalizeRow } from "@/lib/normalize";
import { fresh, NORYANGJIN, req } from "./helpers";
import { withAiContext } from "@/lib/server/aiGateway";
/** 실제 라우트처럼 AI 호출 문맥 안에서 부른다 */
const chat = <T,>(fn: () => Promise<T>) => withAiContext({ feature: "chat", uid: "u-test", turnId: `t-${Math.random().toString(36).slice(2, 10)}` }, fn);

const UID = "dev:agent";

/** 테스트용 임베딩: 글자 bigram 해시 → 64차원. 비슷한 글은 가깝게 나온다 */
const fakeEmbed = async (texts: string[]) =>
  texts.map((t) => {
    const v = new Array(64).fill(0);
    const s = t.replace(/\s+/g, "");
    for (let i = 0; i < s.length - 1; i++) v[(s.charCodeAt(i) * 31 + s.charCodeAt(i + 1)) % 64] += 1;
    return v;
  });
const DONG = "1159051000"; // 노량진1동

type Params = GenerateContentParameters;
const reply = (parts: unknown[]) => ({ candidates: [{ content: { role: "model", parts } }] }) as unknown as GenerateContentResponse;

async function seed() {
  await signup(UID, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 30 }], interestDongs: [DONG] });
  const f = normalizeRow({ STCODE: "fac1", CRNAME: "햇살어린이집", CRSTATUSNAME: "정상", CRCAPAT: "20", CRCHCNT: "15", LA: String(NORYANGJIN.lat), LO: String(NORYANGJIN.lng), CLASS_CNT_02: 1, DATASTDRDT: new Date().toISOString().slice(0, 10) })!;
  const s = locate(f, new Date().toISOString())!;
  await store().set(FACILITIES, s.id, s);
}

describe("AI 상담 에이전트", () => {
  const calls: Params[] = [];
  beforeEach(async () => {
    fresh();
    calls.length = 0;
    await seed();
  });
  afterEach(() => {
    setGenerateForTests(null);
    setEmbedForTests(null);
    resetKnowledgeCacheForTests();
  });

  it("도구를 쓰면 실행 결과를 붙여 done=false, 다음 호출에서 답을 내면 done=true", async () => {
    const replies = [
      reply([
        {
          functionCall: { id: "t1", name: "search_facilities", args: { emd_code: DONG, age: 2, day: "weekday", start: "09:00", end: "17:00" } },
          thoughtSignature: "sig-1",
        },
      ]),
      reply([{ text: "햇살어린이집이 있어요." }]),
    ];
    setGenerateForTests(async (p) => {
      calls.push(p);
      return replies.shift()!;
    });

    let history: Content[] = [{ role: "user", parts: [{ text: "노량진에서 평일 낮에 만 2세" }] }];
    const s1 = await chat(() => agentStep(UID, history));
    expect(s1.done).toBe(false);
    expect(s1.tools).toEqual(["search_facilities"]);
    // 모델 응답은 thoughtSignature 까지 그대로 남긴다
    expect(s1.append[0].parts![0].thoughtSignature).toBe("sig-1");
    const fr = s1.append[1].parts![0].functionResponse!;
    expect(fr).toMatchObject({ id: "t1", name: "search_facilities" });
    expect(fr.response).toMatchObject({ match_count: 1, matches: [{ name: "햇살어린이집", status: "이용 가능" }] });

    history = [...history, ...s1.append];
    const s2 = await chat(() => agentStep(UID, history));
    expect(s2.done).toBe(true);
    // 기록은 덧붙이기만 하고, 한 질문 안에서는 시스템 지시·도구 목록이 같다 (P4: 질문에 필요한 묶음만)
    expect(calls[1].contents).toEqual(history);
    expect(calls[1].config?.systemInstruction).toBe(calls[0].config?.systemInstruction);
    expect(calls[1].config?.tools).toEqual(calls[0].config?.tools);
    const names = (calls[0].config?.tools as { functionDeclarations: { name: string }[] }[])[0].functionDeclarations.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["get_my_profile", "search_knowledge", "find_dong", "search_facilities"]));
    expect(names).not.toContain("draft_email");
    expect(names.length).toBeLessThan(TOOLS.length);
    expect(String(calls[0].config?.systemInstruction).length).toBeLessThan(SYSTEM.length);
    expect(calls[0].model).toBe("gemini-3.8-flash");

    // 에이전트 검색도 통계 이벤트로 남는다 (개인정보 없이)
    const [ev] = await store().list<DemandEvent>(EVENTS);
    expect(ev).toMatchObject({ event_type: "search_result", emd_code: DONG, target: "infant" });
  });

  it("빈자리 알림 도구는 실제로 등록하고, 한도를 넘으면 오류를 결과로 돌려준다", async () => {
    for (let i = 0; i < 3; i++) {
      const r = (await runTool(UID, "create_vacancy_alert", { type: "facility", facility_id: `f${i}`, facility_name: `시설${i}` })) as { ok: boolean };
      expect(r.ok).toBe(true);
    }
    const over = (await runTool(UID, "create_vacancy_alert", { type: "facility", facility_id: "f9", facility_name: "x" })) as { ok: boolean; error: string };
    expect(over).toMatchObject({ ok: false });
    expect(over.error).toMatch(/3개/);
    expect(await listAlerts(UID)).toHaveLength(3);
  });

  it("동네 이름 → 행정동, 프로필 읽기", async () => {
    const d = (await runTool(UID, "find_dong", { query: "노량진" })) as { matches: { emd_code: string; name: string }[] };
    expect(d.matches.map((m) => m.emd_code)).toContain(DONG);
    const p = (await runTool(UID, "get_my_profile", {})) as { children: { age_years: number }[]; interest_dongs: { name: string }[] };
    expect(p.children[0].age_years).toBe(2);
    expect(p.interest_dongs[0].name).toBe("동작구 노량진1동");
  });

  it("P4 단계 줄이기: 시설 검색에 동네 이름을 바로, 없으면 관심 지역, 여러 곳이면 되묻기", async () => {
    const byPlace = (await runTool(UID, "search_facilities", { place: "노량진", day: "weekday", start: "09:00", end: "16:00", age: 2 })) as { match_count: number };
    expect(byPlace.match_count).toBe(1);
    const byProfile = (await runTool(UID, "search_facilities", { day: "weekday", start: "09:00", end: "16:00", age: 2 })) as { match_count: number; area_source?: string };
    expect(byProfile.match_count).toBe(1);
    expect(byProfile.area_source).toBe("profile"); // 관심 지역 결과임을 표시
    expect(((await runTool(UID, "search_facilities", { place: "노량진", day: "weekday", start: "09:00", end: "16:00" })) as { area_source?: string }).area_source).toBeUndefined();
    const amb = (await runTool(UID, "search_facilities", { place: "중앙동", day: "weekday", start: "09:00", end: "16:00" })) as { ambiguous?: boolean; matches?: unknown[] };
    expect(amb.ambiguous).toBe(true);
    expect(amb.matches!.length).toBeGreaterThan(1);
    expect(await runTool(UID, "search_facilities", { place: "없는동네이름", day: "weekday", start: "09:00", end: "16:00" })).toHaveProperty("error");
  });

  it("동네 이름 찾기: 시·구 이름이 있으면 그 안에서, 번호 없는 이름은 번호 동까지 (평가에서 찾은 오류)", () => {
    const names = (q: string) => findDongs(q).map((x) => x.name);
    expect(names("수원 정자동").length).toBeGreaterThan(0);
    expect(names("수원 정자동").every((n) => n.includes("수원"))).toBe(true); // 성남 분당 정자동으로 새지 않는다
    expect(names("부산 해운대구 우동")[0]).toBe("부산 해운대구 우1동");
    expect(names("강남구 대치동").every((n) => n.startsWith("강남구 대치"))).toBe(true); // 안동 강남동 제외
    expect(names("노형동")[0]).toBe("제주 제주시 노형동");
    expect(names("고양 일산 주엽동")[0]).toMatch(/고양시 일산서구 주엽1동$/); // '일산'은 구 힌트, 일산1동 아님
    expect(names("성남 분당 정자동")[0]).toBe("경기 성남시 분당구 정자동");
    expect(names("인천 남동구 구월동")[0]).toMatch(/인천 남동구 구월1동$/);
    expect(names("경주황남동").every((n) => n.startsWith("경북 경주시"))).toBe(true);
    expect(names("광주 수완동")[0]).toMatch(/광산구 수완동$/); // 합친 시도(전남광주)의 '광주'
    expect(names("포항 양덕동")).toEqual([]); // 자료에 없는 동은 다른 도시(창원 양덕동)로 새지 않고 못 찾음
    expect(names("정자동").filter((n) => n.includes("성남") || n.includes("수원")).length).toBeGreaterThan(1);
    expect(findDongs("대구 북구 국우동")[0].name).toBe("대구 북구 국우동");
    expect(names("경주 황남동").every((n) => n.startsWith("경북 경주시"))).toBe(true);
  });

  it("검색 중심: 행정동 면적 중심이 아니라 그 동 시설들의 평균 위치 (넓은 동에서 0건 방지)", async () => {
    // 노량진1동 면적 중심에서 떨어진 곳에 시설 3곳(기본 1 + 2) → 도보 5분으로도 찾혀야 한다
    const far = NORYANGJIN; // 노량진1동 안, 면적 중심에서 약 600m
    for (let i = 0; i < 2; i++) {
      const f = normalizeRow({ STCODE: `far${i}`, CRNAME: `먼곳어린이집${i}`, CRSTATUSNAME: "정상", CRCAPAT: "20", CRCHCNT: "15", LA: String(far.lat + i * 0.0002), LO: String(far.lng), CLASS_CNT_02: 1, DATASTDRDT: new Date().toISOString().slice(0, 10) })!;
      const loc = locate(f, new Date().toISOString());
      if (loc?.emdCode === DONG) await store().set(FACILITIES, loc.id, loc);
    }
    const r = (await runTool(UID, "search_facilities", { emd_code: DONG, walk_min: 5, day: "weekday", start: "09:00", end: "16:00", age: 2 })) as { matches: { name: string }[] };
    expect(r.matches.map((m) => m.name).join()).toContain("먼곳어린이집");
    expect(r.matches.map((m) => m.name)).toContain("햇살어린이집");
    const r2 = (await runTool(UID, "search_facilities", { emd_code: DONG, day: "weekday", start: "09:00", end: "16:00" })) as { area: string; emd_code: string };
    expect(r2.area).toMatch(/노량진1동 중심/);
    expect(r2.emd_code).toBe(DONG);
  });

  it("P4: 회원 프로필 한 줄(연령·관심 지역만)을 지시에 붙여 get_my_profile 단계를 줄인다", async () => {
    const line = (await profileLine(UID))!;
    expect(line).toContain("만 2세");
    expect(line).toContain(`노량진1동(${DONG})`);
    expect(line).not.toMatch(/@|010|dev:agent/);
    const c = prepareCall([{ role: "user", parts: [{ text: "노량진 만 2세" }] }], line);
    expect(c.systemInstruction.endsWith(line)).toBe(true);
  });

  it("신청 안내는 지식 검색(RAG)으로 출처·기준일·검수 여부와 함께 돌려준다", async () => {
    setEmbedForTests(fakeEmbed);
    resetKnowledgeCacheForTests();
    const r = (await chat(() => runTool(UID, "search_knowledge", { query: "어린이집 신청 창구 아이사랑", kind: "daycare" }))) as {
      today: string;
      results: { title: string; source_url: string; as_of: string; reviewed: boolean; stale: boolean }[];
    };
    expect(r.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.results.length).toBeGreaterThan(0);
    expect(r.results[0]).toMatchObject({ title: "어린이집 입소 신청 안내", source_url: "https://www.childcare.go.kr", reviewed: false });
  });

  it("빈 응답이면 안내 문장으로 끝낸다 (다음 요청이 깨지지 않게)", async () => {
    setGenerateForTests(async () => ({ candidates: [] }) as unknown as GenerateContentResponse);
    const s = await chat(() => agentStep(UID, [{ role: "user", parts: [{ text: "?" }] }]));
    expect(s).toMatchObject({ done: true, append: [{ role: "model" }] });
    expect(s.append[0].parts![0].text).toBeTruthy();
  });

  it("시간 초과: AgentTimeoutError 로 알리고, 다시 시도는 짧은 답 모드(출력 상한·제한 시간·짧게 답하라는 지시)", async () => {
    const seen: Params[] = [];
    setGenerateForTests(async (p) => {
      seen.push(p);
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    });
    const { AgentTimeoutError, STEP_TIMEOUT_MS } = await import("@/lib/server/agent");
    const q = [{ role: "user", parts: [{ text: "동작구 어린이집 알려줘" }] }];
    await expect(chat(() => agentStep(UID, q))).rejects.toBeInstanceOf(AgentTimeoutError);
    expect(seen[0].config?.maxOutputTokens).toBe(2048);
    setGenerateForTests(async (p) => {
      seen.push(p);
      return reply([{ text: "짧은 답" }]);
    });
    const s = await chat(() => agentStep(UID, q, { retry: true }));
    expect(s).toMatchObject({ done: true });
    const r = seen.at(-1)!;
    expect(r.config?.maxOutputTokens).toBe(1024);
    expect(String(r.config?.systemInstruction)).toContain("시간 초과");
    expect(STEP_TIMEOUT_MS.first + 0).toBeLessThan(60_000); // Hosting 리라이트 60초 안
  });

  it("시간 초과가 아닌 오류는 그대로 (시간 초과로 둔갑하지 않음)", async () => {
    setGenerateForTests(async () => {
      throw Object.assign(new Error("boom"), { status: 500 });
    });
    const { AgentTimeoutError } = await import("@/lib/server/agent");
    await expect(chat(() => agentStep(UID, [{ role: "user", parts: [{ text: "?" }] }]))).rejects.not.toBeInstanceOf(AgentTimeoutError);
  });

  it("기록 형식 검사: 첫·마지막은 user, 너무 길면 새 대화", () => {
    const u = { role: "user", parts: [{ text: "x" }] };
    expect(() => validateHistory([])).toThrow();
    expect(() => validateHistory([{ role: "model", parts: [{ text: "x" }] }])).toThrow();
    expect(() => validateHistory([{ role: "system", parts: [{ text: "x" }] }])).toThrow();
    expect(() => validateHistory([{ role: "user", parts: [] }])).toThrow();
    expect(() => validateHistory(Array.from({ length: 81 }, () => u))).toThrow(/새 대화/);
    expect(validateHistory([u])).toHaveLength(1);
  });

  it("API: 회원만, 로컬(배포 전)에서는 503 으로 안내", async () => {
    const body = { contents: [{ role: "user", parts: [{ text: "hi" }] }] };
    expect((await agentRoute.POST(req("/api/agent", { json: body }))).status).toBe(401);
    expect((await agentRoute.POST(req("/api/agent", { uid: UID, json: body }))).status).toBe(503);
  });

  it("P4 평가 모드: 허용 목록 계정만, 비용은 평가 예산·저가 모델, 구청 기록에 안 남김", async () => {
    const body = { contents: [{ role: "user", parts: [{ text: "결석 메일 써 줘" }] }], evalModel: "lite" };
    expect((await agentRoute.POST(req("/api/agent", { uid: UID, json: body }))).status).toBe(403);
    process.env.AI_EVAL_UIDS = UID;
    // 평가 호출은 게이트웨이 스위치(AI_EVAL_ENABLED)도 켜야 한다
    expect((await agentRoute.POST(req("/api/agent", { uid: UID, json: body }))).status).toBe(503);
    process.env.AI_EVAL_ENABLED = "true";
    try {
      const seen: Params[] = [];
      setGenerateForTests(async (p) => {
        seen.push(p);
        return reply([{ text: "아래 카드에서 확인해 주세요." }]);
      });
      expect((await agentRoute.POST(req("/api/agent", { uid: UID, json: { ...body, evalModel: "gpt" } }))).status).toBe(400);
      const r = await agentRoute.POST(req("/api/agent", { uid: UID, json: body }));
      expect(r.status).toBe(200);
      expect(seen[0].model).toBe("gemini-3.5-flash-lite");
      const calls = await store().list<{ feature: string; model: string }>("ai_calls");
      expect(calls.at(-1)).toMatchObject({ feature: "eval" });
    } finally {
      delete process.env.AI_EVAL_UIDS;
      delete process.env.AI_EVAL_ENABLED;
    }
  });

  it("API: 모델 시간 초과면 504 + code TIMEOUT (화면이 한 번 다시 시도·'다시 시도' 버튼), retry 는 짧은 답 모드", async () => {
    const seen: Params[] = [];
    setGenerateForTests(async (p) => {
      seen.push(p);
      throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
    });
    const body = { contents: [{ role: "user", parts: [{ text: "동작구 어린이집" }] }] };
    const r = await agentRoute.POST(req("/api/agent", { uid: UID, json: body }));
    expect(r.status).toBe(504);
    expect(await r.json()).toMatchObject({ code: "TIMEOUT" });
    await agentRoute.POST(req("/api/agent", { uid: UID, json: { ...body, retry: true } }));
    expect(seen.at(-1)!.config?.maxOutputTokens).toBe(1024);
  });

  it("P4 라우팅: AI_LITE_GROUPS 에 든 묶음만 저가 모델, 섞이면 기본 모델, 기본은 끔", () => {
    const g = (...x: string[]) => new Set(x);
    expect(routeModel(g("email"))).toBe("gemini-3.8-flash");
    process.env.AI_LITE_GROUPS = "email,benefits";
    try {
      expect(routeModel(g("email"))).toBe("gemini-3.5-flash-lite");
      expect(routeModel(g("email", "benefits"))).toBe("gemini-3.5-flash-lite");
      expect(routeModel(g("email", "facility"))).toBe("gemini-3.8-flash");
      expect(prepareCall([{ role: "user", parts: [{ text: "내일 결석한다고 선생님께 메일 써 줘" }] }]).model).toBe("gemini-3.5-flash-lite");
    } finally {
      delete process.env.AI_LITE_GROUPS;
    }
  });
});
