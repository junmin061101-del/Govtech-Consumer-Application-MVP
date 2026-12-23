// AI 상담 에이전트 (Gemini on Vertex AI, 서버 전용). 도구를 직접 써서 시설을 찾고, 프로필을 읽고, 신청 안내를 하고, 빈자리 알림을 건다.
//
// 대화 기록은 서버에 저장하지 않는다. 브라우저가 기록(Gemini 의 thoughtSignature 포함)을 그대로 들고 있다가 매 요청에 다시 보낸다.
// 기록은 덧붙이기만 한다(append-only). 모델로 보낼 때만 사본을 줄인다(P4): 오래된 질문은 질문·답만, 도구·지시는 질문에 필요한 묶음만.
// 한 질문 안의 여러 단계에서는 같은 도구·지시를 쓴다 (agentPrompt.ts).
// Hosting 리라이트가 60초에 끊기므로 요청 한 번에 'Gemini 호출 1회 + 도구 실행' 만 하고, 남은 일은 브라우저가 이어서 부른다.
// 도구는 이번 요청에서 Gemini 가 방금 돌려준 functionCall 만 실행한다 (브라우저가 보낸 기록 안의 호출은 실행하지 않는다).
import { ThinkingLevel, type Content, type FunctionDeclaration, type Part } from "@google/genai";
import { findCombos } from "@/lib/combos";
import { matchFacilities, walkMinToM } from "@/lib/filter";
import { KIND_META, KIND_ORDER } from "@/lib/kinds";
import { ageText, ageYears, currentMonths } from "@/lib/profile";
import { isarangGuide } from "@/lib/isarang";
import { scrubPII } from "@/security/piiScrubber";
import { reviewLinks } from "@/lib/reviewLinks";
import { availability } from "@/lib/status";
import type { Day, Facility, FacilityKind, Filters } from "@/lib/types";
import { createAlert, describeTarget, listAlerts, type AlertTarget } from "./alerts";
import { logDemandEvent } from "./events";
import { facilitiesInBounds } from "./facilities";
import { lookupFacility } from "./facilityLookup";
import { aiGenerate } from "./aiGateway";
import { benefitByName, facilityByName, recordFromChat, runContract, showApplyLink, startApplication } from "./agentContracts";
import { buildSystem, compactHistory, GROUPS, selectGroups, toolNamesFor } from "./agentPrompt";
import { resolveQuestion, targetLine, type QuestionTarget } from "./agentTarget";
import { GEMINI_MODEL, LITE_MODEL } from "./gemini";
import { HttpError } from "./http";
import { searchKnowledge } from "./knowledge";
import { dongByCode, isKnownDong, regionsPayload } from "./regions";
import { getProfile } from "./users";

/** 브라우저가 보내는 기록의 최대 크기. 넘으면 새 대화를 시작하게 한다 */
export const MAX_HISTORY_BYTES = 400_000;
export const MAX_MESSAGES = 80;
/** 부모가 보낸 화면 캡처 (아이사랑 등). 대화당 장수와 장당 크기(base64 글자 수) 제한 */
export const MAX_IMAGES = 3;
export const MAX_IMAGE_B64 = 700_000;
/** PDF 문서(안내문·서류 등)는 1MB 이하 → base64 약 134만 자 */
export const MAX_PDF_B64 = 1_400_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

// 대화 내내 바뀌지 않아야 한다 (바뀌면 이전 사고 블록이 무효가 된다). 날짜·회원 정보는 도구로 읽게 한다.
/** 전체 지시 (모든 묶음). 실제 호출은 질문에 맞게 줄인 지시를 쓴다 (agentPrompt.ts) */
export const SYSTEM = buildSystem(new Set(GROUPS));

const DAYS = ["weekday", "sat", "sun"] as const;
const HHMM = "^([01]\\d|2[0-3]):[0-5]\\d$";

export const TOOLS: FunctionDeclaration[] = [
  {
    name: "find_benefit",
    description:
      "혜택 이름으로 공개 혜택 전체에서 찾는다(추천 순위·가족 조건과 무관, 띄어쓰기 달라도 됨). 하나로 정해지면 공식 원문 요약까지 돌려준다. status: FOUND | AMBIGUOUS(후보 여러 개) | NOT_FOUND | INDEX_NOT_READY | ERROR.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "부모가 말한 혜택 이름 그대로 (예: '부모 급여', '유아학비', '부모급여(바우처)')" },
        region: { type: "string", description: "부모가 지역을 말했을 때만 (예: '강남구')" },
      },
      required: ["name"],
      additionalProperties: false,
    },
  },
  {
    name: "match_benefits",
    description: "가족 정보로 고른 공공 혜택 추천 앞 8개(id·이름·상태·확인할 것). 이름을 아는 혜택은 find_benefit.",
    parametersJsonSchema: { type: "object", properties: { status: { type: "string", enum: ["ALL", "ELIGIBLE", "CHECK"] } }, additionalProperties: false },
  },
  {
    name: "get_official_requirements",
    description: "혜택·시설의 공식 원문 요약과 공식 링크·기준일·사이트 지원 수준.",
    parametersJsonSchema: {
      type: "object",
      properties: { target_type: { type: "string", enum: ["benefit", "facility"] }, target_id: { type: "string" } },
      required: ["target_type", "target_id"],
      additionalProperties: false,
    },
  },
  {
    name: "start_application",
    description: "신청 작업 시작(부모가 원할 때만). 다음 단계와 공식 링크를 돌려준다.",
    parametersJsonSchema: {
      type: "object",
      properties: { target_type: { type: "string", enum: ["benefit", "facility"] }, target_id: { type: "string" } },
      required: ["target_type", "target_id"],
      additionalProperties: false,
    },
  },
  {
    name: "show_apply_link",
    description: "부모가 신청하려 할 때: 공식 신청 페이지 버튼과 신청 준비 카드를 보여 준다(신청 작업도 이어서 만든다). 링크는 앱이 결과로 만든다.",
    parametersJsonSchema: {
      type: "object",
      properties: { target_type: { type: "string", enum: ["benefit", "facility"] }, target_id: { type: "string" } },
      required: ["target_type", "target_id"],
      additionalProperties: false,
    },
  },
  {
    name: "record_application",
    description: "부모가 공식 사이트에서 신청을 마쳤다고 분명히 말했을 때만: 신청 기록 카드(신청일·결과 확인 알림). 공식 접수 확인이 아니다.",
    parametersJsonSchema: {
      type: "object",
      properties: { target_type: { type: "string", enum: ["benefit", "facility"] }, target_id: { type: "string" } },
      required: ["target_type", "target_id"],
      additionalProperties: false,
    },
  },
  {
    name: "track_application",
    description: "부모의 신청 작업 목록과 상태.",
    parametersJsonSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_my_profile",
    description: "회원의 아이 연령(현재 개월·만 나이)과 관심 행정동, 빈자리 알림 개수를 돌려준다.",
    parametersJsonSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "find_dong",
    description: "동네·행정동·시군구 이름(예: '노량진', '상도1동', '강남구 역삼', '수원 정자동')으로 전국 행정동 코드를 찾는다. 최대 8개.",
    parametersJsonSchema: {
      type: "object",
      properties: { query: { type: "string", description: "동·구 이름. 역 이름이면 '역' 을 빼고 동네 이름으로" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "search_facilities",
    description:
      "행정동 중심에서 도보 범위 안 돌봄 시설을 찾는다. 위치는 place(동네 이름) 또는 emd_code 중 하나, 둘 다 없으면 회원 관심 지역. 조건에 맞는 시설(가까운 순), 정원이 찬 시설 수, 한 곳으로 시간이 안 될 때의 두 시설 조합을 돌려준다.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        place: { type: "string", description: "동네·역·구 이름(예: '노량진', '상도동', '수원 정자동'). emd_code 를 모를 때 이것만 주면 된다" },
        emd_code: { type: "string", description: "[회원 프로필]·현재 위치·find_dong 에서 얻은 10자리 행정동 코드" },
        lat: { type: "number", description: "현재 위치 좌표를 중심으로 찾을 때 (메시지 앞 대괄호 줄의 좌표)" },
        lng: { type: "number" },
        age: { type: "integer", minimum: 0, maximum: 8, description: "만 나이. 모르면 생략" },
        day: { type: "string", enum: [...DAYS], description: "weekday(평일) | sat | sun" },
        start: { type: "string", pattern: HHMM, description: "필요 시작 시각 HH:MM" },
        end: { type: "string", pattern: HHMM, description: "필요 끝 시각 HH:MM" },
        kinds: { type: "array", items: { type: "string", enum: KIND_ORDER }, description: "시설 종류. 비우면 전체" },
        walk_min: { type: "integer", minimum: 5, maximum: 30, description: "도보 범위(분). 기본 15" },
      },
      required: ["day", "start", "end"],
      additionalProperties: false,
    },
  },
  {
    name: "find_facility",
    description:
      "시설 이름으로 찾는다(시간·나이·거리 조건 없음). 하나면 주소·전화·정원·상태를 돌려준다. 같은 이름이 여러 곳이면 AMBIGUOUS 와 후보를 돌려준다.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "시설 이름 (예: 햇살어린이집)" },
        place: { type: "string", description: "부모가 말한 동네·구 (예: '상도동', '강남구')" },
        facility_id: { type: "string", description: "앞 결과의 id 를 알 때" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_knowledge",
    description:
      "신청 방법·입소 우선순위·필요 서류·신청 창구·구별 지원사업·CareOS 정보 표시 기준을 큐레이션 문서에서 검색한다. 결과마다 출처·기준일(as_of)·경과일(age_days)·stale·reviewed 가 붙는다.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "찾을 내용 (예: '어린이집 맞벌이 서류', '유치원 신청 기간')" },
        kind: { type: "string", enum: KIND_ORDER, description: "시설 종류로 좁힐 때" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_review_links",
    description:
      "시설의 외부 후기·평판 원문 링크(네이버 블로그 후기·네이버 지도·카카오맵 검색). search_facilities 결과의 id 를 주거나, 결과에 없는 시설이면 이름을 준다. 후기 내용은 돌려주지 않는다.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        facility_id: { type: "string", description: "search_facilities 결과의 id" },
        name: { type: "string", description: "facility_id 가 없을 때 시설 이름 (예: 서울신구유치원)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "isarang_guide",
    description:
      "아이사랑에서 부모가 직접 할 일(등록대기 신청·신청현황 확인·아동등록·로그인)을 고르면, 해당 메뉴 바로가기와 단계 체크리스트 카드를 보여 준다.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        task: { type: "string", enum: ["apply", "status", "register_child", "login"], description: "apply=등록대기 신청, status=신청현황 확인, register_child=등록대기 아동등록, login=로그인" },
        facility_name: { type: "string", description: "신청하려는 시설 이름 (있으면)" },
      },
      required: ["task"],
      additionalProperties: false,
    },
  },
  {
    name: "point_on_isarang",
    description: "아이사랑 화면의 버튼·링크 하나에 테두리와 말풍선을 표시한다(누르지 않음). text 는 '[아이사랑 화면 정보]'의 '누를 수 있는 것'에 있는 글자 그대로.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "표시할 버튼·링크의 글자 (예: 로그인, 등록대기신청)" },
        note: { type: "string", description: "말풍선에 쓸 짧은 안내 (예: 여기를 눌러 로그인해 주세요)" },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "draft_email",
    description:
      "시설(어린이집 등)에 보낼 메일 초안을 만든다. 앱이 편집 카드로 보여 주고 부모가 직접 보낸다. 개인정보는 [아이 이름] 등 빈칸으로 둔다.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        facility_name: { type: "string", description: "받는 시설 이름 (예: 구립상도어린이집)" },
        subject: { type: "string", description: "메일 제목 (60자 이내)" },
        body: { type: "string", description: "메일 본문. 인사·용건·마무리. 개인정보는 [아이 이름] [보호자 이름] [연락처] [반 이름] 빈칸" },
      },
      required: ["facility_name", "subject", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "list_my_alerts",
    description: "회원이 받고 있는 빈자리 알림 목록 (최대 3개).",
    parametersJsonSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "create_vacancy_alert",
    description:
      "빈자리 알림을 등록한다. 부모가 등록을 분명히 원할 때만 부른다. 시설 하나(facility) 또는 조건(condition: 행정동·요일·시간·연령·종류) 중 하나. 계정당 3개, 90일.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["facility", "condition"] },
        facility_id: { type: "string", description: "type=facility 일 때 search_facilities 결과의 id" },
        facility_name: { type: "string" },
        emd_code: { type: "string", description: "type=condition 일 때" },
        day: { type: "string", enum: [...DAYS] },
        start: { type: "string", pattern: HHMM },
        end: { type: "string", pattern: HHMM },
        age: { type: "integer", minimum: 0, maximum: 8, description: "모르면 생략" },
        kinds: { type: "array", items: { type: "string", enum: KIND_ORDER } },
      },
      required: ["type"],
      additionalProperties: false,
    },
  },
];

/** 화면에 보여 줄 도구 진행 문구 */
export const TOOL_LABELS: Record<string, string> = {
  get_my_profile: "프로필 확인",
  find_dong: "동네 찾기",
  search_facilities: "시설 검색",
  search_knowledge: "안내 문서 검색",
  list_my_alerts: "알림 확인",
  get_review_links: "후기 링크 찾기",
  draft_email: "메일 초안 쓰기",
  isarang_guide: "아이사랑 안내 준비",
  point_on_isarang: "아이사랑 화면에 표시",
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

// --- 도구 실행 ---

const dongName = (code: string) => {
  const d = dongByCode(code);
  if (!d) return code;
  const r = regionsPayload();
  const gu = r.sigungu.find((g) => g.code === d.sigungu_code)?.name ?? "";
  // 서울 밖은 시도 이름을 앞에 (같은 이름의 구·동이 여러 시도에 있다)
  const sido = d.sido_code === "11" ? "" : (r.sido.find((x) => x.code === d.sido_code)?.name ?? "");
  return `${sido} ${gu} ${d.name}`.trim();
};

/** 행정동 중심 주변 영역 (도보 분 → 미터 → 도) */
function boundsAround(c: { lat: number; lng: number }, radiusM: number) {
  const dLat = radiusM / 111_000;
  const dLng = radiusM / (111_000 * Math.cos((c.lat * Math.PI) / 180));
  return { swLat: c.lat - dLat, swLng: c.lng - dLng, neLat: c.lat + dLat, neLng: c.lng + dLng };
}

export const facilitySummary = (f: Facility, distanceM: number | null, hoursLabel?: string) => {
  const a = availability(f);
  return {
    id: f.id,
    name: f.name,
    kind: KIND_META[f.kind].label,
    type: f.type,
    address: f.address.replace("서울특별시 ", ""),
    distance_m: distanceM === null ? null : Math.round(distanceM / 10) * 10,
    status: a.label,
    data_as_of: a.asOf,
    vacancy_estimate: f.vacancy,
    capacity: f.capacity,
    enrolled: f.enrolled,
    staff: f.staff ?? null,
    waitlist_total: f.waitlist ? f.waitlist.reduce((x, y) => x + y, 0) : null,
    hours: hoursLabel ?? null,
    phone: f.phone || null,
  };
};

type ToolInput = Record<string, unknown>;

/** 시도 이름 → 짧은 이름 (경상북도 → 경북) */
const SIDO_SHORT: Record<string, string> = { 전남광주통합특별시: "전남광주", 경상북도: "경북", 경상남도: "경남", 충청북도: "충북", 충청남도: "충남", 전라남도: "전남", 전라북도: "전북", 전북특별자치도: "전북" };
const sidoShortName = (n: string) => SIDO_SHORT[n] ?? n.replace(/(특별자치시|특별자치도|통합특별시|특별시|광역시|도)$/, "");
/** 시군구 이름 → 알아볼 낱말 ("수원시 장안구" → 수원·장안, "강남구" → 강남) */
const sigunguWords = (n: string) => n.split(/\s+/).map((w) => w.replace(/(시|군|구)$/, "")).filter((w) => w.length >= 2);

/**
 * 동네·역·구 이름 → 전국 행정동 후보 (점수 높은 순, 최대 8개).
 * - 시도·시군구 이름이 들어 있으면 그 안에서만 찾는다 ("수원 정자동" → 수원시의 정자1~3동, 성남 정자동 제외)
 * - "우동" 처럼 번호 없는 이름은 "우1동·우2동" 에도 맞춘다
 */
export function findDongs(raw: string): { code: string; name: string; score: number }[] {
  const q = raw.replace(/\s+/g, "").replace(/역$/, "");
  if (!q) return [];
  const r = regionsPayload();
  const guNames = new Map(r.sigungu.map((g) => [g.code, g.name]));
  const sidoShort = new Map(r.sido.map((x) => [x.code, sidoShortName(x.name)]));
  // 합친 시도 이름(전남광주)은 두 낱말로도 알아본다
  const sidoWords = (short: string) => (short.length === 4 ? [short, short.slice(0, 2), short.slice(2)] : [short]);
  const regionWords = (d: { code: string; sigunguCode: string }) =>
    [...sidoWords(sidoShort.get(d.code.slice(0, 2)) ?? ""), ...sigunguWords(guNames.get(d.sigunguCode) ?? "")].filter((w) => w.length >= 2);
  // 질문에 든 지역 낱말 (어느 행정동의 시도·시군구 낱말이든)
  const allWords = new Set<string>();
  for (const d of r.dongs) for (const w of regionWords(d)) allWords.add(w);
  const has = (d: (typeof r.dongs)[number], w: string) => regionWords(d).some((x) => x === w || x.startsWith(w) || w.startsWith(x));
  let pool = r.dongs;
  let dongQ = q;
  const tokens = raw.trim().replace(/역$/, "").split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    // 띄어 쓴 질문: 마지막 낱말이 동네, 앞 낱말들은 시도·시군구 힌트 ("고양 일산 주엽동" → 고양·일산 안의 주엽동)
    dongQ = tokens.at(-1)!;
    for (const t of tokens.slice(0, -1)) {
      const w = t.replace(/(특별자치시|특별자치도|특별시|광역시|시|군|구|도)$/, "") || t;
      const next = pool.filter((d) => has(d, w));
      if (next.length) pool = next;
    }
  } else {
    // 붙여 쓴 질문: 앞에 나온 지역 낱말부터, 서로 맞는 것만 차례로 ("경주황남동" 의 '남동'은 인천 남동구가 아님)
    const hinted = [...allWords].filter((w) => q.includes(w)).sort((x, y) => q.indexOf(x) - q.indexOf(y) || y.length - x.length);
    for (const w of hinted) {
      const next = pool.filter((d) => has(d, w));
      if (!next.length) continue;
      pool = next;
      dongQ = dongQ.replace(new RegExp(`${w}(특별자치시|특별자치도|특별시|광역시|시|군|구|도)?`), "");
    }
  }
  if (!dongQ) dongQ = q;
  const unnumbered = (n: string) => n.replace(/제?\d+(?:\.\d+)?(동|가)$/, "$1");
  return pool
    .map((d) => {
      const full = `${sidoShort.get(d.code.slice(0, 2)) ?? ""}${(guNames.get(d.sigunguCode) ?? "").replace(/\s+/g, "")}${d.name}`;
      const base = d.name.replace(/\d*동$/, "").replace(/제\d+$/, "");
      const score =
        d.name === dongQ || full === q || unnumbered(d.name) === dongQ
          ? 3
          : d.name.startsWith(dongQ) || dongQ.includes(d.name)
            ? 2
            : full.includes(q) || (base.length >= 2 && dongQ.includes(base))
              ? 1
              : 0;
      return { d, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ d, score }) => ({
      code: d.code,
      name: `${d.code.startsWith("11") ? "" : `${sidoShort.get(d.code.slice(0, 2))} `}${guNames.get(d.sigunguCode)} ${d.name}`,
      score,
    }));
}

/** 시스템 지시에 붙일 회원 프로필 한 줄 (아이 연령·관심 행정동만. 이름·연락처 없음) — get_my_profile 단계를 줄인다 (P4) */
export async function profileLine(uid: string): Promise<string | null> {
  const p = await getProfile(uid);
  if (!p) return null;
  const kids = p.children.map((c, i) => `${i + 1}째 ${ageText(currentMonths(c))}(만 ${Math.min(8, ageYears(currentMonths(c)))}세)`).join(", ");
  const dongs = p.interestDongs.map((code) => `${dongName(code)}(${code})`).join(", ");
  return `[회원 프로필] 아이: ${kids || "정보 없음"} · 관심 지역: ${dongs || "없음"}. 부모가 따로 말하지 않으면 이 값으로 찾는다.`;
}

/** 행정동 검색 중심: 그 동에 있는 시설들의 평균 위치(3곳 이상일 때), 아니면 면적 중심 */
async function dongCenter(d: { emd_code: string; center: { lat: number; lng: number }; bbox?: number[] }): Promise<{ lat: number; lng: number }> {
  if (!d.bbox || d.bbox.length !== 4) return d.center;
  const [s, w, n, e] = d.bbox;
  const { facilities } = await facilitiesInBounds({ swLat: s, swLng: w, neLat: n, neLng: e });
  const inside = facilities.filter((f) => f.emdCode === d.emd_code);
  if (inside.length < 3) return d.center;
  return { lat: inside.reduce((a, f) => a + f.lat, 0) / inside.length, lng: inside.reduce((a, f) => a + f.lng, 0) / inside.length };
}

/** target: 이번 질문의 대상 (신청 의사가 없으면 신청 작업을 만들지 않는다). 없으면 부모가 신청을 원한 것으로 본다 */
export async function runTool(uid: string, name: string, input: ToolInput, target: Pick<QuestionTarget, "wantsToApply"> | null = null): Promise<unknown> {
  switch (name) {
    case "find_facility":
      return facilityByName(uid, { id: String(input.facility_id ?? ""), name: String(input.name ?? ""), place: String(input.place ?? "") });
    case "find_benefit": {
      const q = String(input.name ?? "").trim().slice(0, 80);
      if (!q) return { status: "NOT_FOUND", note: "찾을 혜택 이름을 부모에게 물어본다" };
      return benefitByName(uid, q, String(input.region ?? "").trim().slice(0, 40));
    }

    case "get_my_profile": {
      const p = await getProfile(uid);
      if (!p) return { error: "회원 프로필이 없어요" };
      return {
        children: p.children.map((c, i) => {
          const m = currentMonths(c);
          return { order: i + 1, months: m, age_years: Math.min(8, ageYears(m)), text: ageText(m) };
        }),
        interest_dongs: p.interestDongs.map((code) => ({ emd_code: code, name: dongName(code) })),
        active_alerts: (await listAlerts(uid)).length,
        today: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10),
      };
    }

    case "find_dong": {
      const q = String(input.query ?? "");
      if (!q.trim()) return { error: "이름을 알려 주세요" };
      return { matches: findDongs(q).map((x) => ({ emd_code: x.code, name: x.name })) };
    }

    case "search_facilities": {
      // 위치: emd_code > place(동네 이름) > 회원 관심 지역. 이름이 여러 곳에 맞으면 고르게 돌려준다 (단계 줄이기, P4)
      let emd = String(input.emd_code ?? "");
      if (!dongByCode(emd) && typeof input.place === "string" && input.place.trim()) {
        const found = findDongs(input.place);
        if (!found.length) return { error: `'${input.place}' 동네를 찾지 못했어요. 다른 이름으로 알려 주세요` };
        const top = found.filter((x) => x.score === found[0].score);
        if (top.length > 1 && new Set(top.map((x) => x.code.slice(0, 5))).size > 1)
          return { ambiguous: true, note: "여러 지역에 같은 이름이 있어요. 부모에게 어느 곳인지 물어본 뒤 emd_code 로 다시 찾으세요", matches: top.map((x) => ({ emd_code: x.code, name: x.name })) };
        emd = found[0].code;
      }
      // 위치를 하나도 주지 않았을 때만 관심 지역 (결과에 area_source 로 표시 — 다른 지역 질문에 관심 지역 결과를 섞지 않게)
      const fromProfile = !dongByCode(emd);
      if (fromProfile) emd = (await getProfile(uid))?.interestDongs[0] ?? "";
      const d = dongByCode(emd);
      if (!d) return { error: "어느 동네에서 찾을지 알려 주세요" };
      // 현재 위치 좌표를 주면 그 지점을 중심으로 (국내 범위 안일 때만)
      const lat = Number(input.lat);
      const lng = Number(input.lng);
      const byCoord = Number.isFinite(lat) && Number.isFinite(lng) && lat > 33 && lat < 38.7 && lng > 124.5 && lng < 132;
      // 넓은 행정동은 면적 중심이 사람 사는 곳에서 멀다 (예: 제주 노형동) → 그 동 시설들의 평균 위치를 중심으로
      const center = byCoord ? { lat, lng } : await dongCenter(d);
      const walk = Number.isInteger(input.walk_min) ? Math.min(30, Math.max(5, input.walk_min as number)) : 15;
      const age = Number.isInteger(input.age) ? Math.min(8, Math.max(0, input.age as number)) : null;
      const day = (DAYS as readonly string[]).includes(String(input.day)) ? (input.day as Day) : "weekday";
      const start = new RegExp(HHMM).test(String(input.start)) ? String(input.start) : "09:00";
      const end = new RegExp(HHMM).test(String(input.end)) ? String(input.end) : "18:00";
      const kinds = (Array.isArray(input.kinds) ? input.kinds : []).filter((k): k is FacilityKind => KIND_ORDER.includes(k as FacilityKind));
      const filters: Filters = { age, kinds, day, start, end, center: { ...center, label: d.name }, radiusM: walkMinToM(walk) };

      const { facilities } = await facilitiesInBounds(boundsAround(center, filters.radiusM));
      const matches = matchFacilities(facilities, filters);
      const full = matchFacilities(facilities, filters, { full: true });
      const combos = matches.length === 0 ? findCombos(facilities, filters) : [];

      await logDemandEvent(uid, {
        event_type: matches.length ? "search_result" : "search_no_result",
        emd_code: emd,
        ...(fromProfile && !byCoord ? { area_source: "profile", note: "회원 관심 지역으로 찾은 결과. 부모가 다른 지역을 말했다면 이 결과를 보여 주지 말고 동네를 다시 물어본다" } : {}),
        day,
        start,
        end,
        age,
        facility_types: kinds,
        meta: matches.length ? { result_count: matches.length, combo_count: combos.length, walk_min: walk } : { walk_min: walk, combo_count: combos.length },
      }).catch(() => {});

      return {
        area: `${byCoord ? `현재 위치(${dongName(emd)})` : `${dongName(emd)} 중심`} 도보 ${walk}분`,
        emd_code: emd,
        ...(fromProfile && !byCoord ? { area_source: "profile", note: "회원 관심 지역으로 찾은 결과. 부모가 다른 지역을 말했다면 이 결과를 보여 주지 말고 동네를 다시 물어본다" } : {}),
        condition: `${day === "weekday" ? "평일" : day === "sat" ? "토요일" : "일요일"} ${start}~${end}${age !== null ? ` · 만 ${age}세` : ""}`,
        facilities_in_area: facilities.length,
        match_count: matches.length,
        matches: matches.slice(0, 8).map((m) => facilitySummary(m.facility, m.distanceM, m.hours.label)),
        full_count: full.length,
        full_examples: full.slice(0, 3).map((m) => facilitySummary(m.facility, m.distanceM)),
        combos: combos.map((c) => ({
          first: c.first.name,
          until: c.handoff,
          then: c.second.name,
          transfer_walk_min: c.transferMin,
        })),
        note:
          facilities.length === 0
            ? "이 지역은 아직 수집된 시설 데이터가 없어요 (지금은 수집된 구만 검색돼요)"
            : "빈자리는 정원−현원 추정치예요. 유치원·센터 일부는 지도 화면의 카카오 장소 검색으로만 보여 여기 결과에 빠질 수 있어요",
      };
    }

    case "search_knowledge": {
      const query = String(input.query ?? "").slice(0, 300);
      if (!query.trim()) return { error: "찾을 내용을 알려 주세요" };
      const kind = KIND_ORDER.includes(input.kind as FacilityKind) ? (input.kind as FacilityKind) : undefined;
      const p = await getProfile(uid);
      const gu = p?.interestDongs[0] ? dongByCode(p.interestDongs[0])?.sigungu_code : null;
      const hits = await searchKnowledge(query, { kind, sigunguCode: gu });
      return {
        today: new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10),
        results: hits,
        note: hits.length ? "결과에 있는 내용만 안내하고, 출처·기준일을 함께 적어요" : "안내 문서에 관련 내용이 없어요. 공식 창구로 안내해 주세요",
      };
    }

    case "isarang_guide": {
      const g = isarangGuide(String(input.task ?? ""), String(input.facility_name ?? "").trim().slice(0, 60) || null);
      if (!g) return { error: "task 는 apply·status·register_child·login 중 하나예요" };
      return { ...g, note: "앱이 바로가기 버튼과 체크리스트 카드를 보여 줬다. 링크를 다시 적지 말고, 막히면 화면 캡처(📷)를 보내 달라고 안내한다." };
    }

    case "point_on_isarang": {
      const text = String(input.text ?? "").trim().slice(0, 60);
      if (!text) return { error: "text 가 필요해요" };
      return { requested: true, text, note: "앱이 확장 프로그램에 표시를 요청했다(설치돼 있을 때만 보인다). 부모가 직접 누른다." };
    }

    case "draft_email": {
      const facility = String(input.facility_name ?? "").trim().slice(0, 60);
      if (!facility || !String(input.subject ?? "").trim() || !String(input.body ?? "").trim()) return { error: "facility_name·subject·body 가 필요해요" };
      return { shown: true, facility, note: "앱이 초안을 편집 카드로 보여 줬다. 부모가 받는 주소·빈칸을 채우고 직접 보낸다. 보냈다고 말하지 말 것." };
    }

    case "get_review_links": {
      // 이름만 주면 수집한 시설에서 찾아, 하나뿐이면 그 주소(구)로 검색을 좁힌다. 같은 이름이 여러 곳이면 고르지 않고 되묻는다
      const id = String(input.facility_id ?? "").slice(0, 120);
      const r = id || input.name ? await lookupFacility(uid, { id, name: String(input.name ?? "") }, findDongs) : null;
      if (r?.status === "AMBIGUOUS" && r.match === "exact")
        return { status: "AMBIGUOUS", candidates: r.facilities.map((x) => ({ id: x.id, name: x.name, address: x.address })), total: r.total, note: "같은 이름의 시설이 여러 곳이다. 어느 지역인지 물어본 뒤 facility_id 로 다시 부른다. 버튼은 아직 보이지 않는다." };
      const f = r?.status === "FOUND" ? r.facilities[0] : null;
      const name = (f?.name ?? String(input.name ?? "")).trim().slice(0, 60);
      if (!name) return { error: "facility_id 또는 name 이 필요해요" };
      // URL 은 모델에 주지 않는다 (모델이 긴 주소를 옮겨 적다 멈추는 일이 있었다). 앱이 이름·주소로 같은 링크를 만들어 버튼으로 보여 준다.
      return {
        facility: name,
        address: f?.address ?? "",
        buttons_shown: reviewLinks({ name, address: f?.address ?? "" }).map((l) => l.label),
        note: "앱이 위 버튼들을 답 아래에 보여 준다. 주소(URL)는 적지 말고 한두 줄로 안내만 한다. 후기 내용은 CareOS 가 읽거나 저장하지 않는다.",
      };
    }

    case "list_my_alerts": {
      const list = await listAlerts(uid);
      return { alerts: list.map((a) => ({ id: a.id, target: describeTarget(a.target), expires_at: a.expires_at.slice(0, 10) })), max: 3 };
    }

    case "create_vacancy_alert": {
      let target: AlertTarget;
      if (input.type === "facility") {
        target = { type: "facility", facilityId: String(input.facility_id ?? ""), facilityName: String(input.facility_name ?? "") };
      } else {
        const emd = String(input.emd_code ?? "");
        if (!isKnownDong(emd)) return { error: "행정동 코드가 올바르지 않아요" };
        target = {
          type: "condition",
          emdCode: emd,
          day: (input.day as Day) ?? "weekday",
          start: String(input.start ?? ""),
          end: String(input.end ?? ""),
          age: Number.isInteger(input.age) ? (input.age as number) : null,
          kinds: (Array.isArray(input.kinds) ? input.kinds : []) as FacilityKind[],
        };
      }
      try {
        const a = await createAlert(uid, target);
        return { ok: true, alert: describeTarget(a.target), expires_at: a.expires_at.slice(0, 10) };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "등록하지 못했어요" };
      }
    }
  }
  // CareOS 2.0 실행 계약 (4단계 검증은 runContract 안에서)
  const targetOf = (): ["benefit" | "facility", string] => [input.target_type === "facility" ? "facility" : "benefit", String(input.target_id ?? "")];
  try {
    switch (name) {
      case "match_benefits":
        return await runContract(uid, "match_benefits", { status: input.status === "ELIGIBLE" || input.status === "CHECK" ? input.status : "ALL", limit: 8 });
      case "get_official_requirements": {
        const [t, id] = targetOf();
        return await runContract(uid, "get_official_requirements", { targetType: t, targetId: id });
      }
      case "start_application": {
        const [t, id] = targetOf();
        if (target && !target.wantsToApply) return { started: false, note: "부모가 아직 신청하겠다고 하지 않았다. 신청 작업을 만들지 않았다. 물어본 것에 답하고, 원하면 신청을 도와주겠다고 한 줄만 덧붙인다." };
        return await startApplication(uid, t, id);
      }
      case "show_apply_link": {
        const [t, id] = targetOf();
        return await showApplyLink(uid, t, id, { createTask: !target || target.wantsToApply });
      }
      case "record_application": {
        const [t, id] = targetOf();
        return await recordFromChat(uid, t, id);
      }
      case "track_application": {
        const { listTasks, view } = await import("./tasks");
        const { fillGuide } = await import("./agentContracts");
        return {
          tasks: (await listTasks(uid)).slice(0, 5).map((x) => ({
            task_id: x.id,
            // 신청 기록·공식 페이지 도구에 그대로 넣을 값 (앞 질문이 줄어 대상 정보가 사라져도 다시 찾을 수 있게)
            target_type: x.target.type,
            target_id: x.target.id,
            target: x.target.name,
            state: x.machine.state,
            site: view(x).siteLabel,
            official_url: x.target.officialUrl,
            // 부모가 확인한 신청 기록 (공식 접수 확인과 다르다)
            user_confirmed_submitted: Boolean(x.userReport),
            applied_on: x.userReport?.appliedOn ?? null,
            follow_up_on: x.followUp?.on ?? null,
            // 사전 작성 단계: 신청서 채우기는 '내 신청'에서 (값은 상담으로 받지 않는다)
            ...(x.machine.state === "EXECUTE" ? { prefill: fillGuide(x) } : {}),
          })),
        };
      }
    }
  } catch (e) {
    return { error: e instanceof Error ? e.message : "도구 실행 중 오류가 났어요" };
  }
  return { error: `알 수 없는 도구: ${name}` };
}

// --- 한 단계 실행 ---

/** 브라우저가 보낸 기록의 기본 모양만 확인한다 (내용은 Gemini 의 맥락으로만 쓰인다) */
export function validateHistory(contents: unknown): Content[] {
  if (!Array.isArray(contents) || contents.length === 0) throw new HttpError(400, "대화 기록이 올바르지 않아요");
  // 글자 기록 크기는 이미지 데이터를 빼고 잰다
  const textBytes = JSON.stringify(contents, (k, v) => (k === "data" && typeof v === "string" ? "" : v)).length;
  if (contents.length > MAX_MESSAGES || textBytes > MAX_HISTORY_BYTES) {
    throw new HttpError(413, "대화가 너무 길어졌어요. 새 대화를 시작해 주세요");
  }
  let images = 0;
  for (const c of contents) {
    if (!c || (c.role !== "user" && c.role !== "model") || !Array.isArray(c.parts) || c.parts.length === 0) {
      throw new HttpError(400, "대화 기록이 올바르지 않아요");
    }
    for (const p of c.parts) {
      const img = p?.inlineData;
      if (!img) continue;
      // 이미지는 부모가 보낸 것(user)만, 정해진 형식·크기만
      if (c.role !== "user" || !IMAGE_TYPES.has(img.mimeType) || typeof img.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(img.data)) {
        throw new HttpError(400, "보낸 이미지 형식이 올바르지 않아요");
      }
      if (img.data.length > (img.mimeType === "application/pdf" ? MAX_PDF_B64 : MAX_IMAGE_B64)) throw new HttpError(413, "첨부 파일이 너무 커요");
      if (++images > MAX_IMAGES) throw new HttpError(413, `사진·파일은 대화당 ${MAX_IMAGES}개까지예요. 새 대화를 시작해 주세요`);
    }
  }
  if (contents[0].role !== "user" || contents[contents.length - 1].role !== "user") throw new HttpError(400, "대화 기록이 올바르지 않아요");
  return contents as Content[];
}

export interface StepResult {
  /** 이번 단계에서 기록에 덧붙일 내용 (model 응답, 필요하면 functionResponse) */
  append: Content[];
  /** true 면 답이 끝났다. false 면 도구 결과를 붙였으니 브라우저가 다시 불러야 한다 */
  done: boolean;
  /** 이번에 실행한 도구 (화면 표시용) */
  tools: string[];
}

const FALLBACK_TEXT = "지금은 답을 만들지 못했어요. 질문을 조금 바꿔 다시 물어봐 주세요.";

/** 모델 응답이 시간 안에 오지 않음 (Hosting 리라이트 60초 안에 안내까지 돌려주려고 한 호출을 자른다) */
export class AgentTimeoutError extends Error {
  constructor() {
    super("답이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.");
    this.name = "AgentTimeoutError";
  }
}
/** 한 번의 모델 호출 제한 시간: 처음 45초, 다시 시도는 40초 (짧은 답 모드) */
export const STEP_TIMEOUT_MS = { first: 45_000, retry: 40_000 } as const;

/**
 * CareOS 2.0 §6.3: 외부 LLM 으로 보내기 직전, 부모가 쓴 글(user 의 text)에서 개인정보를 토큰으로 바꾼다.
 * 도구 결과(공개 시설 정보)·이미지는 건드리지 않는다. 같은 입력이면 같은 결과라 매 단계 다시 가려도 기록이 어긋나지 않는다.
 */
export function maskForLlm(history: Content[]): Content[] {
  return history.map((c) =>
    c.role !== "user"
      ? c
      : { ...c, parts: (c.parts ?? []).map((p) => (typeof p.text === "string" ? { ...p, text: scrubPII(p.text).text } : p)) },
  );
}

/** 이번 호출에 보낼 기록·지시·도구 (P4: 오래된 질문 줄이기 + 질문에 필요한 묶음만) */
/** 평가를 통과해 저가 모델로 보내는 묶음 (AI_LITE_GROUPS, 쉼표). 비어 있으면 전부 기본 모델 */
export const liteGroups = () =>
  new Set((process.env.AI_LITE_GROUPS ?? "").split(",").map((x) => x.trim()).filter(Boolean));

/** 이번 질문의 묶음이 모두 저가 모델 허용 묶음이면 저가 모델 (한 질문 안에서는 묶음이 고정이라 모델도 고정) */
export function routeModel(groups: Set<string>): string {
  const lite = liteGroups();
  return lite.size && groups.size && [...groups].every((g) => lite.has(g)) ? LITE_MODEL() : GEMINI_MODEL();
}

export function prepareCall(history: Content[], profile: string | null = null, target: QuestionTarget | null = null) {
  const contents = compactHistory(history);
  const groups = selectGroups(contents, target);
  const names = new Set(toolNamesFor(groups));
  const system = [buildSystem(groups), profile, target && targetLine(target)].filter(Boolean).join("\n\n");
  return { contents, groups, model: routeModel(groups), systemInstruction: system, tools: TOOLS.filter((t) => names.has(t.name!)) };
}

/** model: 평가 모드에서만 지정 (그 밖에는 묶음별 라우팅) */
export async function agentStep(uid: string, history: Content[], opts: { model?: string; retry?: boolean } = {}): Promise<StepResult> {
  // 질문의 대상은 코드로 먼저 확인한다 (모델 호출 없음). 한 질문 안의 여러 단계에서는 같은 값이 나온다
  const [profile, target] = await Promise.all([profileLine(uid).catch(() => null), resolveQuestion(uid, history).catch(() => null)]);
  const call = prepareCall(history, profile, target);
  // 시간 초과 뒤 다시 시도: 답 길이 상한을 낮추고 짧게 답하라는 지시를 덧붙인다 (같은 도구·같은 기록)
  const systemInstruction = opts.retry ? `${call.systemInstruction}\n\n(앞선 시도가 시간 초과됐다. 도구는 꼭 필요한 것만 쓰고, 핵심만 5줄 안으로 짧게 답한다.)` : call.systemInstruction;
  // 비용·한도는 aiGateway 가 본다 (호출 문맥: 상담 라우트의 withAiContext)
  let res: Awaited<ReturnType<typeof aiGenerate>>;
  try {
    res = await aiGenerate({
    model: opts.model ?? call.model,
    contents: maskForLlm(call.contents),
    config: {
      systemInstruction,
      tools: [{ functionDeclarations: call.tools }],
      // 모바일용 짧은 답. 상한을 낮게 둬 반복 생성이 시간 제한(45초)까지 가지 않게 한다
      maxOutputTokens: opts.retry ? 1024 : 2048,
      // 채팅이라 생각 수준을 낮춘다 (기본 대비 약 2~3배 빠름, 2026-11 측정). MINIMAL 은 이 모델에서 지원하지 않는다
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      // Hosting 리라이트 60초 안에 오류 안내까지 돌아오도록 한 번의 호출을 자른다
      abortSignal: AbortSignal.timeout(opts.retry ? STEP_TIMEOUT_MS.retry : STEP_TIMEOUT_MS.first),
    },
  });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === "AbortError" || name === "TimeoutError") throw new AgentTimeoutError();
    throw e;
  }

  // 응답 parts 는 thoughtSignature 까지 그대로 기록에 남긴다 (다음 요청에 그대로 돌려줘야 한다)
  const parts: Part[] = res.candidates?.[0]?.content?.parts ?? [];
  const calls = parts.filter((p) => p.functionCall?.name);
  if (parts.length === 0) {
    return { append: [{ role: "model", parts: [{ text: FALLBACK_TEXT }] }], done: true, tools: [] };
  }
  const model: Content = { role: "model", parts };
  if (calls.length === 0) return { append: [model], done: true, tools: [] };

  const responses: Part[] = await Promise.all(
    calls.map(async (p) => {
      const fc = p.functionCall!;
      let out: unknown;
      try {
        // 이번 호출에 선언한 도구만 실행한다
        out = call.tools.some((t) => t.name === fc.name)
          ? await runTool(uid, fc.name!, (fc.args ?? {}) as ToolInput, target)
          : { error: `지금은 쓸 수 없는 도구: ${fc.name}` };
      } catch (e) {
        console.error("agent tool failed", fc.name, e);
        out = { error: "도구 실행 중 오류가 났어요" };
      }
      const response = out && typeof out === "object" && !Array.isArray(out) ? (out as Record<string, unknown>) : { result: out };
      return { functionResponse: { id: fc.id, name: fc.name, response } };
    }),
  );
  return { append: [model, { role: "user", parts: responses }], done: false, tools: calls.map((p) => p.functionCall!.name!) };
}
