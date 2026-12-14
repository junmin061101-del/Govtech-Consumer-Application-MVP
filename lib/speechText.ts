// 음성 받아쓰기 조각 합치기 (웹 components/useSpeechInput · 모바일 앱 공용, 순수 값).
// 휴대폰 인식기는 같은 말을 누적 문장으로 여러 번 주거나, 잠깐 쉬면 끝난다 → 누적·중복을 하나로 합치고 이어 듣는다.

/** 한 번 누른 뒤 최대로 듣는 시간 (자동 다시 듣기 포함) */
export const MAX_LISTEN_MS = 60_000;
/** 자동 다시 듣기 횟수 상한 (권한·기기 문제로 바로 끝나는 경우 무한 반복 방지) */
export const MAX_RESTARTS = 8;

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** 비교용: 띄어쓰기·문장부호를 뺀 글자 */
const bare = (s: string) => s.replace(/[\s.,!?·~]/g, "");

/**
 * 인식 결과 조각들 → 한 문장. 누적 결과(뒤 조각이 앞 조각을 포함)·같은 조각 반복을 합친다.
 * 예) ["상도동", "상도동 어린이집", "상도동 어린이집 알려줘"] → "상도동 어린이집 알려줘"
 *     ["상도동 어린이집", "알려줘"] → "상도동 어린이집 알려줘"
 */
export function mergeTranscripts(parts: string[]): string {
  const out: string[] = [];
  for (const raw of parts) {
    const t = squash(raw);
    if (!t) continue;
    const last = out[out.length - 1];
    if (last !== undefined) {
      if (bare(t).startsWith(bare(last))) {
        out[out.length - 1] = t; // 누적 결과: 더 긴 쪽으로 바꾼다
        continue;
      }
      if (bare(last).startsWith(bare(t)) || bare(last).endsWith(bare(t))) continue; // 이미 들어 있는 조각
    }
    out.push(t);
  }
  return out.join(" ");
}

/** 입력칸에 있던 글 + 받아쓴 글 (사이 띄어쓰기 하나) */
export const joinText = (...xs: string[]) => squash(xs.filter((x) => squash(x)).join(" "));

