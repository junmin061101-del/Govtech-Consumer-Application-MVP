// Agent 2.0 코파일럿 — 공식 신청 페이지 카드·WebView 허용·이동 제한·신청 기록·결과 확인 알림·지침 (가상 데이터)
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildView, copilotCardOf } from "@/lib/agentChat";
import { isOfficialPage, isOpenableUrl, navigationAction, parseSiteEmbed, siteOfUrl } from "@/lib/applySites";
import { reportLine, shownTasks } from "@/lib/taskView";
import { recordFromChat, showApplyLink } from "@/lib/server/agentContracts";
import { runTool } from "@/lib/server/agent";
import { buildSystem, compactHistory, selectGroups, toolNamesFor } from "@/lib/server/agentPrompt";
import { NOTIFICATIONS } from "@/lib/server/notify";
import { store } from "@/lib/server/store";
import { getTask, recordApplication, sendApplicationFollowUps, view } from "@/lib/server/tasks";
import { signup } from "@/lib/server/users";
import * as recordRoute from "@/server/api/agent/tasks/[id]/record/route";
import { fresh, params, req } from "../helpers";

const NOW = new Date("2026-12-14T03:00:00Z"); // 한국 12월 14일 낮
const join = (uid: string) => signup(uid, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 26 }], interestDongs: ["1159051000"] });

beforeEach(async () => {
  fresh();
  await store().set("services", "GOV24_V1", { name: "가상 아동수당", source: "GOV24", target: "만 8세 미만 아동", criteria: "가상 기준", content: "월 10만원", howToApply: "온라인 신청 또는 주민센터 방문", citation: { sourceUrl: "https://www.gov.kr/portal/service/x", lastModYmd: "20261201" }, onlineUrl: null, regionCodes: [] });
  await store().set("services", "GOV24_EVIL", { name: "가상 외부 링크", source: "GOV24", target: "", criteria: "", content: "", howToApply: "", citation: { sourceUrl: "https://evil.example.com/gov.kr" }, onlineUrl: null, regionCodes: [] });
  await join("parent-a");
  await join("parent-b");
});
afterEach(() => {
  delete process.env.SITE_EMBED;
});

describe("공식 사이트 규칙 (lib/applySites)", () => {
  it("사이트 판별·WebView 안 이동 제한", () => {
    expect(siteOfUrl("https://www.gov.kr/mw/x")).toBe("gov24");
    // 아이사랑 로그인은 enter.childinfo.go.kr 로 넘어간다 → '다른 기관 페이지'로 잘못 알리지 않는다
    expect(isOfficialPage("isarang", "https://enter.childinfo.go.kr/icms/main/IntroPage.html", "https://www.childcare.go.kr/?menuno=175")).toBe(true);
    expect(siteOfUrl("https://childinfo.go.kr.evil.com/")).toBe("other");
    expect(siteOfUrl("https://evil.example.com/gov.kr")).toBe("other");
    expect(siteOfUrl("https://gov.kr.evil.com/")).toBe("other");
    expect(navigationAction("gov24", "https://www.gov.kr/a")).toBe("stay");
    expect(navigationAction("gov24", "http://www.gov.kr/a")).toBe("external"); // 암호화 안 된 주소는 브라우저로
    // 본인인증 기관 등 다른 https 페이지를 거쳐도 앱 안에서 이어 간다 (주소창에 '다른 기관 페이지' 표시)
    expect(navigationAction("gov24", "https://www.bokjiro.go.kr/")).toBe("stay");
    expect(isOfficialPage("gov24", "https://www.bokjiro.go.kr/", "https://www.gov.kr/x")).toBe(false);
    expect(isOfficialPage("gov24", "https://plus.gov.kr/y", "https://www.gov.kr/x")).toBe(true);
    expect(isOfficialPage("other", "https://www.idolbom.go.kr/a", "https://www.idolbom.go.kr/")).toBe(true);
    expect(isOpenableUrl("https://www.gov.kr/")).toBe(true);
    expect(isOpenableUrl("http://www.gov.kr/")).toBe(false);
    expect(navigationAction("gov24", "intent://pass#Intent;scheme=passauth;end")).toBe("app");
    expect(navigationAction("gov24", "javascript:alert(1)")).toBe("block");
    expect(navigationAction("gov24", "http://10.0.2.2:4310/gov24/", ["http://10.0.2.2:4310/"])).toBe("stay");
  });
  it("공식 신청 페이지는 기본 앱 안, 설정한 사이트만 브라우저로", () => {
    expect(parseSiteEmbed(undefined)).toMatchObject({ gov24: "allowed", bokjiro: "allowed", isarang: "allowed", other: "allowed" });
    expect(parseSiteEmbed('{"gov24":"external","other":"external"}')).toMatchObject({ gov24: "external", other: "external", bokjiro: "allowed" });
    expect(parseSiteEmbed("깨진값").gov24).toBe("allowed");
  });
});

describe("show_apply_link · record_application", () => {
  it("신청 준비 카드: 서버가 공식 링크를 만들고, 기본은 AI 상담 안에서 연다", async () => {
    const c = await showApplyLink("parent-a", "benefit", "GOV24_V1");
    expect(c).toMatchObject({ card: "apply", site: "gov24", site_label: "정부24", official_url: "https://www.gov.kr/portal/service/x", embeddable: true });
    expect(c.prep.map((p) => p.label)).toEqual(expect.arrayContaining(["지원 대상 확인", "신청 방법 확인"]));
    expect(c.task_id).toBeTruthy();
    // 같은 대상이면 같은 작업을 이어 간다
    expect((await showApplyLink("parent-a", "benefit", "GOV24_V1")).task_id).toBe(c.task_id);
  });
  it("서버 설정으로 브라우저 열기로 돌린 사이트는 앱 밖으로", async () => {
    process.env.SITE_EMBED = JSON.stringify({ gov24: "external" });
    expect((await showApplyLink("parent-a", "benefit", "GOV24_V1")).embeddable).toBe(false);
    delete process.env.SITE_EMBED;
    // 공식 사이트로 분류되지 않는 주소도 https 면 앱 안에서 연다 (주소창에 표시)
    expect((await showApplyLink("parent-a", "benefit", "GOV24_EVIL")).embeddable).toBe(true);
  });
  it("도구 결과가 화면 카드가 된다 (모델이 쓴 주소는 쓰지 않는다)", async () => {
    const r = await runTool("parent-a", "show_apply_link", { target_type: "benefit", target_id: "GOV24_V1" });
    const part = { functionResponse: { name: "show_apply_link", response: r } };
    expect(copilotCardOf(part)?.card).toBe("apply");
    // 모델이 함수 인자로 주소를 넣어도 카드는 functionResponse(서버 결과)로만 만든다
    expect(copilotCardOf({ functionCall: { name: "show_apply_link", args: { official_url: "https://evil.example.com" } } })).toBeNull();
    const views = buildView([{ role: "user", parts: [part] }]);
    expect(views[0]).toMatchObject({ kind: "apply", text: "가상 아동수당" });
  });
  it("신청 기록: 부모 확인일 뿐 공식 접수(COMPLETED)가 아니다", async () => {
    const rec = await recordFromChat("parent-a", "benefit", "GOV24_V1");
    expect(rec).toMatchObject({ card: "record", user_confirmed: true, verified: false });
    const t = await getTask("parent-a", rec.task_id);
    expect(t.machine.state).not.toBe("COMPLETED");
    expect(reportLine(view(t))).toContain("공식 접수는 아직 확인 전");
  });
});

describe("신청하며 여러 번 물은 뒤에도 같은 대상으로 기록한다 (2026-12-23 실제 AI 확인에서 찾은 문제)", () => {
  it("앞 질문이 줄어도 대상 ID 가 남는다", () => {
    const q = (t: string, topic = "") => ({ role: "user" as const, parts: [{ text: `[오늘 2026-12-23(수) · 현재 위치: 사용 안 함${topic}]\n${t}` }] });
    const a = { role: "model" as const, parts: [{ text: "답" }] };
    const h = [q("신청하고 싶어", ' · 대상: 혜택 GOV24_V1 "가상 아동수당" (신청하고 싶어함)'), a, q("관계는?"), a, q("계좌는?"), a, q("신청 다 했어!")];
    const sent = JSON.stringify(compactHistory(h));
    expect(sent).toContain("GOV24_V1");
    expect(sent).not.toContain("현재 위치: 사용 안 함]\\n신청하고 싶어"); // 날짜·위치 앞머리는 그대로 버린다
  });
  it("상태 조회가 대상 ID 를 돌려주고, 작업 ID 로 불러도 내 작업이면 기록한다 (남의 작업은 안 됨)", async () => {
    const c = await showApplyLink("parent-a", "benefit", "GOV24_V1");
    const t = (await runTool("parent-a", "track_application", {})) as { tasks: Record<string, unknown>[] };
    expect(t.tasks[0]).toMatchObject({ task_id: c.task_id, target_type: "benefit", target_id: "GOV24_V1" });
    expect(await runTool("parent-a", "record_application", { target_type: "benefit", target_id: c.task_id })).toMatchObject({ card: "record", task_id: c.task_id, name: "가상 아동수당" });
    expect(await runTool("parent-b", "record_application", { target_type: "benefit", target_id: c.task_id })).toHaveProperty("error");
  });
});

describe("신청 기록 API · 결과 확인 알림", () => {
  it("신청일·알림 날짜 검증, 남의 작업은 못 바꾼다", async () => {
    const rec = await recordFromChat("parent-a", "benefit", "GOV24_V1");
    const put = (uid: string, json: unknown) => recordRoute.PUT(req(`/api/agent/tasks/${rec.task_id}/record`, { uid, method: "PUT", json }), params(rec.task_id));
    expect((await put("parent-b", { followUpOn: "2027-01-01" })).status).toBe(404);
    expect((await put("parent-a", { appliedOn: "2999-01-01" })).status).toBe(400);
    expect((await put("parent-a", { followUpOn: "2020-01-01" })).status).toBe(400);
    const ok = await put("parent-a", { followUpOn: "2099-01-01" });
    expect(ok.status).toBe(400); // 1년 넘음
    const good = await put("parent-a", { appliedOn: "2026-12-10", followUpOn: "2027-01-05" });
    expect(good.status).toBe(200);
    const body = (await good.json()) as { task: { userReport: { appliedOn: string }; followUp: { on: string } } };
    expect(body.task.userReport.appliedOn).toBe("2026-12-10");
    expect(body.task.followUp.on).toBe("2027-01-05");
    // 기록 지우기
    const cleared = await put("parent-a", { submitted: false });
    expect(((await cleared.json()) as { task: { userReport: unknown } }).task.userReport).toBeNull();
  });
  it("결과 확인 날에 한 번만 알림, 내 신청에 계속 보인다", async () => {
    const rec = await recordFromChat("parent-a", "benefit", "GOV24_V1");
    await recordApplication("parent-a", rec.task_id, { followUpOn: "2026-12-20" }, NOW);
    expect(shownTasks([view(await getTask("parent-a", rec.task_id))] as never, Date.parse("2027-01-30T00:00:00Z"))).toHaveLength(1);
    expect((await sendApplicationFollowUps(new Date("2026-12-19T03:00:00Z"))).sent).toBe(0);
    expect((await sendApplicationFollowUps(new Date("2026-12-20T03:00:00Z"))).sent).toBe(1);
    expect((await sendApplicationFollowUps(new Date("2026-12-21T03:00:00Z"))).sent).toBe(0);
    const n = await store().list<{ uid: string; kind: string; title: string }>(NOTIFICATIONS, [["uid", "==", "parent-a"]]);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ kind: "application_followup" });
    expect(n[0].title).toContain("가상 아동수당");
  });
});

describe("코파일럿 지침", () => {
  const ask = (t: string) => [{ role: "user" as const, parts: [{ text: `[오늘 2026-12-14(일) · 현재 위치: 사용 안 함]\n${t}` }] }];
  it("신청·항목 질문·'다 했어'에 새 도구와 지침이 실린다", () => {
    for (const q of ["아동수당 신청하고 싶어", "신청인과 아동의 관계는 뭘 선택해야 해?", "신청 다 했어!"]) {
      const g = selectGroups(ask(q));
      expect(toolNamesFor(g)).toEqual(expect.arrayContaining(["show_apply_link", "record_application"]));
      expect(buildSystem(g)).toContain("공식 사이트에서 신청하는 동안 돕기");
    }
    const sys = buildSystem(selectGroups(ask("아동수당 신청하고 싶어")));
    expect(sys).toContain("화면을 볼 수 없고");
    expect(sys).toContain("주민등록번호");
  });
});
