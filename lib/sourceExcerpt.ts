// 긴 정책 원문을 줄일 때 앞에서 자르지 않고, 답에 꼭 필요한 문장(금액·나이·기한·예외)을 먼저 남긴다. 문장은 고치지 않고 원문 순서 그대로 (순수 함수).
const KEY = [
  { re: /\d[\d,.]*\s*(?:만|천|백)?\s*원|\d+\s*%|전액|무료|감면/, w: 5 },
  { re: /만?\s*\d+\s*(?:세|살|개월)|미만|이하|이상|부터|까지/, w: 4 },
  { re: /이내|기한|기간|마감|소급|출생일|신청일|매월|매년/, w: 4 },
  { re: /제외|중복|불가|다만|단,|한하여|한정/, w: 3 },
  { re: /온라인|방문|주민센터|복지로|정부24|구비서류|서류/, w: 2 },
];

export interface Excerpt {
  text: string;
  /** 원문 일부만 담았는가 */
  clipped: boolean;
}

export function excerpt(raw: string | null | undefined, max: number): Excerpt {
  const one = (raw ?? "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  if (one.length <= max) return { text: one, clipped: false };
  // 줄·문장·항목 기호 단위로 나눈다
  const parts = one
    .split(/\n|(?<=[.!?다음함됨])\s+(?=[가-힣○●▶\-·*(※\d])|(?=\s[○●▶※■□])/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length === 1) return { text: `${one.slice(0, max - 1)}…`, clipped: true };
  const scored = parts.map((t, i) => ({ t, i, s: KEY.reduce((n, k) => n + (k.re.test(t) ? k.w : 0), 0) + (i === 0 ? 3 : 0) }));
  const keep = new Set<number>();
  let used = 0;
  for (const p of [...scored].sort((a, b) => b.s - a.s || a.i - b.i)) {
    const len = p.t.length + 3;
    if (used + len > max) continue;
    keep.add(p.i);
    used += len;
  }
  if (!keep.size) return { text: `${scored.sort((a, b) => b.s - a.s)[0].t.slice(0, max - 1)}…`, clipped: true };
  // 건너뛴 곳은 … 으로 표시한다
  let last = -1;
  const out: string[] = [];
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (i !== last + 1) out.push("…");
    out.push(parts[i]);
    last = i;
  }
  if (last !== parts.length - 1) out.push("…");
  return { text: out.join(" "), clipped: true };
}
