"use client";

// CareOS 화면 ↔ 확장 프로그램(0.2) 신청 작업 중계.
// 확장 프로그램은 로그인 토큰을 갖지 않는다: 아이사랑에서 관찰한 사건을 이 화면에 넘기고, 이 화면이 부모의 로그인으로 서버에 보낸다.
// 서버가 상태 전이를 다시 검사하므로, 여기서는 형식·종류만 거르고 순서대로(한 번에 하나씩) 보낸다.
import { useEffect, useRef } from "react";
import { api } from "@/lib/ui";

export type ExtTask = { id: string; stateVersion: number; target: { name: string; officialUrl: string; site?: string }; machine: { state: string } };

/** 확장 프로그램이 보낼 수 있는 사건 (서버 EXTENSION_EVENTS 와 같다) */
export const EXT_EVENTS = [
  "AUTH_DETECTED",
  "AUTH_DONE",
  "AUTH_FAILED",
  "PREFILL_DONE",
  "REVIEW_EDIT",
  "REVIEW_APPROVED",
  "PAGE_CHANGED",
  "SUBMIT_CLICK_SEEN",
  "RESULT_SEEN",
  "RECEIPT_CONFIRMED",
  "CANNOT_CONFIRM",
  "NOT_SUBMITTED_CONFIRMED",
  "START_RECOVERY",
  "HANDOFF",
] as const;

/** 아이사랑에서 함께 진행할 수 있는 단계 */
export const EXT_STATES = ["EXECUTE", "WAIT_USER", "REVIEW", "SUBMIT", "VERIFY", "UNKNOWN", "RECOVERING"];

const ID = /^[\w:-]{1,80}$/;

/** 확장 프로그램에서 온 메시지 검사. 통과하면 { taskId, event } */
export function parseExtMessage(d: unknown): { taskId: string; event: Record<string, unknown> } | null {
  const m = d as { source?: unknown; type?: unknown; taskId?: unknown; event?: unknown } | null;
  if (!m || m.source !== "careos-ext" || m.type !== "task-event") return null;
  if (typeof m.taskId !== "string" || !ID.test(m.taskId)) return null;
  const e = m.event as Record<string, unknown> | null;
  if (!e || typeof e !== "object" || !(EXT_EVENTS as readonly string[]).includes(String(e.type))) return null;
  // JSON 으로 한 번 걸러 함수·순환 참조 등을 없애고 크기를 제한한다
  let s: string;
  try {
    s = JSON.stringify(e);
  } catch {
    return null;
  }
  if (s.length > 2000) return null;
  return { taskId: m.taskId, event: JSON.parse(s) };
}

/** 설치된 확장 프로그램 버전 (없으면 null) */
export function extVersion(): string | null {
  if (typeof document === "undefined") return null;
  return document.documentElement.dataset.careosExt ?? null;
}

/** 0.2 이상이면 신청 작업 연결 가능 */
export const extSupportsTasks = (v: string | null) => {
  if (!v) return false;
  const [maj, min] = v.split(".").map(Number);
  return maj > 0 || min >= 2;
};

/** 확장 프로그램으로 함께 진행할 수 있는 사이트와 필요한 버전 (아이사랑 0.2, 복지로·정부24 0.3) */
export const EXT_SITES: Record<string, number> = { isarang: 2, bokjiro: 3, gov24: 3 };
export const extSupportsSite = (v: string | null, site: string | undefined) => {
  if (!v || !site || !(site in EXT_SITES)) return false;
  const [maj, min] = v.split(".").map(Number);
  return maj > 0 || min >= EXT_SITES[site];
};

const post = (data: Record<string, unknown>) => window.postMessage({ source: "careos-app", ...data }, window.location.origin);

/** '아이사랑에서 함께 진행' — 확장 프로그램이 작업을 기억하고 아이사랑 탭을 연다 */
export function linkTask(t: ExtTask) {
  post({ type: "task-link", taskId: t.id, targetName: t.target.name, officialUrl: t.target.officialUrl, site: t.target.site, state: t.machine.state, stateVersion: t.stateVersion });
}

/** 신청서 채우기용 가족 정보 (1회 입력). 확장 프로그램의 브라우저 세션 메모리로만 가고 CareOS 서버로는 보내지 않는다 */
export const FAMILY_FIELDS = [
  ["applicantName", "보호자 이름", "text"],
  ["applicantPhone", "보호자 연락처", "tel"],
  ["address", "주소", "text"],
  ["childName", "아이 이름", "text"],
  ["childBirthDate", "아이 생년월일", "date"],
  ["hopeStartDate", "이용 희망일", "date"],
] as const;
export type FamilyValues = Partial<Record<(typeof FAMILY_FIELDS)[number][0], string>>;
export function sendFamily(taskId: string, values: FamilyValues | null) {
  post({ type: "task-family", taskId, values });
}
/** 확장 프로그램의 답: 받았는지(ok)·승인이 무효가 됐는지 */
export function onFamilyAck(cb: (r: { taskId: string; ok: boolean; invalidated: boolean }) => void): () => void {
  const h = (e: MessageEvent) => {
    if (e.source !== window || e.origin !== window.location.origin) return;
    const d = e.data as { source?: string; type?: string; taskId?: unknown; ok?: unknown; invalidated?: unknown };
    if (d?.source !== "careos-ext" || d.type !== "task-family-ack") return;
    cb({ taskId: String(d.taskId ?? ""), ok: d.ok === true, invalidated: d.invalidated === true });
  };
  window.addEventListener("message", h);
  return () => window.removeEventListener("message", h);
}

export function pushTaskState(t: ExtTask) {
  post({ type: "task-state", taskId: t.id, state: t.machine.state, stateVersion: t.stateVersion });
}

/**
 * 확장 프로그램 사건 → 서버. 사건마다 최신 상태를 다시 읽어(stateVersion) 보내고, 결과 상태를 확장 프로그램에 알려 준다.
 * 지금 단계에서 받을 수 없는 사건(409)은 버리고 최신 상태만 다시 알린다.
 */
export function useExtensionBridge(onChange: () => void) {
  const chain = useRef<Promise<void>>(Promise.resolve());
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      const m = parseExtMessage(e.data);
      if (!m) return;
      chain.current = chain.current.then(async () => {
        let task: ExtTask | null = null;
        try {
          task = (await api<{ task: ExtTask }>(`/api/agent/tasks/${m.taskId}`)).task;
          task = (
            await api<{ task: ExtTask }>(`/api/agent/tasks/${m.taskId}/events`, {
              method: "POST",
              json: { event: m.event, stateVersion: task.stateVersion, via: "extension" },
            })
          ).task;
        } catch {
          /* 지금 단계에서 받을 수 없는 사건이거나 네트워크 오류 — 최신 상태만 다시 알린다 */
        }
        if (task) pushTaskState(task);
        cb.current();
      });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
}
