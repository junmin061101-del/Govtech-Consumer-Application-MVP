import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { parseGuide } from "@/lib/applyGuide";

/** AI 상담 지식 검색(knowledge.ts)이 읽는 공통 안내 문서 */
const guide = (id: string) => parseGuide(fs.readFileSync(`content/apply-guides/${id}.md`, "utf8"), id);

describe("안내 문서 (AI 상담 검색 원천)", () => {
  it("모든 공통 문서에 출처·기준일·신청 창구가 있다", () => {
    for (const id of ["daycare", "kindergarten", "school-age"]) {
      const g = guide(id);
      expect(g.source, id).toBeTruthy();
      expect(g.asOf, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(g.channels.length, id).toBeGreaterThan(0);
      expect(g.priorities.length, id).toBeGreaterThan(0);
      // 서류의 when 은 그 문서의 우선순위 ID 만 가리킨다
      const ids = new Set(g.priorities.map((p) => p.id));
      expect(g.documents.flatMap((d) => d.when).every((w) => ids.has(w)), id).toBe(true);
    }
    expect(guide("daycare").channels[0].url).toBe("https://www.childcare.go.kr/?menuno=175");
  });

  it("구별 문서 머리말(sigungu_code·검토 여부)과 연락처를 읽는다", () => {
    const g = parseGuide("---\nsigungu_code: 11590\ntitle: 동작구\nreviewed: true\n---\n## 구청 연락처\n- {c1} 보육팀\n");
    expect(g).toMatchObject({ sigunguCode: "11590", reviewed: true, contacts: [{ id: "c1", text: "보육팀", when: [] }] });
  });
});
