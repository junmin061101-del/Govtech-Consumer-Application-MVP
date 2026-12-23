// AI 상담 대화 화면 공통 규칙 (웹 components/AgentChat · 모바일 앱 공용, 순수 값).
// 대화 기록은 기기(웹 탭·앱 메모리)에만 두고 서버는 저장하지 않는다. 매 요청에 기록 전체를 다시 보내고, 기록은 덧붙이기만 한다
// (Gemini 응답의 thoughtSignature 가 앞선 대화와 이어져 있어 중간을 고치면 안 된다).
import type { AgentTopic } from "./benefits";
import { isApplyCard, isRecordCard, type ApplyCard, type RecordCard } from "./applySites";
import { reviewLinks } from "./reviewLinks";

/** 질문 하나에서 도구 단계를 반복하는 최대 횟수 */
export const MAX_STEPS = 8;
/** 대화당 사진·파일 수 — 서버(lib/server/agent.ts MAX_IMAGES)와 같은 값 */
export const MAX_SHOTS = 3;

// Gemini 대화 형식 (role: user | model, parts)
export type Part = {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
  functionResponse?: unknown;
  inlineData?: { mimeType: string; data: string };
  [k: string]: unknown;
};
export type Msg = { role: "user" | "model"; parts: Part[] };

export const SUGGESTIONS = [
  "부모급여 신청 방법이랑 필요한 서류 알려줘",
  "내 주변에서 평일 저녁 8시까지 맡길 수 있는 곳 찾아줘",
  "지금 자리 있는 어린이집 알려줘",
  "아이돌봄 서비스는 어떻게 신청해?",
  "아이사랑 등록대기 신청 같이 해줘",
];

/** 대상(지도·혜택에서 넘어옴)별 첫 질문 예시 */
export const topicSuggestions = (t: AgentTopic) =>
  t.action === "apply" ? ["신청 방법 알려줘", "필요한 서류가 뭐야?", "신청 준비 시작할래"] : ["우리 집이 받을 수 있는지 확인해줘", "선정 기준 알려줘", "필요한 서류가 뭐야?"];

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/** 현재 위치 (행정동 단위 + 대략 좌표) */
export interface HereLike {
  emdCode: string;
  label: string;
  lat: number;
  lng: number;
}

/** 앱이 메시지 앞에 붙이는 정보 줄. AI 는 이 줄로 오늘 날짜·현재 위치(·신청 대상)를 안다 (화면에는 숨긴다) */
export function contextLine(here: HereLike | null, topic: AgentTopic | null = null, now = new Date()) {
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const loc = here ? `현재 위치: ${here.label} (행정동 ${here.emdCode}, 대략 좌표 ${here.lat.toFixed(3)},${here.lng.toFixed(3)})` : "현재 위치: 사용 안 함";
  const t = topic ? ` · 대상: ${topic.targetType === "benefit" ? "혜택" : "시설"} ${topic.targetId} "${topic.name}" (${topic.action === "apply" ? "신청하고 싶어함" : "자격 확인 원함"})` : "";
  return `[오늘 ${ymd}(${WEEK[now.getDay()]}) · ${loc}${t}]`;
}
export const CONTEXT_RE = /^\[오늘 [^\]]*\]\n?/;
export const PAGE_INFO_RE = /^\[아이사랑 화면 정보\]/;

export const TOOL_LABELS: Record<string, string> = {
  get_my_profile: "프로필 확인",
  find_dong: "동네 찾기",
  search_facilities: "시설 검색",
  search_knowledge: "안내 문서 검색",
  list_my_alerts: "알림 확인",
  get_review_links: "후기 링크 찾기",
  draft_email: "메일 초안 쓰기",
  isarang_guide: "아이사랑 안내 준비",
  create_vacancy_alert: "빈자리 알림 등록",
  find_benefit: "혜택 이름으로 찾기",
  find_facility: "시설 이름으로 찾기",
  match_benefits: "받을 수 있는 혜택 찾기",
  get_official_requirements: "공식 신청 조건 확인",
  start_application: "신청 준비",
  show_apply_link: "공식 신청 페이지 준비",
  record_application: "신청 기록",
  track_application: "신청 상태 확인",
};

export type ReviewLinkView = { label: string; url: string };

/** get_review_links 도구 결과(시설 이름·주소) → 버튼용 링크. 링크는 지도 화면과 같은 규칙으로 앱이 만든다 */
export function reviewLinksOf(p: Part): { facility: string; address: string; links: ReviewLinkView[] } | null {
  const fr = p.functionResponse as { name?: string; response?: { facility?: unknown; address?: unknown } } | undefined;
  if (fr?.name !== "get_review_links" || typeof fr.response?.facility !== "string" || !fr.response.facility) return null;
  const name = fr.response.facility;
  const address = typeof fr.response.address === "string" ? fr.response.address : "";
  return { facility: name, address, links: reviewLinks({ name, address }) };
}

/** show_apply_link·record_application 도구 결과 → 카드 (서버가 만든 값만. 모델이 쓴 주소는 쓰지 않는다) */
export function copilotCardOf(p: Part): ApplyCard | RecordCard | null {
  const fr = p.functionResponse as { name?: string; response?: unknown } | undefined;
  if (fr?.name === "show_apply_link" && isApplyCard(fr.response)) return fr.response;
  if (fr?.name === "record_application" && isRecordCard(fr.response)) return fr.response;
  return null;
}

/** 화면에 보이는 것: 사용자 질문, AI 의 글, 도구 사용 표시·카드. 도구 결과·사고 내용은 숨긴다 */
export type View = {
  key: string;
  kind: "user" | "assistant" | "tool" | "links" | "email" | "isarang" | "point" | "apply" | "record";
  apply?: ApplyCard;
  record?: RecordCard;
  pageInfo?: boolean;
  text: string;
  image?: { mimeType: string; data: string };
  task?: string;
  links?: ReviewLinkView[];
  address?: string;
  email?: { subject: string; body: string };
};

export function buildView(messages: Msg[]): View[] {
  return messages.flatMap((m, i): View[] => {
    if (m.role === "user") {
      // 후기 링크 도구의 결과는 버튼으로 바로 보여 준다 (AI 가 주소를 다시 쓰지 않게)
      const linkViews = m.parts.flatMap((p, j): View[] => {
        const links = reviewLinksOf(p);
        if (links) return [{ key: `l${i}-${j}`, kind: "links", text: links.facility, links: links.links, address: links.address }];
        const card = copilotCardOf(p);
        if (card?.card === "apply") return [{ key: `c${i}-${j}`, kind: "apply", text: card.target.name, apply: card }];
        if (card?.card === "record") return [{ key: `r${i}-${j}`, kind: "record", text: card.name, record: card }];
        return [];
      });
      if (linkViews.length) return linkViews;
      const info = m.parts.some((p) => p.text && PAGE_INFO_RE.test(p.text));
      const text = m.parts
        .filter((p) => !(p.text && PAGE_INFO_RE.test(p.text)))
        .map((p) => p.text ?? "")
        .join("")
        .replace(CONTEXT_RE, "")
        .trim();
      const img = m.parts.find((p) => p.inlineData)?.inlineData;
      return text || img || info ? [{ key: `u${i}`, kind: "user", text, image: img, pageInfo: info }] : [];
    }
    return m.parts.flatMap((p, j): View[] =>
      p.thought
        ? []
        : p.text?.trim()
          ? [{ key: `a${i}-${j}`, kind: "assistant", text: p.text }]
          : p.functionCall?.name === "point_on_isarang"
            ? [{ key: `p${i}-${j}`, kind: "point", text: String(p.functionCall.args?.text ?? "").slice(0, 60) }]
            : p.functionCall?.name === "isarang_guide"
              ? [{ key: `g${i}-${j}`, kind: "isarang", text: String(p.functionCall.args?.facility_name ?? "").slice(0, 60), task: String(p.functionCall.args?.task ?? "") }]
              : p.functionCall?.name === "draft_email"
                ? [
                    {
                      key: `e${i}-${j}`,
                      kind: "email",
                      text: String(p.functionCall.args?.facility_name ?? "").slice(0, 60),
                      email: { subject: String(p.functionCall.args?.subject ?? "").slice(0, 200), body: String(p.functionCall.args?.body ?? "").slice(0, 5000) },
                    },
                  ]
                : p.functionCall?.name
                  ? [{ key: `t${i}-${j}`, kind: "tool", text: TOOL_LABELS[p.functionCall.name] ?? p.functionCall.name }]
                  : [],
    );
  });
}

/** 지금까지 보낸 사진·파일 수 */
export const shotsUsed = (messages: Msg[]) => messages.reduce((n, m) => n + m.parts.filter((p) => p.inlineData).length, 0);

/** 답변에 들어 있는 출처 링크 (중복 제거, 앞 4개) → [주소, 이름] */
export const sourceLinks = (text: string): [string, string][] =>
  [...new Map([...text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => [m[2], m[1]])).entries()].slice(0, 4);

/** AI 답변의 간단한 마크다운 한 줄 → 종류. 제목(#)·구분선(---)·목록(- , 들여쓰기)·빈 줄·문단 */
export type RichLine = { kind: "blank" } | { kind: "rule" } | { kind: "heading"; text: string } | { kind: "bullet"; text: string; indent: boolean } | { kind: "para"; text: string; indent: boolean };
export function richLines(text: string): RichLine[] {
  return text.split("\n").map((line): RichLine => {
    const t = line.trim();
    if (!t) return { kind: "blank" };
    if (/^-{3,}$/.test(t)) return { kind: "rule" };
    const h = t.match(/^#{1,4}\s+(.*)$/);
    if (h) return { kind: "heading", text: h[1] };
    const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
    if (bullet) return { kind: "bullet", text: bullet[2], indent: Boolean(bullet[1]) };
    return { kind: "para", text: t, indent: /^\s+/.test(line) };
  });
}

/** 한 줄 안의 **굵게**, [링크](https://…). *기울임* 표시는 기호만 뺀다 */
export type InlineToken = { kind: "bold"; text: string } | { kind: "link"; text: string; url: string } | { kind: "text"; text: string };
export function inlineTokens(text: string): InlineToken[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g).map((p): InlineToken => {
    if (p.startsWith("**") && p.endsWith("**")) return { kind: "bold", text: p.slice(2, -2) };
    const link = p.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
    if (link) return { kind: "link", text: link[1], url: link[2] };
    return { kind: "text", text: p.replace(/(^|\s)\*([^*]+)\*(?=\s|$|[.,)])/g, "$1$2") };
  });
}

/** 시간 초과(서버 504 · Hosting 60초 초과)인가 */
export const isTimeout = (e: unknown) => (e as { code?: string }).code === "TIMEOUT" || (e as { status?: number }).status === 504;

/** 대화 아래 안내 (AI 답변 한계·개인정보·Gemini 전송·음성·보관) */
export function chatFootnote(opts: { speech: boolean; aiLog: boolean; speechBy?: string }) {
  return (
    "AI 답변은 틀릴 수 있어요. 빈자리는 공개자료 기준 추정이니 시설에 꼭 확인하고, 자격·입소 여부는 공식 창구에서 확인해 주세요. " +
    "아이 이름·연락처 같은 개인정보는 적지 마세요. 입력한 문장은 답변을 만들 때 Google Gemini(Vertex AI)로 보내요. " +
    (opts.speech ? `음성 입력은 ${opts.speechBy ?? "브라우저(Google·Apple 등)"}의 음성 인식으로 글자로 바뀌어요. ` : "") +
    (opts.aiLog ? "대화 내용 수집에 동의해서 개인정보를 가린 대화가 90일 보관돼요 (내 정보에서 끌 수 있어요)." : "대화 내용은 저장하지 않고, 누구인지 알 수 없는 통계만 남아요.")
  );
}
