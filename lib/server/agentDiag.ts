// 상담 조회 진단 (서버 로그 한 줄). 왜 못 찾았는지 갈래만 남긴다.
// 남기는 것: 도구 · 결과 갈래 · 일치 방식 · 후보 수 구간 · 링크 종류 · 오류 종류.
// 남기지 않는 것: 질문 글, 찾은 이름, 회원·가족 정보, 신청 내역, 접수번호.
export type DiagTool = "find_benefit" | "find_facility" | "match_benefits";

const bucket = (n: number) => (n === 0 ? "0" : n === 1 ? "1" : n <= 5 ? "2-5" : n <= 8 ? "6-8" : "9+");

export function logLookup(tool: DiagTool, d: { status: string; match?: string | null; count: number; link?: string; error?: string }) {
  if (process.env.NODE_ENV === "test" && !process.env.AGENT_DIAG) return;
  console.info(JSON.stringify({ ev: "agent_lookup", tool, status: d.status, match: d.match ?? null, count: bucket(d.count), link: d.link ?? null, error: d.error ?? null }));
}
