// 매일 작업: 서울 전 구 시설 수집 → 정원·현원 변화로 빈자리 알림 매칭·만료 안내·후속 질문.
// 배포 환경에서는 스케줄 함수 dailySync(functions/src/index.ts)가 부른다.
import { b2gDaily } from "./b2g";
import { vaultHealth } from "./vault";
import { runAlertJob } from "./alerts";
import { syncFacilities } from "./facilities";
import { flags } from "./http";
import { buildAgentSummaries } from "./agentLog";
import { ensureIndex } from "./knowledge";
import { sendApplicationFollowUps } from "./tasks";

/** 요약문(LLM)을 새로 만드는 날: 한국 시간 월요일 */
export const isWeeklySummaryDay = (now: Date) => new Date(now.getTime() + 9 * 3_600_000).getUTCDay() === 1;

export async function runDaily(now = new Date()) {
  const sync = await syncFacilities(undefined, now);
  const alerts = (await flags()).vacancy ? await runAlertJob(sync.changes, now) : null;
  // AI 상담 지식 색인을 미리 갱신해 둔다 (문서가 바뀐 뒤 첫 질문이 느려지지 않게). 실패해도 수집 결과는 남긴다
  const knowledge = (await flags()).agent ? await ensureIndex().then((c) => c.length).catch((e) => String(e)) : null;
  // 구청 대시보드용 AI 상담 요약 (최근 30일). 숫자는 매일, 요약문(LLM)은 주 1회(월요일 KST) — P4 비용 절감
  const agentSummaries = (await flags()).agent ? await buildAgentSummaries(now, { useLlm: isWeeklySummaryDay(now) }).catch((e) => String(e)) : null;
  // (공공 혜택 수집은 시간이 길어 별도 스케줄 함수 servicesSync 가 04:30 에 돈다)
  // B2G(별도 프로젝트): 90일 지난 이벤트 삭제 + 대시보드 집계 게시. 실패해도 나머지는 그대로
  const b2g = await b2gDaily(now).catch((e) => ({ error: e instanceof Error ? e.message : "unknown" }));
  // 볼트 KEK(Cloud KMS) 점검 — 가상 데이터만. KMS 키가 설정된 환경에서만
  // Agent 2.0: 부모가 정한 날에 신청 결과 확인 알림 (알림함·푸시)
  const applicationFollowUps = (await flags()).agent ? await sendApplicationFollowUps(now).catch((e) => ({ error: e instanceof Error ? e.message : "unknown" })) : null;
  const vault = process.env.CAREOS_KMS_KEY?.trim() ? await vaultHealth().catch((e) => ({ error: e instanceof Error ? e.message : "unknown" })) : null;
  return { sync: { ...sync, changes: sync.changes.length }, alerts, knowledge, agentSummaries, applicationFollowUps, b2g, vault };
}
