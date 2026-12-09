import { handle, HttpError, json, rateLimit, readJson, requireMember } from "@/lib/server/http";
import { createTask, listTasks, view } from "@/lib/server/tasks";

// 신청 작업 목록·만들기. 모델을 쓰지 않는다 (AI 한도와 무관)
export function GET(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    return json({ tasks: (await listTasks(uid)).map(view) });
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const { uid } = await requireMember(req);
    await rateLimit(`tasks-create:${uid}`, 20, 600_000);
    const { targetType, targetId } = await readJson<{ targetType?: unknown; targetId?: unknown }>(req);
    if (typeof targetType !== "string" || typeof targetId !== "string") throw new HttpError(400, "대상을 알려 주세요");
    const t = await createTask(uid, targetType as "facility" | "benefit", targetId);
    return json({ task: view(t) }, { status: 201 });
  });
}
