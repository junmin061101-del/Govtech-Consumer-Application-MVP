// P4: 질문별 도구·지시 묶음 + 오래된 대화 줄이기 (모델 호출 없음)
import type { Content } from "@google/genai";
import { describe, expect, it } from "vitest";
import { prepareCall, SYSTEM, TOOLS } from "@/lib/server/agent";
import { compactHistory, GROUPS, KEEP_TURNS, OLD_TURNS, selectGroups, turnStarts } from "@/lib/server/agentPrompt";

const HEADER = "[오늘 2026-12-09(수) · 현재 위치: 사용 안 함]\n";
const q = (text: string, extra: Content["parts"] = []): Content => ({ role: "user", parts: [{ text: HEADER + text }, ...(extra ?? [])] });
const a = (text: string): Content => ({ role: "model", parts: [{ text }] });
const call = (name: string): Content => ({ role: "model", parts: [{ functionCall: { id: name, name, args: {} }, thoughtSignature: "sig" }] });
const result = (name: string, payload: unknown = { big: "x".repeat(3000) }): Content => ({
  role: "user",
  parts: [{ functionResponse: { id: name, name, response: payload as Record<string, unknown> } }],
});
const groups = (h: Content[]) => [...selectGroups(h)].sort();
const fullSize = SYSTEM.length + JSON.stringify(TOOLS).length;
const callSize = (h: Content[]) => {
  const c = prepareCall(h);
  return c.systemInstruction.length + JSON.stringify(c.tools).length;
};

describe("질문에 맞는 묶음 고르기", () => {
  it("대표 질문", () => {
    expect(groups([q("노량진에서 평일 낮에 만 2세")])).toEqual(["facility"]);
    expect(groups([q("상도동 저녁 8시까지 하는 곳")])).toEqual(["facility"]);
    expect(groups([q("햇살어린이집 후기 어때?")])).toEqual(["facility", "reviews"]);
    expect(groups([q("아동수당이랑 부모급여 받을 수 있어?")])).toEqual(["benefits"]);
    expect(groups([q("내일 결석한다고 선생님께 메일 써 줘")])).toEqual(["email"]);
    expect(groups([q("아이사랑 등록대기 어떻게 해?")])).toContain("isarang");
  });

  it("어디에도 안 걸리면 전부 (기능이 빠지지 않게)", () => {
    expect(groups([q("안녕하세요")])).toEqual([...GROUPS].sort());
  });

  it("캡처·문서를 보내면 화면 안내 규칙 포함", () => {
    expect(groups([q("이거 뭐야", [{ inlineData: { mimeType: "image/jpeg", data: "QUJD" } }])])).toContain("isarang");
  });

  it("후속 질문은 앞선 질문에서 쓴 도구의 묶음을 이어받는다", () => {
    const h = [q("햇살어린이집 후기"), call("get_review_links"), result("get_review_links"), a("아래 버튼으로 볼 수 있어요"), q("그럼 거기 원장님은?")];
    expect(groups(h)).toContain("reviews");
  });

  it("한 질문 안 여러 단계에서 도구·지시가 바뀌지 않는다", () => {
    const h1 = [q("노량진 만 2세")];
    const h2 = [...h1, call("find_dong"), result("find_dong"), call("search_facilities"), result("search_facilities")];
    const c1 = prepareCall(h1);
    const c2 = prepareCall(h2);
    expect(c2.systemInstruction).toBe(c1.systemInstruction);
    expect(c2.tools.map((t) => t.name)).toEqual(c1.tools.map((t) => t.name));
  });

  it("고정분(지시 + 도구 설명) 크기: 시설 질문은 전체의 60% 미만", () => {
    expect(callSize([q("노량진에서 평일 낮에 만 2세")]) / fullSize).toBeLessThan(0.6);
    expect(callSize([q("아동수당 받을 수 있어?")]) / fullSize).toBeLessThan(0.5);
    expect(callSize([q("안녕하세요")])).toBe(fullSize);
  });
});

describe("오래된 대화 줄이기", () => {
  const turn = (i: number, attach = false): Content[] => [
    q(`질문 ${i} 노량진 어린이집`, attach ? [{ inlineData: { mimeType: "image/jpeg", data: "QUJD".repeat(1000) } }] : []),
    call("search_facilities"),
    result("search_facilities"),
    a(`답 ${i}`),
  ];

  it(`최근 ${KEEP_TURNS}개 질문은 그대로, 그 앞은 질문·답만 (도구 결과·첨부·서명 없음)`, () => {
    const h = [...turn(1, true), ...turn(2), ...turn(3), q("질문 4 마지막")];
    const c = compactHistory(h);
    // 그대로 남은 부분 = 질문 3(전체) + 질문 4
    expect(c.slice(-5)).toEqual(h.slice(-5));
    const old = c.slice(0, -5);
    expect(old).toHaveLength(4); // 질문 1·2 → 각각 user/model 한 쌍
    const s = JSON.stringify(old);
    expect(s).not.toMatch(/functionCall|functionResponse|thoughtSignature|inlineData|xxxx/);
    expect(s).toContain("질문 1");
    expect(s).toContain("[사진·파일 첨부]");
    expect(s).toContain("답 2");
  });

  it("역할이 user/model 로 번갈아 이어지고 user 로 끝난다, 질문 수가 많으면 앞부분은 뺀다", () => {
    const h: Content[] = [];
    for (let i = 1; i <= 12; i++) h.push(...turn(i));
    h.push(q("마지막"));
    const c = compactHistory(h);
    expect(c[0].role).toBe("user");
    expect(c.at(-1)!.role).toBe("user");
    expect(JSON.stringify(c[0])).toContain("생략");
    expect(turnStarts(c).length).toBeLessThanOrEqual(OLD_TURNS + KEEP_TURNS + 1);
    expect(JSON.stringify(c).length).toBeLessThan(JSON.stringify(h).length / 3);
  });

  it("질문이 적으면 그대로", () => {
    const h = [...turn(1), q("둘째")];
    expect(compactHistory(h)).toBe(h);
  });

  it("앱이 붙인 아이사랑 화면 요약은 오래된 질문에서 뺀다", () => {
    const screen: Content = { role: "user", parts: [{ text: `${HEADER}다음에 뭐 눌러?` }, { text: "[아이사랑 화면 정보] 로그인\n누를 수 있는 것: 로그인" }] };
    const h = [screen, a("로그인을 눌러요"), ...turn(2), q("셋째")];
    expect(JSON.stringify(compactHistory(h).slice(0, 2))).not.toContain("누를 수 있는 것");
  });
});
