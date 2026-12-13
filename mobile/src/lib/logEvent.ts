// 앱 → /api/events (웹 lib/logEvent 와 같은 입력). 서버가 검증·가명 처리 후 저장한다. 실패해도 화면은 그대로.
import type { events as E } from "../shared";
import { API_BASE } from "./config";
import { authFetch } from "./firebase";

export function logEvent(input: E.DemandEventInput) {
  authFetch(`${API_BASE}/api/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }).catch(() => {});
}
