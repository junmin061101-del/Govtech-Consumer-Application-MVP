// TaskSync 두 가지 (플랫폼 중립).
// - serverSync: 운영. CareOS 서버(/api/agent/tasks/:id/events, via: "app")가 상태 머신을 돌린다. 값 없이 상태 사건만.
// - localSync: 합성 환경 검증 전용. 서버 없이 같은 상태 머신(agent/stateMachine)을 기기에서 돌린다. 운영에서 쓰지 않는다.
// 상대 경로: 모바일(Metro)에서도 같은 파일을 번들한다
import { initialMachine, transition, type TaskEvent, type TaskMachine } from "../stateMachine";
import type { DeviceEvent, TaskSync } from "./session";

/** 서버 검토 승인 유효 시간과 같은 값 (lib/server/tasks.ts REVIEW_TTL_MS 는 서버가 정한다) */
const LOCAL_REVIEW_TTL_MS = 5 * 60_000;

export function localSync(start: "EXECUTE" = "EXECUTE"): TaskSync & { machine(): TaskMachine; log: { event: string; ok: boolean }[] } {
  const now = () => new Date();
  let m = transition(transition(initialMachine(), { type: "PLAN_READY" }, now()), { type: "CHECK_DONE", level: "L4", eligibility: "ELIGIBLE" }, now());
  if (m.state !== start) throw new Error(`합성 시작 상태가 ${m.state}`);
  let version = 1;
  const log: { event: string; ok: boolean }[] = [];
  return {
    log,
    machine: () => m,
    async apply(e: DeviceEvent, stateVersion: number) {
      if (stateVersion !== version) throw new Error("다른 화면에서 이미 바뀌었어요");
      const ev = (e.type === "REVIEW_APPROVED" ? { ...e, ttlMs: LOCAL_REVIEW_TTL_MS } : e) as unknown as TaskEvent;
      try {
        m = transition(m, ev, now());
        version += 1;
        log.push({ event: e.type, ok: true });
      } catch (err) {
        log.push({ event: e.type, ok: false });
        throw err;
      }
      return { state: m.state, stateVersion: version };
    },
  };
}

/** 운영: 로그인 토큰으로 서버에 상태 사건을 보낸다 (fetch 를 주입해 테스트·플랫폼마다 바꿀 수 있게) */
export function serverSync(o: { base: string; taskId: string; token: () => Promise<string | null>; fetch?: typeof fetch }): TaskSync {
  const f = o.fetch ?? fetch;
  return {
    async apply(event: DeviceEvent, stateVersion: number) {
      const token = await o.token();
      const r = await f(`${o.base.replace(/\/$/, "")}/api/agent/tasks/${encodeURIComponent(o.taskId)}/events`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ event, stateVersion, via: "app" }),
      });
      const j = (await r.json().catch(() => ({}))) as { task?: { machine: { state: string }; stateVersion: number }; error?: string };
      if (!r.ok || !j.task) throw new Error(j.error ?? `서버 오류 ${r.status}`);
      return { state: j.task.machine.state, stateVersion: j.task.stateVersion };
    },
  };
}
