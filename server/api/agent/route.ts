import { AgentTimeoutError, agentStep, TOOL_LABELS, validateHistory } from "@/lib/server/agent";
import { recordTurn } from "@/lib/server/agentLog";
import { claimRequest, withAiContext } from "@/lib/server/aiGateway";
import { GEMINI_MODEL, LITE_MODEL } from "@/lib/server/gemini";
import { handle, HttpError, json, rateLimit, readJson, requireFlag, requireMember } from "@/lib/server/http";
import { createHash } from "node:crypto";

/**
 * AI 상담 한 단계. { contents, turnId, requestId } 를 받아 Gemini 를 한 번 부르고, 도구를 썼으면 결과까지 붙여 돌려준다.
 * done=false 면 브라우저가 늘어난 기록으로 다시 부른다(같은 turnId, 새 requestId). 대화 원문은 서버에 저장하지 않는다.
 * 비용·한도(질문 20/일, 호출 80/일, 질문당 8회, 전역 예산)는 aiGateway 가 본다. 아래 요청 제한은 남용 방지용.
 */
export function POST(req: Request) {
  return handle(async () => {
    await requireFlag("agent");
    const { uid } = await requireMember(req);
    await rateLimit(`agent:${uid}`, 60, 600_000);
    await rateLimit(`agent-day:${uid}`, 400, 86_400_000);
    const body = await readJson<{ contents: unknown; turnId?: unknown; requestId?: unknown; evalModel?: unknown; retry?: unknown }>(req);
    const history = validateHistory(body.contents);
    // 질문 ID: 새 화면은 보내 준다. 예전 화면이면 마지막 질문 글로 만든다
    const turnId =
      typeof body.turnId === "string" && /^[\w-]{8,64}$/.test(body.turnId)
        ? body.turnId
        : createHash("sha256").update(JSON.stringify(history.filter((c) => c.role === "user" && c.parts?.some((p) => typeof p.text === "string")).at(-1) ?? "")).digest("hex").slice(0, 24);
    // 평가 모드(P4 모델 비교): 허용 목록(AI_EVAL_UIDS) 계정만, 비용은 평가 예산(eval)으로
    let model: string | undefined;
    if (body.evalModel !== undefined) {
      const allowed = (process.env.AI_EVAL_UIDS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!allowed.includes(uid)) throw new HttpError(403, "평가 모드를 쓸 수 없는 계정이에요");
      if (body.evalModel !== "flash" && body.evalModel !== "lite") throw new HttpError(400, "평가 모델이 올바르지 않아요");
      model = body.evalModel === "lite" ? LITE_MODEL() : GEMINI_MODEL();
    }
    if (body.requestId !== undefined) {
      if (typeof body.requestId !== "string") throw new HttpError(400, "요청 ID 가 올바르지 않아요");
      await claimRequest(uid, body.requestId, body.contents);
    }
    let step;
    try {
      step = await withAiContext(
        { feature: model ? "eval" : "chat", uid, turnId, requestId: typeof body.requestId === "string" ? body.requestId : undefined },
        () => agentStep(uid, history, { model, retry: body.retry === true }),
      );
    } catch (e) {
      // 시간 초과는 따로 알려 화면이 한 번 다시 시도하거나 '다시 시도' 버튼을 보여 주게 한다 (질문은 기록에 그대로)
      if (e instanceof AgentTimeoutError) return json({ error: e.message, code: "TIMEOUT" }, { status: 504 });
      throw e;
    }
    // 답이 끝났으면 구청 대시보드용 기록을 남긴다 (익명 집계 + 동의한 회원만 대화 로그). 실패해도 답은 돌려준다
    if (step.done && !model) await recordTurn(uid, [...history, ...step.append]).catch((e) => console.error("recordTurn failed", e));
    return json({ ...step, toolLabels: step.tools.map((t) => TOOL_LABELS[t] ?? t) });
  });
}
