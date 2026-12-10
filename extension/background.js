// 공식 사이트(아이사랑·복지로·정부24) 탭 ↔ CareOS 탭 중계. 화면 캡처는 부모가 버튼을 누를 때만, 그 탭에서 보이는 부분만 찍는다.
const CAREOS = ["https://careos-dev-1103174.web.app/*", "http://localhost:3000/*"];
const ISARANG = "https://www.childcare.go.kr/*";

// 사이트 목록은 어댑터 파일 하나에서만 정한다: manifest 의 content_scripts 에 실린 adapters/*.js 를 그대로 읽는다
// (공개판·테스트판 빌드마다 실린 어댑터가 다르다). channel.js 는 빌드가 만든다 (public | tester | dev)
importScripts("channel.js", ...[...new Set(chrome.runtime.getManifest().content_scripts.flatMap((c) => c.js).filter((f) => f.startsWith("adapters/")))]);
const ADAPTERS = self.CareOSAdapters || {};
// 신청서 채우기 엔진: 테스트판·개발판에만 있다 (공개판 빌드는 fill.js 를 뺀다)
try {
  importScripts("fill.js");
} catch {
  /* 공개판 */
}
const FILL = self.CAREOS_CHANNEL !== "public" ? self.CareOSFill : null;
/** 한 번 입력한 가족 정보는 30분 뒤 지운다 (브라우저 세션 메모리 · 디스크·서버 저장 없음) */
const FAMILY_TTL_MS = 30 * 60_000;
const liveFill = (t) => (t && t.fill && Date.now() - t.fill.at < FAMILY_TTL_MS ? t.fill : null);
/** 신청 작업을 함께 진행할 수 있는 사이트 → 주소 */
const SITE_ORIGINS = Object.fromEntries(Object.values(ADAPTERS).map((a) => [a.site, a.hosts.map((h) => `https://${h}/`)]));

// --- 테스터 모드: 검증 전(verified: false) 사이트의 신청 작업 기능은 테스터가 직접 켠 경우에만 ---
const TESTER_KEY = "careosTester";
const getTester = async () => (await chrome.storage.local.get(TESTER_KEY))[TESTER_KEY] ?? { enabled: false, sites: [] };
async function siteEnabled(site) {
  const a = Object.values(ADAPTERS).find((x) => x.site === site);
  if (!a) return false;
  if (a.verified) return true;
  if (self.CAREOS_CHANNEL === "public") return false; // 공개판은 검증 전 기능을 켤 수 없다
  const t = await getTester();
  return Boolean(t.enabled && t.sites.includes(site));
}
const sitePatterns = (site) => (SITE_ORIGINS[site] ?? []).map((o) => `${o}*`);
const siteOfUrl = (url) => Object.keys(SITE_ORIGINS).find((k) => SITE_ORIGINS[k].some((o) => String(url || "").startsWith(o))) ?? null;

async function capture(windowId) {
  try {
    return await chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 70 });
  } catch {
    return null; // 권한이 없으면 요약 글자만 보낸다
  }
}

async function deliver(summary, image) {
  const tabs = await chrome.tabs.query({ url: CAREOS });
  if (!tabs.length) {
    const t = await chrome.tabs.create({ url: "https://careos-dev-1103174.web.app/agent", active: false });
    await new Promise((r) => setTimeout(r, 4000));
    tabs.push(t);
  }
  let ok = false;
  for (const t of tabs) {
    const r = await chrome.tabs.sendMessage(t.id, { type: "isarang-screen", summary, image }).catch(() => null);
    ok ||= Boolean(r?.ok);
  }
  return ok;
}

// --- 신청 작업 연결 (0.2) ---
// CareOS 탭(로그인 토큰을 가진 쪽)이 서버와 통신하고, 확장 프로그램은 관찰한 사건만 중계한다.
// 작업마다 무작위 salt 를 만들어 검토 digest(HMAC)에 쓴다. salt 는 이 브라우저 세션 저장소에만 있고 어디로도 보내지 않는다.
const TASK_KEY = "careosTask";
const QUEUE_KEY = "careosQueue";
const TERMINAL = ["COMPLETED", "REVIEW_EXPIRED", "HANDED_OFF", "CANCELLED"];
const fromCareos = (sender) => CAREOS.some((p) => sender.tab?.url?.startsWith(p.replace("/*", "/")));
const fromSite = (sender) => siteOfUrl(sender.tab?.url);
async function hmacWith(salt, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(text || "")));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** 승인 대상 = 고른 칸과 그 값 (정렬해 같은 내용이면 같은 확인값) */
const fillSubset = (values, keys) => JSON.stringify([...keys].sort().map((k) => [k, values[k] ?? ""]));
const randomHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const getTask = async () => (await chrome.storage.session.get(TASK_KEY))[TASK_KEY] ?? null;
const setTask = (t) => chrome.storage.session.set({ [TASK_KEY]: t });

/** 신청 작업 사이트들의 탭에 알린다 (화면 쪽이 자기 사이트 작업만 보여 준다) */
async function toSites(msg) {
  for (const t of await chrome.tabs.query({ url: Object.keys(SITE_ORIGINS).flatMap(sitePatterns) })) await chrome.tabs.sendMessage(t.id, msg).catch(() => null);
}

/** 사건을 CareOS 탭으로. 열린 탭이 없으면 최대 20개까지 쌓아 두었다가 탭이 열리면 보낸다 */
async function toCareos(item) {
  let ok = false;
  for (const t of await chrome.tabs.query({ url: CAREOS })) ok ||= Boolean((await chrome.tabs.sendMessage(t.id, { type: "task-event", ...item }).catch(() => null))?.ok);
  if (!ok) {
    const q = (await chrome.storage.session.get(QUEUE_KEY))[QUEUE_KEY] ?? [];
    await chrome.storage.session.set({ [QUEUE_KEY]: [...q, item].slice(-20) });
  }
  return ok;
}

async function flush() {
  const q = (await chrome.storage.session.get(QUEUE_KEY))[QUEUE_KEY] ?? [];
  if (!q.length) return;
  await chrome.storage.session.set({ [QUEUE_KEY]: [] });
  for (const item of q) await toCareos(item);
}

async function onTaskMessage(msg, sender) {
  if (fromCareos(sender)) {
    if (msg.type === "careos-ready") return void (await flush());
    if (msg.type === "task-link") {
      const url = String(msg.officialUrl || "");
      const site = siteOfUrl(url);
      // 공식 사이트 주소이고, 페이지가 말한 사이트와 같을 때만
      if (!site || (msg.site && msg.site !== site)) return { ok: false };
      if (!(await siteEnabled(site))) return { ok: false, reason: "site-not-enabled" };
      const prev = await getTask();
      const task = {
        taskId: String(msg.taskId).slice(0, 80),
        site,
        targetName: String(msg.targetName || "").slice(0, 60),
        state: String(msg.state || ""),
        stateVersion: Number(msg.stateVersion) || 0,
        salt: prev?.taskId === msg.taskId ? prev.salt : randomHex(32),
        approvedDigest: prev?.taskId === msg.taskId ? prev.approvedDigest : null,
        fill: prev?.taskId === msg.taskId ? prev.fill : null,
        changeSent: false,
      };
      await setTask(task);
      const [open] = await chrome.tabs.query({ url: sitePatterns(site) });
      if (open) await chrome.tabs.update(open.id, { active: true });
      else await chrome.tabs.create({ url });
      await toSites({ type: "task-state", task: { ...task, salt: undefined, approvedDigest: undefined, fill: undefined } });
      return { ok: true };
    }
    if (msg.type === "task-family") {
      // CareOS 화면에서 부모가 한 번 입력한 가족 정보 → 이 브라우저 세션 메모리에만 (서버로 가지 않는다)
      const t = await getTask();
      if (!FILL || !t || t.taskId !== msg.taskId) return { ok: false };
      if (msg.values === null) {
        await setTask({ ...t, fill: null });
        await toSites({ type: "fill-changed" });
        return { ok: true };
      }
      const values = FILL.cleanValues(msg.values);
      const prev = liveFill(t);
      // 승인한 칸의 값이 하나라도 바뀌면 승인 무효 → 다시 미리보기·승인
      let approved = prev?.approved ?? null;
      if (approved && (await hmacWith(t.salt, fillSubset(values, approved.keys))) !== approved.digest) approved = null;
      await setTask({ ...t, fill: { values, approved, nav: prev?.nav ?? 0, at: Date.now() } });
      await toSites({ type: "fill-changed" });
      return { ok: true, invalidated: Boolean(prev?.approved && !approved) };
    }
    if (msg.type === "task-state") {
      const t = await getTask();
      if (!t || t.taskId !== msg.taskId) return { ok: false };
      const changed = t.state !== msg.state;
      const next = { ...t, state: String(msg.state), stateVersion: Number(msg.stateVersion) || t.stateVersion, changeSent: changed ? false : t.changeSent };
      // 작업이 끝나면 가족 정보도 지운다
      if (TERMINAL.includes(next.state)) next.fill = null;
      await setTask(next);
      await toSites({ type: "task-state", task: { ...next, salt: undefined, approvedDigest: undefined, fill: undefined, approved: Boolean(next.approvedDigest) } });
      return { ok: true };
    }
    return null;
  }
  const site = fromSite(sender);
  if (site) {
    const t = await getTask();
    // 보관 기간이 지난 가족 정보는 꺼내지 않고 바로 지운다
    if (t && t.fill && !liveFill(t)) {
      t.fill = null;
      await setTask(t);
    }
    if (msg.type === "task-get") {
      const on = t && (await siteEnabled(t.site));
      return { task: on ? { ...t, salt: undefined, approvedDigest: undefined, fill: undefined, approved: Boolean(t.approvedDigest) } : null, linked: Boolean(on) };
    }
    if (t && !(await siteEnabled(t.site))) return { ok: false, reason: "site-not-enabled" };
    // 연결한 작업의 사이트 탭에서 온 것만
    if (!t || msg.taskId !== t.taskId || (t.site && t.site !== site)) return { ok: false };
    // 검토 승인·변경 확인: 값 → HMAC(작업별 salt) 계산·비교를 여기서만 한다. 화면 쪽·서버는 확인값을 모른다
    const hmacHex = async (text) => {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(t.salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(text || "")));
      return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
    };
    if (msg.type === "task-approve") {
      const reviewId = randomHex(16); // 화면 값과 무관한 무작위 승인 번호
      await setTask({ ...t, approvedDigest: await hmacHex(msg.entries), reviewId, changeSent: false });
      return { reviewId };
    }
    if (msg.type === "task-check") {
      if (!t.approvedDigest) return { changed: false };
      return { changed: (await hmacHex(msg.entries)) !== t.approvedDigest };
    }
    // --- 신청서 채우기 (테스트판·합성 화면) ---
    if (msg.type === "fill-get") {
      const f = liveFill(t);
      return { enabled: Boolean(FILL), values: f ? f.values : null, approvedKeys: f?.approved?.keys ?? null, navLeft: FILL ? FILL.MAX_NAV - (f?.nav ?? 0) : 0 };
    }
    if (msg.type === "fill-approve") {
      const f = liveFill(t);
      if (!FILL || !f) return { ok: false, reason: "no-family" };
      const keys = [...new Set((Array.isArray(msg.keys) ? msg.keys : []).filter((k) => FILL.KEYS.includes(k) && f.values[k]))];
      if (!keys.length) return { ok: false, reason: "no-keys" };
      const approved = { keys, digest: await hmacWith(t.salt, fillSubset(f.values, keys)), approvalId: randomHex(16) };
      await setTask({ ...t, fill: { ...f, approved } });
      return { ok: true, approvalId: approved.approvalId };
    }
    if (msg.type === "fill-values") {
      // 승인한 칸·값이 지금도 같을 때만 값을 내준다 (바뀌었으면 승인 무효)
      const f = liveFill(t);
      if (!FILL || !f || !f.approved || msg.approvalId !== f.approved.approvalId) return { invalid: true };
      if ((await hmacWith(t.salt, fillSubset(f.values, f.approved.keys))) !== f.approved.digest) {
        await setTask({ ...t, fill: { ...f, approved: null } });
        return { invalid: true };
      }
      return { values: Object.fromEntries(f.approved.keys.map((k) => [k, f.values[k]])) };
    }
    if (msg.type === "fill-nav") {
      // 최종이 아닌 '다음' 이동만, 작업당 최대 MAX_NAV 번
      const f = liveFill(t) ?? { values: {}, approved: null, nav: 0, at: Date.now() };
      if (!FILL || f.nav >= FILL.MAX_NAV) return { ok: false, reason: "cap" };
      await setTask({ ...t, fill: { ...f, nav: f.nav + 1 } });
      return { ok: true, left: FILL.MAX_NAV - f.nav - 1 };
    }
    if (msg.type === "task-patch") {
      await setTask({ ...t, ...(msg.changeSent !== undefined ? { changeSent: Boolean(msg.changeSent) } : {}) });
      return { ok: true };
    }
    if (msg.type === "task-event") {
      if (TERMINAL.includes(t.state)) return { ok: false };
      return { ok: true, delivered: await toCareos({ taskId: t.taskId, event: msg.event }) };
    }
    if (msg.type === "task-unlink") {
      await chrome.storage.session.remove([TASK_KEY, QUEUE_KEY]);
      await toSites({ type: "task-state", task: null });
      return { ok: true };
    }
  }
  return null;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (typeof msg?.type === "string" && (msg.type.startsWith("task-") || msg.type.startsWith("fill-") || msg.type === "careos-ready")) {
      reply(await onTaskMessage(msg, sender).catch(() => ({ ok: false })));
    } else if (msg?.type === "send-screen" && sender.tab?.url?.startsWith("https://www.childcare.go.kr/")) {
      const image = await capture(sender.tab.windowId);
      reply({ ok: await deliver(String(msg.summary || ""), image), image: Boolean(image) });
    } else if (msg?.type === "highlight") {
      const tabs = await chrome.tabs.query({ url: ISARANG });
      let ok = false;
      for (const t of tabs) ok ||= Boolean((await chrome.tabs.sendMessage(t.id, msg).catch(() => null))?.ok);
      reply({ ok });
    }
  })();
  return true;
});

// 도구 막대의 확장 아이콘: 지금 보는 아이사랑 탭을 요약·캡처해 보낸다 (activeTab 권한으로 캡처 가능)
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.url?.startsWith("https://www.childcare.go.kr/")) {
    await chrome.tabs.create({ url: "https://www.childcare.go.kr/" });
    return;
  }
  const r = await chrome.tabs.sendMessage(tab.id, { type: "summarize" }).catch(() => null);
  await deliver(r?.summary || "[아이사랑 화면 정보] (요약 실패)", await capture(tab.windowId));
});

// --- 구조 수집 (테스터용, Alt+Shift+S) ---
// 값·숨김 칸·인증 칸 없이 화면 구조만 모아 확장 프로그램 안의 화면에 보여 준다. 서버로 보내지 않는다.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "collect-structure" || !siteOfUrl(tab?.url)) return;
  // 구조 수집은 테스터 모드에서만 (공개판에는 없음)
  if (self.CAREOS_CHANNEL === "public" || !(await getTester()).enabled) return;
  const r = await chrome.tabs.sendMessage(tab.id, { type: "collect-structure" }).catch(() => null);
  if (!r?.structure) return;
  await chrome.storage.session.set({ careosStructure: r.structure });
  await chrome.tabs.create({ url: chrome.runtime.getURL("structure.html") });
});
