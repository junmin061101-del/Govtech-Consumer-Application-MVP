// 로컬 개발 전용: 앱 화면 확인용 '가상 AI 상담' 프록시. 실제 AI 연동이 아니다.
// POST …/api/agent 만 정해진 가상 응답(도구 표시·후기 링크·메일 초안·아이사랑 안내 카드)을 돌려주고, 나머지는 Functions 에뮬레이터로 그대로 넘긴다.
//   node scripts/agent-fake-proxy.mjs [포트=5002] [대상=http://127.0.0.1:5001]
//   앱: EXPO_PUBLIC_API_BASE=http://10.0.2.2:5002/demo-careos/asia-northeast3/api npx expo start --dev-client
// 에뮬레이터(demo- 프로젝트)에만 붙는다. 질문 글은 콘솔에 찍지 않는다.
// FAKE_FLAGS_OFF=community,agent 처럼 주면 /api/me 의 기능 플래그를 꺼서 보낸다 (탭 숨김 확인용).
import http from "node:http";

const PORT = Number(process.argv[2] ?? 5002);
const TARGET = new URL(process.argv[3] ?? "http://127.0.0.1:5001");
if (!["127.0.0.1", "localhost"].includes(TARGET.hostname)) throw new Error("로컬 에뮬레이터에만 붙어요");

const said = (contents) => {
  const last = [...contents].reverse().find((m) => m.role === "user" && m.parts.some((p) => typeof p.text === "string"));
  return (last?.parts.map((p) => p.text ?? "").join("") ?? "").replace(/^\[오늘 [^\]]*\]\n?/, "");
};
const fc = (name, args) => ({ role: "model", parts: [{ functionCall: { name, args } }] });
const fr = (name, response) => ({ role: "user", parts: [{ functionResponse: { name, response } }] });
const text = (t) => ({ role: "model", parts: [{ text: t }] });

// Agent 2.0 코파일럿 화면 확인용: 실제 서버 API(신청 작업 만들기·확인·기록)를 부모 로그인으로 불러 카드 값을 만든다.
// 공식 신청 페이지는 합성 사이트(scripts/synthetic-sites.mjs)로 바꾼다 — 실제 정부 사이트에 접속하지 않는다.
const SYNTHETIC = process.env.FAKE_APPLY_URL ?? "http://10.0.2.2:4310/gov24/?fx=form1.html";
const TARGET_ID = process.env.FAKE_APPLY_TARGET ?? "GOV24_SEED002";
async function server(path, auth, method = "GET", json) {
  const r = await fetch(new URL(`/demo-careos/asia-northeast3/api${path}`, TARGET), {
    method,
    headers: { authorization: auth ?? "", ...(json ? { "content-type": "application/json" } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  });
  return r.json();
}
async function copilot(contents, auth) {
  const q = said(contents);
  if (/apply|신청하고/i.test(q)) {
    const { task } = await server("/api/agent/tasks", auth, "POST", { targetType: "benefit", targetId: TARGET_ID });
    await server(`/api/agent/tasks/${task.id}/check`, auth, "POST", {}).catch(() => {});
    const card = { card: "apply", task_id: task.id, target: { type: "benefit", id: TARGET_ID, name: task.target.name }, site: "gov24", site_label: "정부24", official_url: SYNTHETIC, link_kind: "apply", how: null, embeddable: true, prep: [{ label: "지원 대상 확인", status: "ok" }, { label: "신청 방법 확인", status: "ok" }, { label: "필요 서류 안내", status: "info" }] };
    return { append: [fc("show_apply_link", { target_type: "benefit", target_id: TARGET_ID }), fr("show_apply_link", card), text("신청을 함께 진행할게요. 필요한 정보와 준비물을 먼저 확인해 주세요.\n신청 중 모르는 부분이 있으면 바로 질문해 주세요.")], done: true, toolLabels: [] };
  }
  // 신청 주소가 없는 혜택: 'detail'(공식 안내만 있음) · 'nolink'(주소 없음). 문의라서 신청 작업은 만들지 않는다
  if (/detail|nolink/i.test(q)) {
    const kind = /detail/i.test(q) ? "detail" : "none";
    const card = { card: "apply", task_id: null, target: { type: "benefit", id: TARGET_ID, name: "(가상) 부모급여" }, site: "gov24", site_label: "정부24", official_url: kind === "detail" ? SYNTHETIC : "", link_kind: kind, how: "출생신고 때 함께 신청하거나 주민센터를 방문해 신청", embeddable: true, prep: [{ label: "지원 대상 확인", status: "ok" }, { label: "신청 방법 확인", status: "ok" }] };
    return { append: [fc("show_apply_link", { target_type: "benefit", target_id: TARGET_ID }), fr("show_apply_link", card), text("(가상 답변) 신청 방법을 확인했어요.")], done: true, toolLabels: [] };
  }
  if (/done|다\s*했/i.test(q)) {
    const { tasks } = await server("/api/agent/tasks", auth);
    const t = tasks.find((x) => x.target?.id === TARGET_ID);
    if (!t) return null;
    const { task } = await server(`/api/agent/tasks/${t.id}/record`, auth, "PUT", { submitted: true });
    const card = { card: "record", task_id: task.id, name: task.target.name, user_confirmed: Boolean(task.userReport), verified: task.machine.state === "COMPLETED", applied_on: task.userReport?.appliedOn ?? null, follow_up_on: task.followUp?.on ?? null };
    return { append: [fc("record_application", { target_type: "benefit", target_id: TARGET_ID }), fr("record_application", card), text("신청하신 내역을 기록하고 이후 일정을 관리해 드릴게요.")], done: true, toolLabels: [] };
  }
  if (/relation|관계/i.test(q)) {
    return { append: [text("(가상 답변) 신청하시는 분과 아이의 실제 관계에 해당하는 항목(예: 부·모)을 선택하시면 돼요. 이름·주민등록번호 같은 실제 값은 공식 사이트에만 입력해 주세요.")], done: true, toolLabels: [] };
  }
  return null;
}

/** 질문 + 단계(앞서 도구를 몇 번 불렀는지) → 이번 응답 */
function reply(contents) {
  const q = said(contents);
  const step = contents.length - 1 - contents.map((m) => m.parts.some((p) => typeof p.text === "string" && m.role === "user")).lastIndexOf(true);
  if (/후기|평판|review/i.test(q)) {
    if (step === 0) return { append: [fc("get_review_links", { facility_name: "(가상) 회현어린이집" }), fr("get_review_links", { facility: "(가상) 회현어린이집", address: "서울 중구 회현동" })], done: false, toolLabels: ["후기 링크 찾기"] };
    return { append: [text("**(가상) 회현어린이집** 후기는 아래 버튼으로 확인해 보세요. 블로그 글은 개인 의견이에요.")], done: true, toolLabels: [] };
  }
  if (/메일|mail/i.test(q)) {
    return { append: [fc("draft_email", { facility_name: "(가상) 회현어린이집", subject: "입소 상담 문의드립니다", body: "안녕하세요. [아이 이름] 보호자입니다.\n입소 상담 가능한 날짜를 여쭙고 싶습니다.\n연락처: [연락처]" }), text("메일 초안을 만들었어요. 빈칸을 채우고 직접 보내 주세요.")], done: true, toolLabels: [] };
  }
  if (/아이사랑|isarang/i.test(q)) {
    return { append: [fc("isarang_guide", { task: "apply", facility_name: "(가상) 회현어린이집" }), text("아이사랑 등록대기 신청 순서를 카드로 정리했어요. 로그인과 신청은 직접 해 주세요.")], done: true, toolLabels: [] };
  }
  if (step === 0) return { append: [fc("search_knowledge", { query: q.slice(0, 40) }), fr("search_knowledge", { results: [] })], done: false, toolLabels: ["안내 문서 검색"] };
  return {
    append: [text("## (가상 답변)\n화면 확인용 가상 답변이에요.\n- 첫째 줄은 **굵게**\n- 둘째 줄\n  - 들여쓴 줄\n---\n출처: [보조금24](https://www.gov.kr)")],
    done: true,
    toolLabels: [],
  };
}

http
  .createServer((req, res) => {
    if (process.env.FAKE_LOG) console.log(req.method, new URL(req.url, "http://x").pathname);
    if (req.method === "POST" && /\/api\/agent$/.test(new URL(req.url, "http://x").pathname)) {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        try {
          const j = JSON.parse(body);
          const contents = Array.isArray(j.contents) ? j.contents : [];
          Promise.resolve(copilot(contents, req.headers.authorization))
            .then((c) => c ?? reply(contents))
            .then((r) =>
              setTimeout(() => {
                res.writeHead(200, { "content-type": "application/json" });
                res.end(JSON.stringify(r));
              }, 600),
            )
            .catch((e) => {
              console.log("가상 상담 오류:", e.message);
              res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: "가상 상담 오류" }));
            });
        } catch {
          res.writeHead(400).end();
        }
      });
      return;
    }
    const off = (process.env.FAKE_FLAGS_OFF ?? "").split(",").filter(Boolean);
    const rewrite = off.length > 0 && req.method === "GET" && /\/api\/me$/.test(new URL(req.url, "http://x").pathname);
    const p = http.request({ host: TARGET.hostname, port: TARGET.port, path: req.url, method: req.method, headers: rewrite ? Object.fromEntries(Object.entries({ ...req.headers, "accept-encoding": "identity" }).filter(([k]) => !/^if-(none-match|modified-since)$/i.test(k))) : req.headers }, (up) => {
      if (!rewrite) {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
        return;
      }
      const parts = [];
      up.on("data", (c) => parts.push(c));
      up.on("end", () => {
        let b = Buffer.concat(parts).toString("utf8");
        try {
          const j = JSON.parse(b);
          for (const f of off) if (j.flags && f in j.flags) j.flags[f] = false;
          console.log(`/api/me 기능 플래그 끔: ${off.join(",")}`);
          b = JSON.stringify(j);
        } catch (e) {
          console.log(`/api/me 플래그를 바꾸지 못함 (${up.statusCode} ${up.headers["content-encoding"] ?? ""}): ${e.message}`);
        }
        const { "content-length": _len, ...h } = up.headers;
        res.writeHead(up.statusCode ?? 502, h);
        res.end(b);
      });
    });
    p.on("error", () => res.writeHead(502).end());
    req.pipe(p);
  })
  .listen(PORT, () => console.log(`가상 AI 상담 프록시: :${PORT} → ${TARGET.origin}`));
