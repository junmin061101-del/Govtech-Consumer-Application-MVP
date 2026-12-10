// react-native-webview ↔ Agent Browser 앱 쪽 실행기 연결 (PagePort 구현).
// 페이지 실행기(extension/webview-runtime.js)가 postMessage 로 보낸 RESULT 를 명령 id 로 짝지어 돌려준다.
import type { PagePort } from "@careos/agent-host";

type Injector = { injectJavaScript(js: string): void };

export function createWebViewPort(web: () => Injector | null, timeoutMs = 8000) {
  let n = 0;
  const waiting = new Map<string, (v: Record<string, unknown>) => void>();
  const port: PagePort = {
    send(cmd, payload = {}) {
      const id = `c${++n}`;
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`페이지 응답 없음: ${cmd}`));
        }, timeoutMs);
        waiting.set(id, (v) => {
          clearTimeout(t);
          resolve(v as never);
        });
        const msg = JSON.stringify({ id, cmd, ...payload });
        web()?.injectJavaScript(`window.__careosAgent&&window.__careosAgent.handle(${msg});true;`);
      });
    },
  };
  /** WebView onMessage 에서 부른다. 페이지 실행기 메시지가 아니면 false */
  const onMessage = (data: string): Record<string, unknown> | null => {
    try {
      const m = JSON.parse(data) as Record<string, unknown>;
      if (m.type === "RESULT" && typeof m.id === "string") {
        waiting.get(m.id)?.(m);
        waiting.delete(m.id);
      }
      return typeof m.type === "string" ? m : null;
    } catch {
      return null; // 사이트가 보낸 다른 메시지는 무시
    }
  };
  return { port, onMessage };
}
