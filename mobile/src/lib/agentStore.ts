// AI 상담 대화 기록 — 웹은 탭(sessionStorage)에만, 앱은 실행 중 메모리에만 둔다. 서버는 저장하지 않는다.
// 기록은 덧붙이기만 한다 (lib/agentChat 설명 참고). 로그아웃하면 지운다.
import { useSyncExternalStore } from "react";
import type { agentChat as AC } from "../shared";

let messages: AC.Msg[] = [];
const subs = new Set<() => void>();
export const readMessages = () => messages;
export function writeMessages(m: AC.Msg[]) {
  messages = m;
  subs.forEach((f) => f());
}
export const useMessages = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => messages,
  );
