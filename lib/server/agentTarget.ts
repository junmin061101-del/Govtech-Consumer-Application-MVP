// 이번 질문이 무엇에 대한 것인지 코드로 정한다 (모델 호출 없음).
// 우선순위: 질문에 적힌 혜택 이름 > 화면에서 넘어온 대상(혜택·시설 카드) > 앞 질문에서 다룬 대상.
// 브라우저가 보낸 기록은 믿지 않는다: 대상 ID 는 서버 자료에 있는지 확인하고, 이름은 서버 자료의 이름을 쓴다.
import type { Content } from "@google/genai";
import { loadBenefitIndex, myRegionCodes } from "./benefits";
import { findBenefits, mentionedPolicies, type MatchKind } from "./benefitLookup";
import { facilityById } from "./facilities";
import { SERVICES } from "./services";
import { store } from "./store";
import { turnStarts } from "./agentPrompt";

export type TargetType = "benefit" | "facility";
export interface Ref {
  type: TargetType;
  id: string;
  name: string;
}
export interface QuestionTarget {
  /** 질문에 적힌 혜택 이름들 (색인에 있는 이름) */
  named: { name: string; status: "FOUND" | "AMBIGUOUS"; match: MatchKind | null; id?: string; title?: string }[];
  /** 화면에서 넘어온 대상 (서버에서 확인함) */
  topic: (Ref & { action: "apply" | "check" }) | null;
  /** 앞 질문에서 마지막으로 다룬 대상 */
  previous: Ref | null;
  /** 앞 답에 보여 준 목록 (보여 준 순서) */
  shown: Ref[];
  /** 부모가 이번 질문에서 신청을 하겠다고 했는가 (단순 문의면 신청 작업을 만들지 않는다) */
  wantsToApply: boolean;
}

const CONTEXT = /^\[오늘[^\]]*\]\s*/;
const textOf = (c: Content | undefined) => (c?.parts ?? []).map((p) => (typeof p.text === "string" && !p.thought && !p.text.startsWith("[아이사랑 화면 정보]") ? p.text : "")).join("\n").trim();
/** 앱이 붙인 앞머리를 뺀 질문 글 */
export const questionText = (c: Content | undefined) => textOf(c).replace(CONTEXT, "").trim();

const TOPIC = /대상: (혜택|시설) ([\w:-]{1,80}) "([^"]{0,120})" \((신청하고 싶어함|자격 확인 원함)\)\]/;

// --- 신청 의사 ---

/** 묻는 말 ('신청 방법 알려줘'·'신청할 수 있어?'는 문의다) */
const ASKING = /방법|어떻게|서류|자격|조건|대상|기간|언제|얼마|금액|가능해|가능한|수\s*있|되나|돼\?|될까|뭐야|뭐가|무엇|알려|궁금|차이/;
const APPLYING = /신청(?:서)?\s*(?:을|를)?\s*(?:해\s*줘|할래|할게|하고\s*싶|하려|하자|해\s*볼|시작(?:할|하|해)|진행(?:할|하|해)|준비\s*시작|도와|같이|부탁|하러)|신청\s*(?:페이지|링크|사이트|화면|주소)|공식\s*(?:페이지|사이트|홈페이지)|접수\s*(?:할래|할게|해\s*줘|하고\s*싶|하러)|등록\s*대기\s*(?:신청)?\s*(?:할래|같이|도와|해\s*줘)|(?:페이지|사이트|링크)\s*(?:열어|띄워|보여|줘)|신청$/;
const YES = /^(?:응|네|넵|예|어|그래|좋아|좋아요|ㅇㅇ|ㅇㅋ|오케이|ok|부탁해|부탁해요|해줘|열어줘|시작해|시작할래|시작하자|진행해|진행해줘|그렇게\s*해줘)[\s.!~요]*$/i;

export function wantsToApply(question: string, previousAnswer = ""): boolean {
  const q = question.trim();
  if (APPLYING.test(q)) {
    // '신청해줘'·'신청 페이지 열어줘'가 있으면 '방법 알려줘'가 같이 있어도 신청 의사로 본다. 다만 '신청 페이지가 뭐야' 같은 문의는 아니다
    if (!ASKING.test(q)) return true;
    return /신청(?:서)?\s*(?:해\s*줘|할래|할게|하고\s*싶|하자|시작(?:할|하|해)|준비\s*시작)|(?:페이지|사이트|링크)\s*(?:열어|띄워)/.test(q);
  }
  return YES.test(q) && /신청|접수/.test(previousAnswer.slice(-300));
}

// --- 앞 대화 ---

const asRef = (type: unknown, id: unknown, name: unknown): Ref | null =>
  (type === "benefit" || type === "facility") && typeof id === "string" && /^[\w:-]{1,80}$/.test(id) ? { type, id, name: typeof name === "string" ? name.slice(0, 80) : "" } : null;

/** 도구 결과 하나에서 다룬 대상 (하나로 정해진 것만) */
function refOfPart(name: string, args: Record<string, unknown>, res: Record<string, unknown>): Ref | null {
  if (res.error) return null;
  if (name === "find_benefit" && res.status === "FOUND") return asRef("benefit", (res.benefit as Record<string, unknown>)?.id, (res.benefit as Record<string, unknown>)?.name);
  if (name === "find_facility" && res.status === "FOUND") return asRef("facility", (res.facility as Record<string, unknown>)?.id, (res.facility as Record<string, unknown>)?.name);
  if (name === "show_apply_link") {
    const t = (res.target ?? {}) as Record<string, unknown>;
    return asRef(t.type, t.id, t.name);
  }
  if (name === "get_official_requirements" || name === "start_application" || name === "record_application") return asRef(args.target_type, args.target_id, res.name);
  return null;
}
function listOfPart(name: string, res: Record<string, unknown>): Ref[] {
  const rows = (v: unknown, type: TargetType) => (Array.isArray(v) ? v : []).flatMap((x: Record<string, unknown>) => asRef(type, x?.id, x?.name) ?? []);
  if (name === "search_facilities") return [...rows(res.matches, "facility"), ...rows(res.full_examples, "facility")];
  if (name === "match_benefits") return rows(res.benefits, "benefit");
  if (name === "find_benefit" && res.status === "AMBIGUOUS") return rows(res.candidates, "benefit");
  if (name === "find_facility" && res.status === "AMBIGUOUS") return rows(res.candidates, "facility");
  return [];
}

/** 앞 질문들에서 마지막으로 다룬 대상과, 마지막으로 보여 준 목록(답에 나온 순서) */
export function fromHistory(history: Content[]): { previous: Ref | null; shown: Ref[]; answer: string } {
  const starts = turnStarts(history);
  let previous: Ref | null = null;
  let shown: Ref[] = [];
  let answer = "";
  for (let k = 0; k < starts.length - 1; k++) {
    const turn = history.slice(starts[k], starts[k + 1]);
    const t = TOPIC.exec(textOf(turn[0]));
    if (t) previous = asRef(t[1] === "혜택" ? "benefit" : "facility", t[2], t[3]) ?? previous;
    const args = new Map<string, Record<string, unknown>>();
    let list: Ref[] = [];
    let inTurn: Ref | null = null;
    for (const c of turn)
      for (const p of c.parts ?? []) {
        if (p.functionCall?.name) args.set(p.functionCall.id ?? p.functionCall.name, (p.functionCall.args ?? {}) as Record<string, unknown>);
        const fr = p.functionResponse;
        if (!fr?.name) continue;
        const res = (fr.response ?? {}) as Record<string, unknown>;
        const ref = refOfPart(fr.name, args.get(fr.id ?? fr.name) ?? {}, res);
        if (ref) previous = inTurn = ref;
        const l = listOfPart(fr.name, res);
        if (l.length) list = l;
      }
    answer = turn.filter((c) => c.role === "model").map(textOf).filter(Boolean).at(-1) ?? "";
    if (list.length) {
      // 답 글에 나온 이름만, 나온 순서대로 ('그중 첫 번째' = 부모가 본 첫 번째). 답에 이름이 없으면 도구 순서
      const inAnswer = list.map((r) => ({ r, at: r.name ? answer.indexOf(r.name) : -1 })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).map((x) => x.r);
      shown = inAnswer.length ? inAnswer : list;
      // 목록만 보여 준 질문이면 그 앞의 한 대상을 이어 가지 않는다
      if (!inTurn) previous = shown.length === 1 ? shown[0] : null;
    }
  }
  return { previous, shown: shown.slice(0, 8), answer };
}

// --- 정하기 ---

/** 앞 목록의 순서를 가리키는 말 */
const ORDINAL = /그\s*중|첫\s*(?:번\s*째|째)|두\s*번\s*째|둘째|세\s*번\s*째|셋째|\d\s*번(?:째)?|마지막|위에|아까|방금|목록/;

/** 대상 ID → 서버 자료의 이름. 자료에 없으면 버린다 */
async function verify(r: Ref | null): Promise<Ref | null> {
  if (!r) return null;
  const doc = await (r.type === "benefit" ? store().get<{ name: string }>(SERVICES, r.id) : facilityById(r.id)).catch(() => null);
  return doc ? { type: r.type, id: r.id, name: doc.name } : null;
}

/** 혜택 이름이 있을 만한 질문인가 (아니면 색인을 읽지 않는다) */
const MAYBE_BENEFIT = /수당|급여|학비|보육료|이용권|바우처|장려금|축하금|지원|돌봄\s*서비스|아이\s*돌봄|혜택|신청|얼마|금액|서류|감면|할인|검진|도우미|건강관리|양육|유치원비|기저귀|분유|휴직/;

export async function resolveQuestion(uid: string, history: Content[]): Promise<QuestionTarget> {
  const starts = turnStarts(history);
  const cur = history[starts.at(-1) ?? 0];
  const q = questionText(cur);
  const h = fromHistory(history);
  const [previous, shown] = await Promise.all([verify(h.previous), Promise.all(ORDINAL.test(q) ? h.shown.map(verify) : [])]);
  const out: QuestionTarget = { named: [], topic: null, previous, shown: shown.flatMap((r) => (r ? [r] : [])), wantsToApply: wantsToApply(q, h.answer) };

  if (MAYBE_BENEFIT.test(q) || MAYBE_BENEFIT.test(q.replace(/\s+/g, ""))) {
    try {
      const idx = await loadBenefitIndex();
      const names = mentionedPolicies(q, idx.items).slice(0, 3);
      const mine = names.length ? await myRegionCodes(uid).catch(() => []) : [];
      for (const n of names) {
        const r = findBenefits(n, idx.items, { myRegions: mine });
        if (r.status === "NOT_FOUND") continue;
        const one = r.status === "FOUND" && r.candidates[0].for_my_region ? r.candidates[0] : null;
        out.named.push({ name: n, status: one ? "FOUND" : "AMBIGUOUS", match: r.match, ...(one ? { id: one.id, title: one.name } : {}) });
      }
    } catch (e) {
      console.error("question target failed", (e as Error)?.name ?? "error"); // 못 정해도 상담은 이어 간다 (도구로 찾는다)
    }
  }
  const t = TOPIC.exec(textOf(cur));
  if (t) {
    const type: TargetType = t[1] === "혜택" ? "benefit" : "facility";
    const ok = await verify({ type, id: t[2], name: "" });
    if (ok) out.topic = { ...ok, action: t[4] === "신청하고 싶어함" ? "apply" : "check" };
  }
  return out;
}

const KIND = { benefit: "혜택", facility: "시설" } as const;
const line = (r: Ref) => `${KIND[r.type]} ${r.id} "${r.name}"`;

/** 시스템 지시 끝에 붙이는 '이번 질문의 대상' (공개 자료의 ID·이름만) */
export function targetLine(t: QuestionTarget): string | null {
  const out: string[] = [];
  const found = t.named.filter((n) => n.status === "FOUND");
  const unsure = t.named.filter((n) => n.status === "AMBIGUOUS");
  if (found.length) out.push(`질문에 적힌 혜택: ${found.map((n) => `${line({ type: "benefit", id: n.id!, name: n.title! })}`).join(", ")}. 이 ID 로 바로 get_official_requirements 를 부른다.`);
  if (unsure.length) out.push(`질문에 적힌 혜택 이름: ${unsure.map((n) => `"${n.name}"`).join(", ")} — 후보가 여럿이라 find_benefit 으로 확인한다.`);
  if (t.topic && !t.named.length) out.push(`화면에서 고른 대상: ${line(t.topic)}.`);
  else if (t.topic && !found.some((n) => n.id === t.topic!.id)) out.push(`화면에서 고른 대상(${line(t.topic)})과 다른 혜택을 물었다. 질문에 적힌 것을 따르고 앞 대상의 내용을 섞지 않는다.`);
  if (!t.named.length && !t.topic && t.previous) out.push(`앞에서 다룬 대상: ${line(t.previous)}. '그거·거기'처럼 이어 물으면 이 대상이다. 새 대상을 말하면 쓰지 않는다.`);
  if (t.shown.length > 1) out.push(`앞 답에 보여 준 순서: ${t.shown.map((r, i) => `${i + 1}) ${r.name} (${r.id})`).join(" · ")}. '첫 번째·두 번째'는 이 순서다.`);
  return out.length ? `[대상 확인 — 앱이 서버 자료로 확인한 값]\n${out.map((x) => `- ${x}`).join("\n")}` : null;
}
