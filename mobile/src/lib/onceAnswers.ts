// 한 번에 답하기(어린이집 이용·고용보험·아이 국적) — 웹은 탭(sessionStorage)에만 두고, 앱은 실행 중 메모리에만 둔다. 저장하지 않는다.
// 혜택 탭·지도 홈 요약이 같은 답을 헤더로 보낸다 (lib/benefits onceAnswersHeaders).
import { useSyncExternalStore } from "react";
import type { benefits as B } from "../shared";

let answers: B.OnceAnswers = {};
const subs = new Set<() => void>();

export const readOnceAnswers = () => answers;
export function writeOnceAnswers(a: B.OnceAnswers) {
  answers = a;
  subs.forEach((f) => f());
}
export const useOnceAnswers = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => answers,
  );
