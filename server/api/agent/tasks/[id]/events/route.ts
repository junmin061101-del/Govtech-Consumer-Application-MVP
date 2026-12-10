import { handle, json, rateLimit, readJson, requireMember } from "@/lib/server/http";
import { applyClientEvent, view } from "@/lib/server/tasks";

/**
 * 부모 화면·확장 프로그램이 관찰한 사건 (인증 감지·검토 승인·화면 변경·제출 클릭 감지·결과 화면·접수 증거·확인 불가·중단·인계).
 * { event, stateVersion, via? } — 다른 화면에서 먼저 바뀌었으면 409. 시스템이 제출을 누르는 사건은 없다.
 */
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`tasks-event:${uid}`, 240, 600_000);
    const body = await readJson<{ event?: unknown; stateVersion?: unknown; via?: unknown }>(req);
    // via: "extension" — 확장 프로그램이 관찰한 사건을 CareOS 화면이 대신 보낸 것 (감사 기록 구분 + 보낼 수 있는 사건 제한)
    // via: "app" — 앱 내장 Agent Browser 가 관찰한 사건 (확장 프로그램과 같은 허용 목록)
    const via = body.via === "extension" || body.via === "app" ? body.via : "parent";
    return json({ task: view(await applyClientEvent(uid, (await ctx.params).id, body.event, body.stateVersion, new Date(), via)) });
  });
}
