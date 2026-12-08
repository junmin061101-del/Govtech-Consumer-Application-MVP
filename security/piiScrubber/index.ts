// CareOS 2.0 §6.3 LLM PII 스크러버 — 외부 LLM 에 부모·아이 개인정보가 나가지 않게 한다.
// 원본 → 토큰: 이름 [USER_NAME] · 아이 이름 [CHILD_NAME] · 상세주소 [ADDR] · 전화번호 [PHONE] · 소득 금액 [INCOME]
// (주민번호는 L0 — 받지도 않지만 섞여 들어오면 [RRN] 으로 가린다)
// - scrubPII 는 LLM 호출 직전 미들웨어(guardOutbound)로 강제하고, 디버그 로그·에러도 같은 스크러버를 지난다(safeLog).
// - 복원(restore)은 FILL_FIELDS 직전 기기 안에서만. LLM 응답에 실제 값이 섞여 오면 그 자체가 유출이라 복원하지 않는다.

export type PiiToken = "[USER_NAME]" | "[CHILD_NAME]" | "[ADDR]" | "[PHONE]" | "[INCOME]" | "[RRN]";

/** 스크러버가 알고 있는 이 가족의 값 (기기 메모리에서만) */
export interface PiiProfile {
  userName?: string | null;
  childNames?: (string | null | undefined)[];
  address?: string | null;
  phone?: string | null;
  incomeAmounts?: (string | number)[];
}

export interface ScrubResult {
  text: string;
  /** 토큰 → 원래 값들 (복원용, 기기 밖으로 보내지 않는다) */
  map: Partial<Record<PiiToken, string[]>>;
  /** 가린 건수 */
  count: number;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const digits = (s: string) => s.replace(/\D/g, "");

/** 패턴으로 찾는 값 (프로필을 몰라도 가린다) */
const PATTERNS: { token: PiiToken; re: RegExp }[] = [
  { token: "[RRN]", re: /\d{6}\s*-\s*[1-8]\d{6}|\b\d{6}[1-8]\d{6}\b/g },
  { token: "[PHONE]", re: /(?:\+82[-\s]?)?0(?:1[016789]|2|[3-6][1-5]|70)[-\s.)]?\d{3,4}[-\s.]?\d{4}/g },
  // 동·호수를 먼저, 그다음 도로명·지번 상세주소: "101동 1203호", "...로 12", "...길 3-4", "...동 12-3번지"
  { token: "[ADDR]", re: /\d{1,4}\s?동\s?\d{1,5}\s?호/g },
  { token: "[ADDR]", re: /[가-힣0-9]+(?:로|길)\s?\d+(?:-\d+)?(?:번길\s?\d+)?|[가-힣]+동\s?\d{1,5}(?:-\d{1,5})?\s?번지/g },
  // 소득·급여 금액: "월 350만원", "연봉 4,200만 원", "소득 2억", "3,500,000원"
  { token: "[INCOME]", re: /(?:월|연|연봉|월급|소득|급여|수입|세전|세후)?\s?\d[\d,]*(?:\.\d+)?\s?(?:억|천만|백만|만)?\s?원|\d[\d,]*\s?(?:억|천만|백만|만)\s?원?(?=\s|$|[.,)])/g },
];

/** 이름 앞뒤 문맥 패턴: "아이 이름은 김하늘", "제 이름은 박민수" */
// 이름(2~4자, 짧은 쪽부터) 뒤에 오는 말: 조사·서술어
const AFTER_NAME = "(?=예요|이에요|이고|이랑|이야|입니다|이며|[은는이가을를의에도와과랑,.\\s!?)]|$)";
const NAME_CONTEXT: { token: PiiToken; re: RegExp }[] = [
  { token: "[CHILD_NAME]", re: new RegExp(`((?:아이|애기|아기|딸|아들|첫째|둘째|셋째|자녀)(?:의)?\\s*(?:이름은?|이름이|는|은)\\s*)([가-힣]{2,4}?)${AFTER_NAME}`, "g") },
  { token: "[USER_NAME]", re: new RegExp(`((?:제|저의|내|보호자|엄마|아빠|신청인)\\s*(?:이름은?|이름이|성함은?)\\s*)([가-힣]{2,4}?)${AFTER_NAME}`, "g") },
];

function push(map: ScrubResult["map"], token: PiiToken, value: string) {
  const list = (map[token] ??= []);
  if (!list.includes(value)) list.push(value);
}

/** 텍스트에서 개인정보를 토큰으로 바꾼다. profile 이 있으면 그 값은 문맥과 상관없이 모두 가린다 */
export function scrubPII(text: string, profile: PiiProfile = {}): ScrubResult {
  const map: ScrubResult["map"] = {};
  let count = 0;
  let out = String(text ?? "");

  const known: { token: PiiToken; value: string }[] = [];
  if (profile.userName?.trim()) known.push({ token: "[USER_NAME]", value: profile.userName.trim() });
  for (const c of profile.childNames ?? []) if (c?.trim()) known.push({ token: "[CHILD_NAME]", value: c.trim() });
  if (profile.address?.trim()) {
    const a = profile.address.trim();
    known.push({ token: "[ADDR]", value: a });
    // 주소의 상세 부분(도로명+번호, 동·호)도 따로 가린다
    for (const m of a.match(/[가-힣0-9]+(?:로|길)\s?\d+(?:-\d+)?|\d{1,4}\s?동\s?\d{1,5}\s?호/g) ?? []) known.push({ token: "[ADDR]", value: m });
  }
  for (const v of profile.incomeAmounts ?? []) if (String(v).trim()) known.push({ token: "[INCOME]", value: String(v).trim() });

  // 긴 값부터 (이름 일부가 다른 값 안에 있을 때)
  known.sort((x, y) => y.value.length - x.value.length);
  for (const { token, value } of known) {
    const re = new RegExp(esc(value), "g");
    out = out.replace(re, () => (push(map, token, value), count++, token));
  }
  // 전화번호는 하이픈 유무와 상관없이 숫자열로 비교
  if (profile.phone && digits(profile.phone).length >= 9) {
    const d = digits(profile.phone);
    const re = new RegExp(d.split("").join("[-\\s.]?"), "g");
    out = out.replace(re, () => (push(map, "[PHONE]", profile.phone!), count++, "[PHONE]"));
  }
  for (const { token, re } of NAME_CONTEXT) {
    out = out.replace(re, (_m, pre: string, name: string) => (push(map, token, name), count++, `${pre}${token}`));
  }
  for (const { token, re } of PATTERNS) {
    out = out.replace(re, (m) => (push(map, token, m.trim()), count++, token));
  }
  return { text: out, map, count };
}

/** 기기 안에서만: 토큰을 원래 값으로 되돌린다 (FILL_FIELDS 직전). 같은 토큰이 여러 값이면 첫 값 */
export function restore(text: string, map: ScrubResult["map"]): string {
  return text.replace(/\[(USER_NAME|CHILD_NAME|ADDR|PHONE|INCOME|RRN)\]/g, (t) => map[t as PiiToken]?.[0] ?? t);
}

/** LLM 응답에 실제 값이 섞여 있는지 (있으면 유출 — 복원하지 않고 경고) */
export function detectLeak(llmText: string, map: ScrubResult["map"]): string[] {
  const leaked: string[] = [];
  for (const values of Object.values(map)) for (const v of values ?? []) if (v && llmText.includes(v)) leaked.push(v);
  return leaked;
}

export class PiiLeakError extends Error {
  constructor(public readonly leaked: number) {
    super(`외부 LLM 전송 차단: 개인정보 ${leaked}건이 남아 있어요`);
    this.name = "PiiLeakError";
  }
}

/** LLM 호출 직전 가드: 보낼 글을 가리고, 그래도 프로필 값이 남아 있으면 던진다 (우회 경로 차단용 최종 검사) */
export function guardOutbound(text: string, profile: PiiProfile = {}): ScrubResult {
  const r = scrubPII(text, profile);
  const values = [profile.userName, ...(profile.childNames ?? []), profile.address].filter((v): v is string => Boolean(v?.trim()));
  const left = values.filter((v) => r.text.includes(v.trim())).length + (scrubPII(r.text).count > 0 ? 1 : 0);
  if (left > 0) throw new PiiLeakError(left);
  return r;
}

/** 로그·오류 보고도 같은 스크러버를 지난다 */
export function scrubForLog(v: unknown, profile: PiiProfile = {}): string {
  const s = v instanceof Error ? `${v.name}: ${v.message}${v.stack ? `\n${v.stack}` : ""}` : typeof v === "string" ? v : safeJson(v);
  return scrubPII(s, profile).text;
}
const safeJson = (v: unknown) => {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

export const safeLog = {
  info: (...a: unknown[]) => console.log(...a.map((x) => scrubForLog(x))),
  warn: (...a: unknown[]) => console.warn(...a.map((x) => scrubForLog(x))),
  error: (...a: unknown[]) => console.error(...a.map((x) => scrubForLog(x))),
};
