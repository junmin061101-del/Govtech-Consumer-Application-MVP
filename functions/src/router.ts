// /api 경로 → 라우트 핸들러. 핸들러는 server/api/**/route.ts 의 표준 Request → Response 함수를 그대로 쓴다.
import * as findIdSend from "@/server/api/account/find-id/send/route";
import * as findIdVerify from "@/server/api/account/find-id/verify/route";
import * as adminCommunity from "@/server/api/admin/community/route";
import * as agent from "@/server/api/agent/route";
import * as alertById from "@/server/api/alerts/[id]/route";
import * as alerts from "@/server/api/alerts/route";
import * as authDev from "@/server/api/auth/dev/route";
import * as commentById from "@/server/api/community/comments/[id]/route";
import * as postComments from "@/server/api/community/posts/[id]/comments/route";
import * as postLike from "@/server/api/community/posts/[id]/like/route";
import * as postById from "@/server/api/community/posts/[id]/route";
import * as posts from "@/server/api/community/posts/route";
import * as config from "@/server/api/config/route";
import * as cronDaily from "@/server/api/cron/daily/route";
import * as events from "@/server/api/events/route";
import * as facilities from "@/server/api/facilities/route";
import * as mailNaver from "@/server/api/mail/naver/route";
import * as me from "@/server/api/me/route";
import * as agentTasks from "@/server/api/agent/tasks/route";
import * as agentTaskById from "@/server/api/agent/tasks/[id]/route";
import * as agentTaskCheck from "@/server/api/agent/tasks/[id]/check/route";
import * as agentTaskEvents from "@/server/api/agent/tasks/[id]/events/route";
import * as agentTaskPlan from "@/server/api/agent/tasks/[id]/plan/route";
import * as agentTaskRecord from "@/server/api/agent/tasks/[id]/record/route";
import * as meBenefitProfile from "@/server/api/me/benefit-profile/route";
import * as mePush from "@/server/api/me/push/route";
import * as benefits from "@/server/api/benefits/route";
import * as benefitById from "@/server/api/benefits/[id]/route";
import * as notificationById from "@/server/api/notifications/[id]/route";
import * as notifications from "@/server/api/notifications/route";
import * as phoneSend from "@/server/api/phone/send/route";
import * as phoneVerify from "@/server/api/phone/verify/route";
import * as regionsLocate from "@/server/api/regions/locate/route";
import * as regions from "@/server/api/regions/route";
import * as reviewsBlog from "@/server/api/reviews/blog/route";
import * as signup from "@/server/api/signup/route";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Response | Promise<Response>;
type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE", Handler>>;

export const ROUTES: [pattern: string, mod: RouteModule][] = [
  ["/api/account/find-id/send", findIdSend],
  ["/api/account/find-id/verify", findIdVerify],
  ["/api/admin/community", adminCommunity],
  ["/api/agent/tasks/:id/check", agentTaskCheck as RouteModule],
  ["/api/agent/tasks/:id/events", agentTaskEvents as RouteModule],
  ["/api/agent/tasks/:id/plan", agentTaskPlan as RouteModule],
  ["/api/agent/tasks/:id/record", agentTaskRecord as RouteModule],
  ["/api/agent/tasks/:id", agentTaskById as RouteModule],
  ["/api/agent/tasks", agentTasks],
  ["/api/agent", agent],
  ["/api/alerts/:id", alertById as RouteModule],
  ["/api/alerts", alerts],
  ["/api/benefits/:id", benefitById as RouteModule],
  ["/api/benefits", benefits],
  ["/api/auth/dev", authDev],
  ["/api/community/posts/:id/comments", postComments as RouteModule],
  ["/api/community/posts/:id/like", postLike as RouteModule],
  ["/api/community/posts/:id", postById as RouteModule],
  ["/api/community/comments/:id", commentById as RouteModule],
  ["/api/community/posts", posts],
  ["/api/config", config as RouteModule],
  ["/api/cron/daily", cronDaily as RouteModule],
  ["/api/events", events],
  ["/api/facilities", facilities],
  ["/api/mail/naver", mailNaver],
  ["/api/me/benefit-profile", meBenefitProfile],
  ["/api/me/push", mePush],
  ["/api/me", me],
  ["/api/notifications/:id", notificationById as RouteModule],
  ["/api/notifications", notifications],
  ["/api/phone/send", phoneSend],
  ["/api/phone/verify", phoneVerify],
  ["/api/regions/locate", regionsLocate],
  ["/api/regions", regions as RouteModule],
  ["/api/reviews/blog", reviewsBlog as RouteModule],
  ["/api/signup", signup],
];

/** App Check 헤더를 붙일 수 없는 경로 (브라우저 이동으로 들어오는 경로 등). 지금은 없다 */
// 공개 시설 정보(지도)는 CDN 캐시를 위해 토큰 없이 부른다. 읽기 전용·IP 호출 제한·화면 범위 제한이 있다
export const APP_CHECK_EXEMPT: string[] = ["/api/facilities"];

export function match(path: string): { mod: RouteModule; params: Record<string, string> } | null {
  const clean = path.replace(/\/+$/, "") || "/";
  for (const [pattern, mod] of ROUTES) {
    const keys: string[] = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)"))}$`);
    const m = clean.match(re);
    if (m) return { mod, params: Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

/** 표준 Request 를 받아 라우트를 찾아 부른다 */
export async function dispatch(req: Request): Promise<Response> {
  const hit = match(new URL(req.url).pathname);
  if (!hit) return Response.json({ error: "not found" }, { status: 404 });
  const fn = hit.mod[req.method as keyof RouteModule];
  if (!fn) return Response.json({ error: "method not allowed" }, { status: 405 });
  return fn(req, { params: Promise.resolve(hit.params) });
}
