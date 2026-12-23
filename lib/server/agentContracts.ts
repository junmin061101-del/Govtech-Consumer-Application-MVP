// CareOS 2.0 실행 도구 계약 9개 (시스템 전체 계약). 호출마다 ① 스키마 검증 ② 소유자 ③ 작업 상태 ④ 감사 기록.
// - 상담 모델에 노출하는 것은 일부(match_benefits·get_official_requirements·start_application·track_application)뿐.
// - submit_application 은 서버 내부 전용: "부모 제출 준비 완료"를 확인할 뿐 제출을 실행하지 않는다. 승인 토큰·제출 실행을 모델에 노출하지 않는다.
// - 가족 상세 정보(이름·생년월일 등)의 **서버 저장**은 개인정보 처리방침·법률 검토 전까지 꺼져 있다.
//   prepare_application 은 값을 받지 않는다: 부모 브라우저 안의 채우기 흐름('내 신청' 1회 입력 → 확장 프로그램 미리보기·승인)을 안내하고 칸 이름만 다룬다.
import { z } from "zod";
import { isAllowedAction, reviewMatches, type TaskState } from "@/agent/stateMachine";
import { excerpt } from "@/lib/sourceExcerpt";
import { asOfText } from "@/lib/benefits";
import { eligibilityFor, listBenefits, loadBenefitIndex } from "./benefits";
import { benefitLink } from "./benefitLink";
import { lookupBenefit, otherSourceOf } from "./benefitLookup";
import { logLookup } from "./agentDiag";
import { HttpError } from "./http";
import { SERVICES, sourceAsOf, type StoredService } from "./services";
import { siteLevels, SITE_LABEL } from "./sites";
import { store } from "./store";
import { AGENT_TASKS, applyClientEvent, createTask, getTask, runCheck, view, type AgentTask } from "./tasks";
import { FAMILY_FIELDS, FILL_SITES } from "@/lib/familyFields";
import { type ApplyCard, type ApplySite, type RecordCard } from "@/lib/applySites";

/** 가족 상세 정보를 서버에 저장하는 기능 (꺼짐: 법률 검토·처리방침 전). 브라우저 안 1회 입력 채우기와는 별개 */
export const PERSONAL_DETAIL_INPUT_ENABLED = false;

/**
 * 신청서 채우기 안내 (값 없음). 작업이 사전 작성 단계(EXECUTE)이고 어댑터가 있는 사이트일 때만 available.
 * 운영에서는 모든 사이트가 L2(인계)라 EXECUTE 에 오지 않는다 → 실제로는 테스터·합성 환경에서만 열린다.
 */
export function fillGuide(task: Pick<AgentTask, "machine" | "target">) {
  const site = task.target.site;
  const available = task.machine.state === "EXECUTE" && (FILL_SITES as readonly string[]).includes(site ?? "");
  return {
    available,
    mode: "BROWSER_ONLY" as const,
    where: "AI 상담 '내 신청' → '신청서 채울 정보 입력'",
    fields: FAMILY_FIELDS.map(([, label]) => label),
    steps: [
      "'내 신청'에서 신청서에 넣을 가족 정보를 한 번 입력해요 (저장하지 않아요)",
      "공식 사이트 화면에서 CareOS 확장 프로그램이 넣을 내용을 미리 보여 줘요",
      "부모님이 고른 칸만 입력해요. 입력한 정보가 바뀌면 다시 확인해요",
      "서류 파일은 부모님이 직접 골라요",
      "본인인증과 최종 제출 버튼은 부모님이 직접 눌러요",
    ],
    server_stores_values: false,
    never_ask_in_chat: "이름·연락처·주소·주민등록번호 같은 정보는 상담 대화로 받지 않아요",
  };
}

const taskId = z.string().regex(/^[\w-]{1,40}$/);
const targetType = z.enum(["facility", "benefit"]);
const targetId = z.string().regex(/^[\w:-]{1,80}$/);

export const CONTRACTS = {
  search_facilities: z.object({ region: z.string().regex(/^\d{10}$/), ageMonths: z.number().int().min(0).max(120).optional(), careHours: z.object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) }).optional() }).strict(),
  match_benefits: z.object({ status: z.enum(["ALL", "ELIGIBLE", "CHECK"]).default("ALL"), limit: z.number().int().min(1).max(20).default(8) }).strict(),
  get_official_requirements: z.object({ targetType, targetId }).strict(),
  prepare_application: z.object({ taskId, filledFields: z.array(z.string().regex(/^[\w.-]{1,60}$/)).max(80) }).strict(),
  request_user_action: z.object({ taskId, actionType: z.enum(["AUTH", "SUBMIT", "DOCUMENT", "CHECK_STATUS"]), guide: z.string().max(300) }).strict(),
  request_approval: z.object({ taskId, summary: z.array(z.object({ label: z.string().max(40), value: z.string().max(120) }).strict()).max(30) }).strict(),
  submit_application: z.object({ taskId, reviewId: z.string().regex(/^[0-9a-f]{32}$/) }).strict(),
  verify_receipt: z.object({ taskId, evidence: z.object({ source: z.enum(["result_page", "status_page", "parent"]), receiptNo: z.string().max(40).optional(), note: z.string().max(80).optional() }).strict() }).strict(),
  track_application: z.object({ taskId }).strict(),
} as const;
export type ContractName = keyof typeof CONTRACTS;

/** 계약마다 허용 상태 (작업이 있는 계약만) */
const REQUIRED_STATE: Partial<Record<ContractName, TaskState[]>> = {
  prepare_application: ["EXECUTE"],
  request_user_action: ["EXECUTE", "WAIT_USER", "SUBMIT", "UNKNOWN", "RECOVERING", "VERIFY"],
  request_approval: ["REVIEW"],
  submit_application: ["SUBMIT"],
  verify_receipt: ["VERIFY", "RECOVERING"],
};

const AUDIT = "agent_contract_audit";

async function audit(uid: string, name: ContractName, task: string | null, ok: boolean, why?: string) {
  // 감사: 계약 이름·작업·결과만 (입력 값 없음)
  await store().set(AUDIT, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, {
    owner: uid,
    contract: name,
    taskId: task,
    ok,
    why: why ?? null,
    at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 90 * 86_400_000),
  });
}

/** 계약 실행 (4단계). 모델 도구·API·확장 프로그램이 모두 이 입구로 */
export async function runContract(uid: string, name: ContractName, raw: unknown, now = new Date()): Promise<unknown> {
  // ① 스키마
  const parsed = CONTRACTS[name].safeParse(raw);
  if (!parsed.success) {
    await audit(uid, name, null, false, "schema");
    throw new HttpError(400, `입력이 올바르지 않아요 (${name})`);
  }
  const input = parsed.data as Record<string, unknown>;
  const tid = typeof input.taskId === "string" ? input.taskId : null;
  // ② 소유자 ③ 상태
  let task: AgentTask | null = null;
  if (tid) {
    task = await getTask(uid, tid); // 남의 작업은 404
    const need = REQUIRED_STATE[name];
    if (need && !need.includes(task.machine.state)) {
      await audit(uid, name, tid, false, `state_${task.machine.state}`);
      throw new HttpError(409, `지금 단계(${task.machine.state})에서는 할 수 없어요`);
    }
  }
  try {
    const out = await handlers[name](uid, input as never, task, now);
    await audit(uid, name, tid, true); // ④
    return out;
  } catch (e) {
    await audit(uid, name, tid, false, e instanceof HttpError ? String(e.status) : "error");
    throw e;
  }
}

type Handler<N extends ContractName> = (uid: string, input: z.infer<(typeof CONTRACTS)[N]>, task: AgentTask | null, now: Date) => Promise<unknown>;

const handlers: { [N in ContractName]: Handler<N> } = {
  async search_facilities(_uid, input) {
    // 지도 검색과 같은 데이터 (상담의 search_facilities 도구가 시간·연령 조건까지 처리)
    const { regionsPayload } = await import("./regions");
    const d = regionsPayload().dongs.find((x) => x.code === input.region);
    if (!d) throw new HttpError(400, "행정동 코드가 올바르지 않아요");
    const { facilitiesInBounds } = await import("./facilities");
    const r = 0.01;
    const { facilities } = await facilitiesInBounds({ swLat: d.center.lat - r, swLng: d.center.lng - r, neLat: d.center.lat + r, neLng: d.center.lng + r });
    const age = input.ageMonths === undefined ? null : Math.floor(input.ageMonths / 12);
    return { facilities: facilities.filter((f) => age === null || f.ageOpen[age]).slice(0, 20).map((f) => ({ id: f.id, name: f.name, kind: f.kind, vacancy: f.vacancy, address: f.address })) };
  },

  async match_benefits(uid, input) {
    const r = await listBenefits(uid);
    const items = r.items.filter((i) => input.status === "ALL" || i.status === (input.status === "ELIGIBLE" ? "ELIGIBLE" : "CHECK"));
    // 색인이 없거나 일부만 읽혔으면 '받을 혜택이 없다'가 아니라 '아직 불러오지 못했다'
    const idx = await loadBenefitIndex();
    const ready = idx.complete;
    // 같은 제도를 다른 공식 자료가 다르게 적었을 수 있다 (아동수당 만 8세 / 만 9세) → 요약을 같이 준다
    const alsoSays = (id: string) => {
      const o = otherSourceOf(id, idx.items);
      return o ? { other_official: { source: o.source === "GOV24" ? "정부24(보조금24)" : "복지로", as_of: asOfText(o.asOf), summary: o.summary } } : {};
    };
    logLookup("match_benefits", { status: ready ? "OK" : "INDEX_NOT_READY", count: items.length });
    return {
      status: ready ? "OK" : "INDEX_NOT_READY",
      as_of: r.asOf,
      counts: r.counts,
      used: { regionCodes: r.used.regionCodes, childMonths: r.used.childMonths },
      benefits: items.slice(0, input.limit).map((i) => ({ id: i.id, name: i.name, agency: i.agency, status: i.status, checks: i.checks, scope: i.scope, summary: i.summary, ...alsoSays(i.id) })),
      shown: Math.min(items.length, input.limit),
      total: items.length,
      scope: "가족 조건으로 고른 추천 앞부분. 여기에 없는 혜택도 있을 수 있다 → 이름을 아는 혜택은 find_benefit",
      notice: "1차 후보예요. 최종 자격은 담당 기관이 정해요. other_official 의 금액·나이가 summary 와 다르면 한쪽만 말하지 않는다.",
    };
  },

  async get_official_requirements(uid, input) {
    const levels = await siteLevels();
    if (input.targetType === "benefit") {
      const s = await store().get<{ name: string; source: string; target: string; criteria: string; content: string; howToApply: string; citation?: { sourceUrl?: string; lastModYmd?: string; refYear?: string }; onlineUrl?: string | null }>(SERVICES, input.targetId);
      if (!s) throw new HttpError(404, "혜택을 찾을 수 없어요");
      const link = benefitLink(s);
      // 길면 앞에서 자르지 않고 금액·나이·기한이 있는 문장을 남긴다
      const part = { target: excerpt(s.target, 600), criteria: excerpt(s.criteria, 600), support_content: excerpt(s.content, 800), how_to_apply: excerpt(s.howToApply, 600) };
      const LABEL = { target: "지원 대상", criteria: "선정 기준", support_content: "지원 내용", how_to_apply: "신청 방법" } as const;
      const keys = Object.keys(part) as (keyof typeof part)[];
      return {
        id: input.targetId,
        name: s.name,
        target: part.target.text,
        criteria: part.criteria.text,
        support_content: part.support_content.text,
        how_to_apply: part.how_to_apply.text,
        // 원문에 없는 항목 / 일부만 담은 항목 (없는 내용을 지어내지 않게)
        missing: keys.filter((k) => !part[k].text).map((k) => LABEL[k]),
        clipped: keys.filter((k) => part[k].clipped).map((k) => LABEL[k]),
        source: s.source === "GOV24" ? "정부24(보조금24)" : "복지로",
        official_url: link.url,
        link_kind: link.kind,
        as_of: asOfText(sourceAsOf(s)),
        // 같은 제도의 다른 공식 자료. 한쪽이 옛 내용일 수 있어(2026년 아동수당 나이·금액) 둘 다 본다
        ...(await otherOfficial(uid, input.targetId)),
        site: SITE_LABEL[link.site],
        support_level: levels[link.site],
        // 2단계 판정(규칙 엔진, 모델 호출 없음): 조건별 충족·불충족·확인 필요 + 근거·질문·구비서류·신청 경로
        eligibility: await (async () => {
          const v = await eligibilityFor(uid, input.targetId).catch(() => null);
          if (!v) return null;
          return {
            verdict: v.verdict,
            conditions: v.conditions.map((c) => ({ condition: c.label, status: c.status, evidence: c.evidence })),
            ask_parent: v.questions,
            required_docs: v.requiredDocs,
            apply_channel: v.channel.note,
            rules_found: !v.noRules,
          };
        })(),
        plan: await planSummary(uid, "benefit", input.targetId),
        notice: "공식 원문 기준이에요. 판정은 1차 판단이고 최종 자격은 담당 기관이 정해요.",
      };
    }
    const { facilityById } = await import("./facilities");
    const f = await facilityById(input.targetId);
    if (!f) throw new HttpError(404, "시설을 찾을 수 없어요");
    const isDaycare = f.kind === "daycare";
    return {
      name: f.name,
      how_to_apply: isDaycare ? "아이사랑(임신육아종합포털)에서 입소대기 신청 — 보호자 로그인·본인인증 후 희망 어린이집·입소 희망일·우선순위 서류를 정해 신청" : "시설 또는 기관 누리집에 문의해 신청",
      official_url: isDaycare ? "https://www.childcare.go.kr/?menuno=175" : f.homepage || "",
      link_kind: isDaycare ? "apply" : f.homepage ? "home" : "none",
      site: isDaycare ? SITE_LABEL.isarang : SITE_LABEL.other,
      support_level: isDaycare ? levels.isarang : "L2",
      documents_hint: "우선순위(맞벌이·다자녀 등)에 따라 재직·가족관계 증빙이 필요할 수 있어요 — search_knowledge 로 최신 안내를 확인",
      plan: await planSummary(uid, "facility", input.targetId),
    };
  },

  async prepare_application(_uid, input, task) {
    // 값을 받지 않는다 (스키마가 칸 이름만 허용). 브라우저 안 채우기 흐름을 안내하고, 칸 이름 개수만 돌려준다
    if (!isAllowedAction(task!.machine.state, "fill_allowed_field")) throw new HttpError(409, "지금은 입력할 수 없어요");
    const guide = fillGuide(task!);
    if (!guide.available) throw new HttpError(409, "이 기관은 아직 신청서 채우기를 지원하지 않아요. 공식 사이트에서 직접 작성해 주세요");
    return { taskId: task!.id, fields: input.filledFields.length, guide };
  },

  async request_user_action(_uid, input, task) {
    // 부모가 직접 할 일 안내 카드 (인증·제출·서류·신청현황 확인). 시스템이 대신 하지 않는다
    const s = task!.machine.state;
    if (input.actionType === "SUBMIT" && s !== "SUBMIT") throw new HttpError(409, "검토를 마친 뒤에 제출 안내를 할 수 있어요");
    if (input.actionType === "AUTH" && !["EXECUTE", "WAIT_USER"].includes(s)) throw new HttpError(409, "지금은 인증 단계가 아니에요");
    return { card: { kind: input.actionType, guide: input.guide, by: "parent", official_url: task!.target.officialUrl } };
  },

  async request_approval(_uid, input, task) {
    // 검토 카드 (값은 저장하지 않는다). 승인은 부모가 화면에서 → events 의 REVIEW_APPROVED(승인 번호)
    return { card: { kind: "REVIEW", items: input.summary, taskId: task!.id, note: "검토한 내용과 화면이 같은지 확인해요. 제출 버튼은 부모님이 직접 눌러요." } };
  },

  async submit_application(_uid, input, task, now) {
    // 서버 내부 전용: 이 승인 번호의 검토 기록이 아직 유효한지(무효·만료 아님)만 알려 준다. 제출 실행 없음
    const r = reviewMatches(task!.machine, input.reviewId, now);
    return { ready: r.ok, why: r.why ?? null, by: "parent", message: r.ok ? "검토한 내용과 같아요. 공식 사이트의 제출 버튼을 부모님이 직접 눌러 주세요." : "검토한 내용과 달라요. 다시 확인해 주세요. (제출은 막지 않아요)" };
  },

  async verify_receipt(uid, input, task) {
    const t = await applyClientEvent(uid, task!.id, { type: "RECEIPT_CONFIRMED", evidence: input.evidence }, task!.stateVersion);
    return { task: view(t) };
  },

  async track_application(_uid, _input, task) {
    return { task: view(task!) };
  },
};

/** 신청 계획 요약 (상담 도구용: 단계 제목·항목, 원문 근거 여부) */
async function planSummary(uid: string, type: "facility" | "benefit", id: string) {
  const { buildPlan } = await import("./plan");
  const p = await buildPlan(uid, type, id).catch(() => null);
  return p ? p.steps.map((s) => ({ step: s.title, by: s.by, from_source: s.fromSource, items: s.items.slice(0, 6) })) : null;
}

/** 상담 도구: 신청 작업 시작 (작업 만들기 + 서버 확인). 지금은 모든 기관 L2 → 공식 사이트 인계 안내 */
export async function startApplication(uid: string, type: "facility" | "benefit", id: string) {
  const t = await createTask(uid, type, id);
  const checked = t.machine.state === "PLAN" ? await runCheck(uid, t.id) : t;
  const v = view(checked);
  return {
    task_id: v.id,
    state: v.machine.state,
    support_level: v.machine.level,
    site: v.siteLabel,
    official_url: v.target.officialUrl,
    next:
      v.machine.state === "HANDED_OFF"
        ? "이 기관은 아직 사전 작성을 지원하지 않아요. 공식 사이트에서 부모님이 직접 신청하도록 준비 서류와 순서를 안내해요."
        : v.machine.state === "CHECK"
          ? "자격 조건을 먼저 확인해야 해요."
          : "사전 작성을 시작할 수 있어요. 본인인증과 최종 제출은 부모님이 직접 해요.",
    // 사전 작성 단계면 브라우저 안 채우기 안내 (값은 상담으로 받지 않는다)
    ...(v.machine.state === "EXECUTE" ? { prefill: fillGuide(checked) } : {}),
  };
}

export async function contractAuditFor(uid: string) {
  return store().list(AUDIT, [["owner", "==", uid]]);
}

export { AGENT_TASKS };

// --- 이름으로 찾기 (읽기 전용: 신청 작업을 만들지 않는다) ---

/** 같은 제도를 다른 공식 원천이 어떻게 적었는지 (나이·금액·기한 문장만 짧게). 없거나 못 읽으면 빈 값 */
async function otherOfficial(uid: string, id: string) {
  try {
    const other = otherSourceOf(id, (await loadBenefitIndex()).items);
    const s = other && (await store().get<StoredService>(SERVICES, other.id));
    if (!s) return {};
    const v = await eligibilityFor(uid, other.id).catch(() => null);
    return {
      other_official: {
        id: other.id,
        source: s.source === "GOV24" ? "정부24(보조금24)" : "복지로",
        as_of: asOfText(sourceAsOf(s)),
        target: excerpt([s.target, s.criteria].filter(Boolean).join("\n"), 260).text,
        support_content: excerpt(s.content, 320).text,
        verdict: v?.verdict ?? null,
        note: "같은 제도의 다른 공식 자료다. 나이·금액·기한이 위와 다르면 한쪽만 말하지 말고 둘 다 출처와 함께 말한 뒤, 담당 기관이나 복지로(129)에서 확인하라고 한다. 같으면 언급하지 않는다.",
      },
    };
  } catch {
    return {};
  }
}

const LOOKUP_NOTE = {
  AMBIGUOUS: "후보가 여러 개다. 하나로 짐작하지 말고 narrow_by 에 맞춰 한 가지만 묻는다. 정해지면 그 id 로 get_official_requirements.",
  OTHER_REGIONS_ONLY: "전국 사업과 부모 지역 사업에서는 이 이름을 찾지 못했고, 다른 지역 사업만 있다. 그 사업들 중에서 고르라고 묻지 않는다. '모아 둔 자료에서 전국이나 우리 지역의 이 혜택은 찾지 못했다'고 말하고, 제도 자체가 없다고 하지 않는다. 복지로(129)나 담당 기관에서 확인하도록 안내한다.",
  NOT_FOUND: "scope 범위에서 이 이름을 찾지 못했다. 이름이 다르거나 범위 밖일 수 있다. '없는 혜택·신청 불가'라고 말하지 않는다.",
  INDEX_NOT_READY: "혜택 자료가 아직 준비되지 않았거나 일부만 읽혔다. 있는지 없는지 알 수 없다. 잠시 뒤 다시 물어봐 달라고 한다.",
  ERROR: "조회 중 오류가 났다. 있는지 없는지 알 수 없다. 잠시 뒤 다시 물어봐 달라고 한다.",
} as const;

/** 상담 도구 find_benefit: 이름 → 하나면 공식 원문까지. 받을 수 있는지(eligibility)는 찾은 다음 따로 판정한다 */
export async function benefitByName(uid: string, name: string, region = "") {
  const r = await lookupBenefit(uid, name, region);
  const scope = r.scope.items ? `CareOS 가 모은 영유아 가정 공공 혜택 ${r.scope.items.toLocaleString("ko-KR")}건 (${r.scope.built_at.slice(0, 10)} 갱신)` : "";
  if (r.status === "AMBIGUOUS" && r.only_other_regions) {
    // 다른 지역 사업들 가운데 고르라고 묻지 않는다 (우리 지역 부모가 받을 수 없는 것들이다)
    logLookup("find_benefit", { status: "OTHER_REGIONS_ONLY", match: r.match, count: r.total });
    return { status: "OTHER_REGIONS_ONLY" as const, match: r.match, total: r.total, other_region_examples: r.candidates.slice(0, 3).map((c) => ({ name: c.name, region: c.region })), scope, note: LOOKUP_NOTE.OTHER_REGIONS_ONLY };
  }
  if (r.status !== "FOUND") {
    logLookup("find_benefit", { status: r.status, match: r.match, count: r.total });
    return { status: r.status, match: r.match, narrow_by: r.narrow_by, total: r.total, candidates: r.candidates, other_regions: r.other_regions, scope, note: LOOKUP_NOTE[r.status] };
  }
  const c = r.candidates[0];
  const detail = (await runContract(uid, "get_official_requirements", { targetType: "benefit", targetId: c.id }).catch(() => null)) as Record<string, unknown> | null;
  logLookup("find_benefit", { status: "FOUND", match: r.match, count: 1, link: detail?.link_kind as string | undefined, error: detail ? undefined : "DETAIL" });
  return {
    status: "FOUND" as const,
    match: r.match,
    benefit: c,
    detail,
    other_regions: r.other_regions,
    scope,
    note: [
      r.match === "partial" ? "이름이 정확히 같지는 않다. 찾은 이름을 먼저 말한다." : "",
      c.for_my_region ? "" : "다른 지역 사업이다. 어느 지역 사업인지 먼저 말한다.",
      detail ? "금액·대상·기한은 detail 에 있는 것만 말한다." : "혜택은 찾았지만 상세를 읽지 못했다. summary 까지만 말하고 잠시 뒤 다시 물어봐 달라고 한다.",
    ].filter(Boolean).join(" "),
  };
}

/** 상담 도구 find_facility: 이름(+지역) 또는 ID → 하나면 정보, 여러 곳이면 후보 */
export async function facilityByName(uid: string, input: { id?: string; name?: string; place?: string }) {
  const { facilitySummary, findDongs } = await import("./agent");
  const { lookupFacility } = await import("./facilityLookup");
  const r = await lookupFacility(uid, input, findDongs);
  logLookup("find_facility", { status: r.status, match: r.match, count: r.total });
  if (r.status === "FOUND")
    return { status: r.status, match: r.match, facility: facilitySummary(r.facilities[0], null), note: r.match === "partial" ? "이름이 정확히 같지는 않다. 찾은 이름을 먼저 말한다." : "빈자리는 정원−현원 추정치다." };
  return {
    status: r.status,
    match: r.match,
    total: r.total,
    candidates: r.facilities.map((f) => ({ id: f.id, name: f.name, address: f.address, type: f.type })),
    scope: r.scope,
    note:
      r.status === "AMBIGUOUS"
        ? "여러 곳이다. 하나로 짐작하지 말고 어느 지역인지 묻는다."
        : r.status === "NOT_FOUND"
          ? "scope 범위에서 찾지 못했다. 지역이나 정확한 이름을 묻는다. '없는 시설'이라고 하지 않는다."
          : LOOKUP_NOTE.ERROR,
  };
}

// --- Agent 2.0 코파일럿 도구 (docs/agent/AGENT_2_0_COPILOT_SPEC.md) ---

/**
 * 상담 도구 show_apply_link: 신청 작업을 만들거나 이어서, 공식 신청 페이지 링크·사이트·WebView 허용 여부·준비 항목을 돌려준다.
 * 화면은 이 결과(서버가 만든 주소)로만 '공식 신청 페이지' 버튼을 만든다 — 모델이 쓴 주소는 쓰지 않는다.
 */
export async function showApplyLink(uid: string, type: "facility" | "benefit", id: string, opts: { createTask?: boolean } = {}): Promise<ApplyCard> {
  const { siteEmbed } = await import("./sites");
  const { listTasks, resolveTarget } = await import("./tasks");
  // 같은 대상으로 공식 사이트에 넘긴 작업(아직 신청 기록 없음, 30일 안)이 있으면 이어 쓴다 — 내 신청에 같은 항목이 쌓이지 않게
  const recent = (await listTasks(uid)).find(
    (x) => x.target.type === type && x.target.id === id && x.machine.state === "HANDED_OFF" && !x.userReport && Date.now() - Date.parse(x.updatedAt) < 30 * 86_400_000,
  );
  // 부모가 신청하겠다고 하지 않았으면(주소만 물음) 신청 작업을 만들지 않고 카드만 보여 준다
  const t = recent ?? (opts.createTask === false ? null : await getTask(uid, (await startApplication(uid, type, id)).task_id));
  // 링크는 늘 지금 자료로 다시 만든다 (예전 작업에 남은 주소·종류를 쓰지 않는다)
  const target = await resolveTarget(type, id);
  const embed = await siteEmbed();
  const site = target.site as ApplySite;
  const url = /^https?:\/\//.test(target.officialUrl) ? target.officialUrl : "";
  const kind = url ? (target.linkKind ?? "home") : "none";
  let how: string | null = null;
  let prep: ApplyCard["prep"];
  if (type === "benefit") {
    const { eligibilityFor } = await import("./benefits");
    const v = await eligibilityFor(uid, id).catch(() => null);
    if (kind !== "apply") {
      const s = await store().get<{ howToApply?: string }>(SERVICES, id);
      how = excerpt(s?.howToApply, 160).text || null;
    }
    prep = [
      { label: "지원 대상 확인", status: v?.verdict === "ELIGIBLE" ? "ok" : "check" },
      { label: "신청 방법 확인", status: v?.channel?.note ? "ok" : "check" },
      { label: v?.requiredDocs?.length ? `필요 서류 안내 (${v.requiredDocs.length}가지)` : "필요 서류 안내", status: "info" },
    ];
  } else {
    prep = [
      { label: "입소 대상·우선순위 확인", status: "check" },
      { label: "신청 방법 확인", status: "ok" },
      { label: "필요 서류 안내", status: "info" },
    ];
  }
  return {
    card: "apply",
    task_id: t?.id ?? null,
    target: { type, id, name: target.name },
    site,
    site_label: SITE_LABEL[target.site],
    official_url: url,
    link_kind: kind,
    how,
    // 기본은 앱 안 '신청 진행 중' 화면 (https 주소, 서버 설정으로 브라우저 열기로 돌린 사이트 제외)
    embeddable: /^https:\/\//i.test(url) && embed[site] !== "external",
    prep,
  };
}

/** 상담 도구 record_application: 부모가 '신청을 마쳤다'고 말했을 때 신청 기록 (공식 접수 확인 아님) */
export async function recordFromChat(uid: string, type: "facility" | "benefit", id: string): Promise<RecordCard> {
  const { listTasks, recordApplication } = await import("./tasks");
  // 모델이 대상 ID 대신 작업 ID 를 넣는 일이 있어 둘 다 받는다 (내 작업 목록 안에서만 찾는다)
  const mine = await listTasks(uid);
  const existing = mine.find((x) => x.target.type === type && x.target.id === id) ?? mine.find((x) => x.id === id);
  const taskId = existing?.id ?? (await startApplication(uid, type, id)).task_id;
  const t = await recordApplication(uid, taskId, { submitted: true });
  return {
    card: "record",
    task_id: t.id,
    name: t.target.name,
    user_confirmed: Boolean(t.userReport),
    verified: t.machine.state === "COMPLETED",
    applied_on: t.userReport?.appliedOn ?? null,
    follow_up_on: t.followUp?.on ?? null,
  };
}
