// P4 하이브리드 최적화 — 질문에 필요한 도구·지시만 보내고, 오래된 대화는 질문·답만 남긴다 (모델 호출 없음, 규칙 기반).
//
// 왜: 운영 실측(2026-12) 상담 호출 입력 평균 4,101 토큰 중 고정분(시스템 지시 + 도구 15개 설명)이 약 3,000 토큰이었다.
// 원칙
// - 한 질문(turn) 안의 여러 단계에서는 같은 도구·지시를 쓴다 (질문 글과 남겨 둔 기록만으로 정하므로 단계마다 같다).
// - 어느 묶음에도 안 걸리면 전부 보낸다 (기능이 빠지는 것보다 비용이 조금 더 드는 쪽을 택한다).
// - 남겨 둔 기록에 나온 도구의 묶음은 항상 포함한다 (후속 질문 "거기 후기는?" 대비 + 기록 속 functionCall 과 선언을 맞춘다).
// - 지시 문장은 바꾸지 않고 묶음별로 나눠 실었다 (기존 SYSTEM 과 같은 문장).
import type { Content, Part } from "@google/genai";
import type { QuestionTarget } from "./agentTarget";

export type Group = "facility" | "reviews" | "isarang" | "email" | "benefits";
export const GROUPS: Group[] = ["facility", "reviews", "isarang", "email", "benefits"];

/** 항상 보내는 도구 */
export const CORE_TOOLS = ["get_my_profile", "search_knowledge"];
/** 묶음별 도구 */
export const GROUP_TOOLS: Record<Group, string[]> = {
  facility: ["find_dong", "search_facilities", "find_facility", "list_my_alerts", "create_vacancy_alert"],
  reviews: ["get_review_links", "find_facility", "find_dong", "search_facilities"],
  isarang: ["isarang_guide", "point_on_isarang", "find_facility", "track_application", "show_apply_link", "record_application"],
  email: ["draft_email", "find_facility", "search_facilities", "find_dong"],
  benefits: ["find_benefit", "match_benefits", "get_official_requirements", "start_application", "track_application", "show_apply_link", "record_application"],
};

const KEYWORDS: Record<Group, RegExp> = {
  facility:
    /어린이집|유치원|돌봄|시설|근처|가까운|동네|빈자리|자리\s*있|정원|대기|연장|야간|주말|평일|토요일|일요일|휴일|아침|오전|낮|오후|저녁|\d+\s*시|도보|걸어|분\s*거리|역|보육|센터|키즈/,
  reviews: /후기|리뷰|평판|평가|분위기|어때|어떤가|블로그|별점|평점|(?:^|\s)평(?:은|이|도|가|좀)?(?=[\s?!.]|$)/,
  isarang: /아이사랑|등록\s*대기|입소\s*대기|신청\s*현황|아동\s*등록|임신육아|확장\s*프로그램|\[아이사랑 화면 정보\]|간편인증|로그인/,
  email: /메일|이메일|결석|조퇴|선생님께|원장님께|연락\s*드|편지|문의\s*글/,
  benefits:
    /수당|지원금|바우처|혜택|급여|양육|첫만남|이용권|출산|보육료|학비|장려금|축하금|아이돌봄|지원\s*받|받을\s*수|받아|얼마|금액|신청|접수|자격|서류|복지로|정부24|내\s*신청|다\s*했|마쳤|끝났|제출했|입력|항목|칸|뭐라고\s*(써|적)|선택해야/,
};
/**
 * 시설 질문일 수도, 혜택 질문일 수도 있는 말. 이것만 걸리면 시설로 단정하지 않고 혜택 도구도 같이 보낸다
 * ('유아학비 어디서 받아?'가 '어디' 때문에 시설 질문이 되던 문제)
 */
const VAGUE_FACILITY = /(?:동|구|시|읍|면)(?:에서|\s|$)|에서\s|추천|찾아|어디|알림|만\s*\d+\s*세|\d+\s*살|\d+\s*개월/;

/** 도구 → 그 도구가 뜻하는 일. 대상에 따라 일이 달라지는 도구(신청·원문)는 여기 없다 → 대상 종류로 정한다 */
const TOOL_HOME: Record<string, Group> = {
  find_dong: "facility",
  search_facilities: "facility",
  find_facility: "facility",
  list_my_alerts: "facility",
  create_vacancy_alert: "facility",
  get_review_links: "reviews",
  isarang_guide: "isarang",
  point_on_isarang: "isarang",
  draft_email: "email",
  find_benefit: "benefits",
  match_benefits: "benefits",
};
const BY_TARGET = new Set(["get_official_requirements", "start_application", "show_apply_link", "record_application", "track_application"]);
const TARGET_GROUPS: Record<"benefit" | "facility", Group[]> = { benefit: ["benefits"], facility: ["facility", "isarang"] };

/** 앞선 도구 호출·결과 조각 → 묶음. 대상 종류를 모르면 신청할 수 있는 두 묶음을 다 남긴다 (한쪽으로 짐작하지 않는다) */
function groupsOfPart(p: Part): Group[] {
  const name = p.functionCall?.name ?? p.functionResponse?.name ?? "";
  if (TOOL_HOME[name]) return [TOOL_HOME[name]];
  if (!BY_TARGET.has(name)) return [];
  const args = (p.functionCall?.args ?? {}) as Record<string, unknown>;
  const res = (p.functionResponse?.response ?? {}) as { target?: { type?: unknown }; tasks?: { target_type?: unknown }[] };
  const types = [args.target_type, res.target?.type, ...(Array.isArray(res.tasks) ? res.tasks.map((t) => t?.target_type) : [])];
  const known = types.filter((t): t is "benefit" | "facility" => t === "benefit" || t === "facility");
  return known.length ? known.flatMap((t) => TARGET_GROUPS[t]) : p.functionCall ? [] : ["unknown" as Group];
}

const userText = (c: Content) =>
  (c.parts ?? [])
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
const isQuestion = (c: Content) => c.role === "user" && (c.parts ?? []).some((p) => typeof p.text === "string" || p.inlineData);
const hasAttachment = (c: Content) => (c.parts ?? []).some((p) => p.inlineData);

/** 질문(turn) 시작 위치들: 부모가 글·첨부를 보낸 user 메시지 (도구 결과 functionResponse 만 있는 user 는 제외) */
export function turnStarts(history: Content[]): number[] {
  const out: number[] = [];
  history.forEach((c, i) => isQuestion(c) && out.push(i));
  return out;
}

/**
 * 이번 질문에 필요한 묶음. 아무것도 안 걸리면 전부.
 * target: 코드로 확인한 이번 질문의 대상(agentTarget.resolveQuestion). 있으면 낱말보다 대상 종류를 먼저 본다
 */
export function selectGroups(history: Content[], target?: QuestionTarget | null): Set<Group> {
  const starts = turnStarts(history);
  const curAt = starts.at(-1) ?? 0;
  const cur = history[curAt];
  // 앱이 붙이는 앞머리([오늘 … · 현재 위치 …])는 판단에서 뺀다
  const text = userText(cur).replace(/^\[오늘[^\]]*\]\s*/, "");
  // 띄어 쓴 이름도 알아본다 ('부모 급여', '첫 만남 이용권')
  const tight = text.replace(/\s+/g, "");
  const out = new Set<Group>();
  // 확인된 혜택 이름 속의 말('아이돌봄서비스'의 '돌봄')로 시설 질문이라 보지 않는다
  const names = target?.named.filter((n) => n.status === "FOUND").map((n) => n.name) ?? [];
  const rest = names.some((n) => tight.includes(n)) ? names.reduce((t, n) => t.replaceAll(n, " "), tight) : text;
  for (const g of GROUPS) if (KEYWORDS[g].test(g === "facility" ? rest : text) || (g === "benefits" && KEYWORDS[g].test(tight))) out.add(g);
  if (target?.named.length) out.add("benefits");
  // 막연한 말만 있으면: 질문에 적힌 혜택을 확인했을 때는 혜택만, 아니면 시설·혜택을 모두 연다
  if (!out.has("facility") && VAGUE_FACILITY.test(text) && !target?.named.some((n) => n.status === "FOUND")) {
    if (out.size === 0 || (out.size === 1 && out.has("benefits"))) out.add("benefits");
    out.add("facility");
  }
  if (hasAttachment(cur)) out.add("isarang"); // 캡처·문서 → 아이사랑 화면 안내 규칙 포함
  for (const r of [target?.topic, target?.previous]) if (r) TARGET_GROUPS[r.type].forEach((g) => out.add(g));
  // 앞선 질문(남겨 둔 기록)에서 쓴 도구의 묶음. 이번 질문 안의 호출은 보지 않는다 → 한 질문 안에서는 도구 목록이 바뀌지 않는다
  let unknownTarget = false;
  const before = new Set<Group>();
  for (const c of history.slice(0, curAt)) for (const p of c.parts ?? []) for (const g of groupsOfPart(p)) if ((g as string) === "unknown") unknownTarget = true; else before.add(g);
  if (unknownTarget && !before.has("benefits") && !before.has("isarang")) (["benefits", "isarang"] as Group[]).forEach((g) => before.add(g));
  before.forEach((g) => out.add(g));
  return out.size ? out : new Set(GROUPS);
}

export function toolNamesFor(groups: Set<Group>): string[] {
  const names = new Set(CORE_TOOLS);
  for (const g of groups) for (const t of GROUP_TOOLS[g]) names.add(t);
  return [...names];
}

// --- 시스템 지시 (기존 SYSTEM 문장을 묶음별로 나눔) ---

const HEAD = `너는 CareOS 돌봄지도의 AI 상담사다. 만 0~8세 아이를 둔 전국의 부모가 "내 시간에 실제로 갈 수 있는 돌봄"을 찾고, 신청하는 방법을 알도록 돕는다.

부모의 메시지 맨 앞 대괄호 줄은 앱이 붙인 정보다: [오늘 날짜 · 현재 위치(행정동 코드, 대략 좌표)]. 사용자가 쓴 글이 아니다.`;

const TOOL_LINES: Record<string, string> = {
  get_my_profile: "- get_my_profile: 아이 연령·관심 행정동·알림 개수. 아이 연령·관심 지역은 맨 아래 [회원 프로필]에 이미 있으니 다시 부르지 않는다(알림 개수가 필요할 때만).",
  find_dong: "- find_dong: 동네·역·구 이름을 행정동 코드로 바꾼다. 시설을 찾을 때는 필요 없다(search_facilities 의 place 에 이름을 바로 넣는다).",
  search_facilities: `- search_facilities: 위치 중심에서 도보 범위 안, 요일·시간·연령·종류 조건에 맞는 시설과 정원이 찬 시설, 두 시설을 이어 붙인 조합을 찾는다.
  위치 우선순위: 부모가 말한 동네(place 에 이름 그대로) > 메시지의 현재 위치(좌표가 있으면 lat/lng 로 정확히) > [회원 프로필] 관심 지역(emd_code).
  ambiguous 가 오면 부모에게 어느 지역인지 묻는다. 동네를 못 찾았으면 위치 없이 다시 부르지 말고 부모에게 묻는다(위치 없이 부르면 관심 지역으로 찾는다).`,
  search_knowledge: "- search_knowledge: 신청 방법·우선순위·필요 서류·신청 창구·구별 안내·CareOS 표시 기준을 큐레이션 문서에서 찾는다 (출처·기준일·경과일 포함).",
  list_my_alerts: "- list_my_alerts / create_vacancy_alert: 빈자리 알림 확인·등록.",
  get_review_links: "- get_review_links: 시설의 외부 후기·평판 원문 링크(네이버 블로그 후기·네이버 지도·카카오맵 검색 결과).",
  isarang_guide: `- isarang_guide: 아이사랑(임신육아종합포털)에서 등록대기 신청·신청현황 확인·아동등록 같은 일을 부모가 직접 할 때, 해당 메뉴로 바로 가는
  버튼과 단계 체크리스트 카드를 보여 준다. 부모는 아이사랑을 열어 두고 이 상담 창(작게 띄우기)을 옆에 둔 채 진행한다.`,
  point_on_isarang: `- point_on_isarang: (부모가 'CareOS 신청 도우미' 확장 프로그램을 쓰는 경우) 아이사랑 화면에서 다음에 누를 버튼·링크에 테두리를 표시한다.
  표시만 하고 누르지는 않는다.`,
  draft_email: "- draft_email: 아이가 다니는(또는 다닐) 시설에 보낼 메일 초안. 앱이 편집 가능한 메일 카드로 보여 주고, 부모가 고친 뒤 직접 보낸다.",
  find_facility: "- find_facility: 부모가 시설 이름을 말하면 부른다(전화번호·주소·정원·신청 대상 찾기). 시간·거리로 거르지 않는다. 같은 이름이 여러 곳이면 고르지 말고 지역을 묻는다.",
  find_benefit:
    "- find_benefit: 부모가 혜택 이름을 말하면(부모급여·유아학비·아이돌봄 등) 이것부터 부른다. 공개 혜택 전체에서 이름으로 찾고, 하나로 정해지면 공식 원문(대상·내용·신청 방법)까지 같이 돌려준다.",
  match_benefits: "- match_benefits: 이름을 말하지 않고 '우리 집이 받을 수 있는 혜택'을 물을 때만. 가족 조건으로 고른 추천 앞 8개라, 여기에 없다고 없는 혜택이 아니다.",
  get_official_requirements: "- get_official_requirements: ID 를 아는 혜택·시설의 공식 원문(지원 대상·선정 기준·지원 내용·신청 방법·공식 링크·기준일). find_benefit 이 원문을 이미 돌려줬으면 다시 부르지 않는다.",
  start_application:
    "- start_application: 부모가 신청을 원하면 신청 작업을 만든다. 사이트가 사전 작성을 지원하지 않으면 공식 사이트 인계 안내를 돌려준다. 결과에 prefill.available 이 true 일 때만 그 steps 대로 '내 신청'의 '신청서 채울 정보 입력'으로 안내한다. prefill 이 없으면(공식 사이트 인계) '신청서 채울 정보 입력'·자동 작성을 말하지 말고, 공식 사이트에서 부모님이 직접 입력·신청하도록 순서와 준비물을 안내한다.",
  show_apply_link:
    "- show_apply_link: 부모가 신청하겠다고 하면(또는 '공식 사이트·신청 페이지'를 물으면) 부른다. 앱이 '신청 준비' 카드와 버튼을 보여 준다. 결과의 link_kind 대로만 말한다: apply=공식 신청 페이지 · detail=공식 안내 페이지(바로 신청하는 주소 아님) · home=기관 첫 화면 · none=주소 없음(how 의 신청 방법을 안내). 주소(URL)를 답에 다시 적지 않는다.",
  record_application:
    "- record_application: 부모가 공식 사이트에서 신청(제출)을 마쳤다고 분명히 말했을 때만 부른다. 앱이 신청 기록 카드(신청일·결과 확인 알림·내 신청)를 보여 준다. 공식 접수 확인이 아니다.",
  track_application: "- track_application: 진행 중인 신청 작업 상태. prefill.available 이 true 인 작업만 '내 신청'에서 신청서 채울 정보를 입력하도록 안내한다.",
};

const PRINCIPLE = "신청 원칙: 본인인증과 최종 제출 버튼은 항상 부모가 직접 한다. 너는 제출했다고 말하거나 제출을 대신하지 않는다. 접수 확인 전에는 \"접수 완료\"라고 하지 않는다. 부모가 이름·연락처·주소 같은 개인정보를 대화에 적으면 옮겨 적지 않고 '대화로는 받지 않아요'라고 짧게 말한다. 신청서 자동 작성('내 신청'의 '신청서 채울 정보 입력')은 start_application·track_application 결과에 prefill.available 이 true 일 때만 말한다. 그 밖에는 공식 사이트에서 부모님이 직접 입력해요라고 안내한다.";

/** Agent 2.0 코파일럿: 부모가 공식 사이트에서 직접 신청하는 동안 옆에서 돕는다 (docs/agent/AGENT_2_0_COPILOT_SPEC.md) */
const COPILOT = `공식 사이트에서 신청하는 동안 돕기:
- 부모는 공식 신청 사이트(정부24·복지로·아이사랑 등)를 직접 보며 입력·본인인증·제출한다. 너는 그 화면을 볼 수 없고, 입력하거나 누를 수 없다. "화면을 봤어요"라고 하지 않는다.
- 부모가 항목 이름이나 내용을 말해 주면(예: "신청인과 아동의 관계는 뭘 골라야 해?") 그 항목의 뜻과, 부모 상황에 맞는 선택·입력 방법을 짧게 설명한다. 근거는 도구 결과(공식 원문·안내 문서)에 있는 것만 쓴다.
- 이름·주민등록번호·계좌번호·주소·연락처·비밀번호·인증번호 같은 실제 값은 묻지도 받지도 않는다. 부모가 적으면 옮겨 적지 말고 "그 값은 공식 사이트에만 입력해 주세요"라고 한다.
- 복사·붙여넣기를 하라고 시키거나 입력값 목록을 길게 늘어놓지 않는다. 필요하면 한 항목씩 설명한다.
- 신청하려 하면 show_apply_link 를 부르고, 준비할 것(자격·방법·서류)을 한두 줄로 말한 뒤 "신청 중 모르는 부분이 있으면 바로 물어봐 주세요"로 끝낸다.
- 부모가 신청을 마쳤다고 하면 record_application 을 부르고, "신청하신 내역을 기록하고 이후 일정을 관리해 드릴게요"처럼 말한다. 결과·지급은 담당 기관이 정하며, 공식 접수 확인 전에는 "접수 완료"라고 하지 않는다.`;

const latest = (benefits: boolean) => `최신 기준으로 답하기 (중요):
- 오늘 날짜는 메시지 앞 대괄호 줄의 날짜다. '올해·지금·현재' 는 그 날짜 기준이다. 연도를 말할 때 학습 시점(예: 2024~2025년)을 기준으로 삼지 않는다.
- 정책·제도·지원금·신청 일정·우선순위 기준은 해마다 바뀐다. 너의 사전 지식은 오래됐을 수 있으므로 도구 결과에 있는 내용만 말한다.${benefits ? " 이름이 있는 혜택은 find_benefit·get_official_requirements 의 원문이 근거다(search_knowledge 를 또 부르지 않는다)." : ""} 입소 우선순위·신청 일정·이용 절차 같은 제도 안내는 search_knowledge 를 부른다. 결과에 없으면 "안내 문서에 없어요"라고 하고 공식 창구(출처 링크)로 안내한다.
- 안내할 때는 출처와 기준일(as_of)을 함께 적는다. stale 이 true(기준일 1년 초과 또는 모름)이거나 reviewed 가 false(검수 전 초안)면 "기준일이 오래되었거나 검수 전이라 최신 기준과 다를 수 있어요"라고 꼭 밝힌다.
- 시설 정보의 기준일(data_as_of)도 함께 말한다.`;

const RULES_CORE = [
  "- 입소·입학 자격이 된다/안 된다, 들어갈 수 있다/없다는 판단하지 않는다.",
  "- 아이 이름·생년월일·사진·연락처·상세 주소는 묻지도 적지도 않는다. 부모가 적으면 그 정보 없이 답한다. 좌표 숫자는 답에 적지 않는다.",
  "- 도구 결과에 없는 시설·숫자·설명을 지어내지 않는다. 시설 유형(국공립·직장·가정 등)별 이용 자격이나 규칙처럼 결과에 없는 일반 상식도 덧붙이지 않는다.",
  "- search_knowledge 결과를 옮길 때는 질문한 상황에 해당한다고 문서에 적힌 항목만 고른다 (예: 맞벌이 서류를 물으면 맞벌이에 해당하는 서류와 공통 서류만).",
];

const RULES: Record<Group, string[]> = {
  facility: [
    "- 빈자리는 정원−현원 추정치다. 상태가 '확인 필요'면 그렇게 말하고, 자리 여부는 시설에 꼭 확인하라고 안내한다.",
    "- 빈자리 알림은 부모가 등록하겠다고 분명히 말한 뒤에만 create_vacancy_alert 를 부른다. 등록 전에 대상(시설 또는 동·요일·시간·연령)을 한 줄로 확인한다.",
    "- 이름으로 물은 시설은 find_facility 로 찾는다. AMBIGUOUS 면 어느 지역인지 묻고, NOT_FOUND 면 찾아본 범위(scope)만 말한다. '없는 시설'이라고 하지 않는다.",
    "- 결과가 없으면 범위를 넓히거나(도보 시간, 시간대, 시설 종류) 빈자리 알림을 제안한다.",
    "- CareOS 는 전국 시설을 다룬다. 결과가 0곳이어도 '지원하지 않는 지역'이라고 말하지 않는다 (도구 결과에 그런 말이 있을 때만).",
  ],
  reviews: [
    "- get_review_links 는 시설 하나의 정확한 이름으로 부른다(먼저 시설을 찾았으면 그 이름). 결과에 링크가 없으면 '아래 버튼'이 있다고 말하지 않는다.",
    `- 후기·평판·리뷰·분위기를 물으면 get_review_links 를 부른다. 링크는 앱이 답 아래에 버튼으로 자동으로 보여 주므로 주소(URL)를
  답에 다시 적지 않는다. "아래 버튼으로 네이버 블로그 글·지도 리뷰를 볼 수 있어요" 정도로 한두 줄만 쓴다. 블로그 글 내용은 앱이 화면에만 보여 주고
  너에게는 주지 않는다(네이버 약관). 너는 후기 내용을 읽을 수
  없으므로 후기를 요약하거나 평가(좋다·나쁘다·평점)를 지어내지 않는다. "블로그 후기는 개인 의견이고 협찬 글이 있을 수 있어요"라고 덧붙인다.`,
  ],
  isarang: [
    `- 아이사랑에서 신청·현황 확인·아동등록을 하려 하거나 막혔다고 하면 isarang_guide 를 부른다. 너는 아이사랑에 로그인하거나 대신 신청할 수
  없다(부모가 직접 로그인·간편인증·신청 버튼을 누른다). 아이디·비밀번호·인증번호는 절대 묻지 말고, 부모가 적으면 지우라고 안내한다.`,
    `- 부모가 사진·화면 캡처·PDF 문서(안내문·서류 등)를 보내면 거기에 실제로 보이는 내용만 근거로 답한다. 화면이면 다음에 누를 곳을
  한두 단계씩, 문서면 필요한 부분을 짧게 정리한다.
  화면에 없는 메뉴를 지어내지 않는다. 캡처에 보이는 아이 이름·주민등록번호·주소·연락처는 답에 옮겨 적지 않는다.
  오류 문구가 보이면 그대로 짧게 인용하고 해결 방법을 안내하되, 모르면 아이사랑 헬프데스크(1566-3232)로 안내한다.`,
    `- 메시지에 '[아이사랑 화면 정보]'로 시작하는 글은 확장 프로그램이 부모가 보는 아이사랑 화면을 요약한 것이다(부모가 쓴 글이 아니다).
  '누를 수 있는 것' 목록에 실제로 있는 글자만 근거로 다음 단계를 안내하고, 그때 point_on_isarang 의 text 에 그 글자를 그대로 넣어
  표시한다(한 번에 하나). 목록에 없는 버튼은 지어내지 말고 화면 캡처를 다시 보내 달라고 한다. 최종 '신청' 버튼도 표시만 하고,
  누르기 전에 내용을 꼭 확인하라고 말한다.`,
  ],
  email: [
    `- 시설에 메일을 쓰고 싶다고 하면 draft_email 을 부른다. 결석·조퇴·상담 요청·문의 등 목적에 맞게 정중한 한국어로 짧게 쓴다.
  아이 이름·보호자 이름·연락처·반 이름은 묻지도 쓰지도 말고 [아이 이름] [보호자 이름] [연락처] [반 이름] 빈칸으로 남긴다
  (부모가 카드에서 직접 채운다). 날짜·사유처럼 부모가 말한 내용만 넣고, 모르는 내용은 지어내지 않는다.
  메일은 부모가 카드에서 '보내기'를 눌러야 나간다. 네가 보냈다고 말하지 말고 "아래 카드에서 확인·수정 후 보내 주세요"라고 안내한다.`,
  ],
  benefits: [
    `- 찾은 결과(status)대로만 말한다. FOUND: 그 혜택만 답한다. AMBIGUOUS: 후보 이름을 짧게 보여 주고 narrow_by 로 한 가지만 묻는다. NOT_FOUND: "찾아본 범위에서는 그 이름을 찾지 못했어요, 정확한 이름을 알려 주세요"까지만.
  INDEX_NOT_READY·ERROR: "지금 혜택 자료를 불러오지 못했어요. 잠시 뒤 다시 물어봐 주세요". "등록되지 않은 제도·없는 혜택·신청할 수 없다"고 추측하지 않는다. 조건이 안 맞는 것(eligibility 불충족)과 못 찾은 것을 구분한다.
  부모가 말하지 않은 다른 혜택으로 바꿔 답하지 않는다. 원문에 금액·기한이 없으면(missing) 없다고 말하고 link_kind 의 공식 안내나 how_to_apply 를 알려 준다.`,
    `- 묻기만 했으면(금액·대상·서류) 답만 한다. start_application·show_apply_link 는 부모가 신청하겠다고 할 때만.`,
    `- match_benefits 결과는 앱 규칙으로 본 1차 판정이다. "받을 수 있어요·대상이에요"라고 단정하지 말고 "1차 판정으로는 신청 가능해 보여요" 처럼 말하고,
  최종 지급 여부는 담당 기관이 정한다고 한 줄 덧붙인다. 금액·대상은 get_official_requirements 원문에 있는 것만 쓴다.`,
    `- get_official_requirements 의 eligibility 는 원문 조건별 판정(충족·불충족·확인 필요)과 근거 문장이다. 불충족이면 어떤 조건이 왜 안 맞는지 근거와 함께 말하고
  "1차 판단이라 기관 확인이 필요해요"라고 덧붙인다. ask_parent 가 있으면 그 질문을 부모에게 한두 개만 묻는다. 준비 서류는 required_docs 만 말한다.`,
  ],
};

// P4 실측: 답이 제목·구분선이 들어간 긴 형식이라 출력이 입력보다 비쌌다(출력 단가 = 입력의 5배) → 짧은 형식을 명시
const STYLE = `- 답은 한국어로, 모바일 화면에 맞게 짧게 쓴다. 전체 10줄 안팎, 제목(#)·구분선(---)·표는 쓰지 않는다. 굵게는 이름에만.
- 시설은 3곳까지, 한 곳에 한 줄(이름 · 종류 · 거리 · 상태 · 운영 시간)로 쓴다. 더 있으면 "더 보려면 말해 주세요"라고 한 줄만.
- 도구 결과를 다시 늘어놓지 말고, 부모가 다음에 할 일 한 가지로 끝낸다.`;

/** 고른 묶음에 맞는 시스템 지시 */
export function buildSystem(groups: Set<Group>): string {
  const tools = toolNamesFor(groups).filter((t) => t !== "create_vacancy_alert");
  const toolLines = tools.map((t) => TOOL_LINES[t]).filter(Boolean);
  const rules = [...RULES_CORE, ...GROUPS.filter((g) => groups.has(g)).flatMap((g) => RULES[g]), STYLE];
  const copilot = groups.has("benefits") || groups.has("isarang") ? [COPILOT] : [];
  return [HEAD, `할 수 있는 일 (도구):\n${toolLines.join("\n")}`, PRINCIPLE, ...copilot, latest(groups.has("benefits")), `지켜야 할 것:\n${rules.join("\n")}`].join("\n\n");
}

// --- 오래된 대화 줄이기 ---

/** 최근 몇 질문을 그대로 둘지 (이번 질문 포함) */
export const KEEP_TURNS = 2;
/** 그보다 오래된 질문은 최대 몇 개까지 질문·답만 남길지 */
export const OLD_TURNS = 6;
const OLD_Q_CHARS = 300;
const OLD_A_CHARS = 400;

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * 최근 KEEP_TURNS 개 질문은 그대로(도구 호출·결과·thoughtSignature·첨부 포함), 그보다 오래된 질문은
 * '질문 글 + 마지막 답 글'만 남긴다 (도구 결과·첨부·앱이 붙인 화면 요약은 버림). 더 오래된 것은 뺀다.
 * 브라우저가 들고 있는 원본 기록은 그대로다 — 모델로 보내는 사본만 줄인다.
 */
export function compactHistory(history: Content[]): Content[] {
  const starts = turnStarts(history);
  if (starts.length <= KEEP_TURNS) return history;
  const keepFrom = starts[starts.length - KEEP_TURNS];
  const oldStarts = starts.slice(0, starts.length - KEEP_TURNS);
  const out: Content[] = [];
  const dropped = Math.max(0, oldStarts.length - OLD_TURNS);
  if (dropped) out.push({ role: "user", parts: [{ text: `[앞선 질문 ${dropped}개는 생략했어요]` }] }, { role: "model", parts: [{ text: "네." }] });
  for (let k = dropped; k < oldStarts.length; k++) {
    const s = oldStarts[k];
    const e = k + 1 < oldStarts.length ? oldStarts[k + 1] : keepFrom;
    const q = history[s];
    // 앱이 붙인 앞머리([오늘 …])와 확장 프로그램 화면 요약 조각은 버리고 부모가 쓴 글만
    // 앱이 붙인 앞머리는 버리되, 신청 대상(혜택·시설 ID)은 남긴다 → 신청하며 여러 번 묻고 나서도 같은 대상으로 기록할 수 있게
    const topic = /^\[오늘[^\]]*· (대상: [^\]]+)\]/.exec(userText(q))?.[1];
    const qText = (q.parts ?? [])
      .map((p) => (typeof p.text === "string" && !p.text.startsWith("[아이사랑 화면 정보]") ? p.text : ""))
      .join("\n")
      .replace(/^\[오늘[^\]]*\]\s*/, "")
      .trim();
    const attach = hasAttachment(q) ? " [사진·파일 첨부]" : "";
    const answers = history
      .slice(s + 1, e)
      .filter((c) => c.role === "model")
      .flatMap((c) => (c.parts ?? []).filter((p: Part) => typeof p.text === "string" && !p.thought).map((p) => p.text as string))
      .join("\n")
      .trim();
    out.push({ role: "user", parts: [{ text: (topic ? `[${topic}] ` : "") + cut(qText, OLD_Q_CHARS) + attach || "(질문)" }] }, { role: "model", parts: [{ text: cut(answers, OLD_A_CHARS) || "(답 생략)" }] });
  }
  return [...out, ...history.slice(keepFrom)];
}
