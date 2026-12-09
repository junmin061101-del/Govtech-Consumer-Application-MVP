// 아이사랑 화면의 '신청 작업' 모드 (0.2). CareOS 의 '아이사랑에서 함께 진행'으로 연결됐을 때만 동작한다.
// 하는 것: 화면 판별, 부모에게 단계 안내, 검토 확인(값 없이 digest), 제출 버튼 테두리 표시·클릭 '감지', 결과·신청현황 관찰.
// 하지 않는 것: 클릭·입력·제출, 인증·비밀 칸 읽기, 입력값을 CareOS 로 보내기.
(() => {
  if (window.__careosTask) return;
  window.__careosTask = true;
  // 지금 사이트(주소)에 맞는 어댑터 (아이사랑·복지로·정부24)
  const A = Object.values(window.CareOSAdapters || {}).find((a) => a.hosts.includes(location.hostname));
  const O = window.CareOSObserve;
  const F = window.CareOSFlow;
  if (!A || !O || !F) return;

  const LABEL = {
    EXECUTE: "신청서 작성",
    WAIT_USER: "본인인증",
    REVIEW: "검토",
    SUBMIT: "제출",
    VERIFY: "접수 확인",
    UNKNOWN: "결과 확인 필요",
    RECOVERING: "신청현황 확인",
    COMPLETED: "접수 확인 완료",
    REVIEW_EXPIRED: "미제출 확인",
    HANDED_OFF: "직접 진행",
    CANCELLED: "그만둠",
  };

  let task = null; // { taskId, targetName, state, stateVersion, approvedDigest, changeSent }
  let screen = "other";
  const sent = new Set(); // 같은 상태에서 같은 사건을 두 번 보내지 않는다
  let marked = null;

  const send = async (event) => {
    if (!task) return;
    const key = `${task.state}:${event.type}`;
    if (sent.has(key)) return;
    sent.add(key);
    const r = await chrome.runtime.sendMessage({ type: "task-event", taskId: task.taskId, event }).catch(() => null);
    if (r && r.ok && !r.delivered) note("CareOS 탭이 닫혀 있어요. CareOS AI 상담을 열면 이어서 기록해요.");
  };

  // --- 작은 안내 창 (data-careos: 관찰 대상에서 빠진다) ---
  const box = document.createElement("div");
  box.dataset.careos = "panel";
  Object.assign(box.style, {
    position: "fixed", right: "16px", bottom: "16px", zIndex: 2147483646, width: "300px", background: "#fff", color: "#1c1917",
    borderRadius: "16px", boxShadow: "0 8px 28px rgba(0,0,0,.22)", font: "13px/1.5 sans-serif", padding: "12px 14px", display: "none",
  });
  const head = document.createElement("div");
  head.style.cssText = "display:flex;align-items:center;gap:6px;font-weight:700;margin-bottom:6px";
  const body = document.createElement("div");
  const foot = document.createElement("div");
  foot.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:8px";
  const msgEl = document.createElement("div");
  msgEl.style.cssText = "margin-top:6px;color:#b45309;font-size:12px";
  box.append(head, body, foot, msgEl);
  document.documentElement.appendChild(box);

  function note(t) {
    msgEl.textContent = t || "";
  }
  function button(text, onClick, primary = false) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.style.cssText = `border:0;border-radius:10px;padding:6px 10px;font:600 12px sans-serif;cursor:pointer;${primary ? "background:#059669;color:#fff" : "background:#f5f5f4;color:#44403c"}`;
    b.addEventListener("click", onClick);
    foot.appendChild(b);
    return b;
  }

  function unmark() {
    if (marked) marked.style.outline = marked.dataset.careosOutline || "";
    marked = null;
  }

  /** 제출 버튼: 테두리만 표시하고 클릭을 '감지'한다 (누르지 않는다) */
  function markSubmit() {
    const el = O.findSubmit(document, A);
    if (el === marked) return;
    unmark();
    if (!el) return;
    marked = el;
    el.dataset.careosOutline = el.style.outline;
    el.style.outline = "4px solid #059669";
    if (!el.dataset.careosWatch) {
      el.dataset.careosWatch = "1";
      // capture 단계 수동 관찰: 페이지 동작을 막거나 바꾸지 않는다
      el.addEventListener("click", () => task && task.state === "SUBMIT" && send({ type: "SUBMIT_CLICK_SEEN" }), { capture: true, passive: true });
    }
  }

  function render() {
    if (!task) {
      box.style.display = "none";
      unmark();
      return;
    }
    box.style.display = "block";
    head.textContent = "";
    const dot = document.createElement("span");
    dot.style.cssText = "display:inline-block;width:8px;height:8px;border-radius:99px;background:#059669";
    const title = document.createElement("span");
    title.textContent = `CareOS · ${task.targetName}`;
    title.style.cssText = "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
    const step = document.createElement("span");
    step.textContent = LABEL[task.state] || task.state;
    step.style.cssText = "font-size:11px;background:#ecfdf5;color:#047857;border-radius:99px;padding:1px 8px";
    head.append(dot, title, step);

    body.textContent = F.GUIDE[task.state] || "";
    foot.textContent = "";
    const s = task.state;

    if (s === "EXECUTE" && screen === "form") button("입력 마쳤어요", () => send({ type: "PREFILL_DONE" }), true);
    if (s === "WAIT_USER") {
      button("인증 오류가 나요", () => send({ type: "AUTH_FAILED", technical: true }));
      button("인증 그만둘래요", () => send({ type: "AUTH_FAILED", technical: false }));
    }
    if (s === "REVIEW") {
      const fields = O.fieldSummary(document);
      const list = document.createElement("ul");
      list.style.cssText = "margin:8px 0 0;padding:0;list-style:none;max-height:160px;overflow:auto";
      for (const f of fields.slice(0, 30)) {
        const li = document.createElement("li");
        li.textContent = `${f.filled ? "✓" : f.required ? "⚠ 빈칸(필수)" : "· 빈칸"}  ${f.label}${f.private && f.filled ? " (값은 이 컴퓨터에서만 확인)" : ""}`;
        li.style.color = f.filled ? "#1c1917" : f.required ? "#b91c1c" : "#78716c";
        list.appendChild(li);
      }
      body.appendChild(list);
      if (screen === "form") {
        button(
          "이 내용이 맞아요",
          async () => {
            const r = await chrome.runtime.sendMessage({ type: "task-digest", taskId: task.taskId, entries: O.digestInput(document) }).catch(() => null);
            if (!r || !r.digest) return note("확인 정보를 만들지 못했어요. 다시 눌러 주세요.");
            await chrome.runtime.sendMessage({ type: "task-patch", taskId: task.taskId, approvedDigest: r.digest }).catch(() => null);
            task.approvedDigest = r.digest;
            send({ type: "REVIEW_APPROVED", digest: r.digest });
          },
          true,
        );
      }
      button("고칠게요", () => send({ type: "REVIEW_EDIT" }));
    }
    if (s === "SUBMIT") button("제출 안 하고 그만둘래요", () => send({ type: "NOT_SUBMITTED_CONFIRMED", source: "parent" }));
    if (s === "UNKNOWN") button("신청현황 확인 시작", () => send({ type: "START_RECOVERY" }), true);
    if (["VERIFY", "UNKNOWN", "RECOVERING"].includes(s) && screen !== "status") {
      button(A.site === "isarang" ? "신청현황 열기" : "신청내역 열기", () => (location.href = A.statusUrl));
      if (A.statusHint) note(A.statusHint);
    }
    if (["EXECUTE", "WAIT_USER", "REVIEW"].includes(s)) button("직접 할게요", () => send({ type: "HANDOFF", reason: "PARENT_PREFERS_DIRECT" }));
    const off = button("연결 끊기", () => chrome.runtime.sendMessage({ type: "task-unlink", taskId: task.taskId }).catch(() => null));
    off.style.marginLeft = "auto";

    if (s === "SUBMIT" && screen === "form") markSubmit();
    else unmark();
  }

  let timer = null;
  async function tick() {
    timer = null;
    if (!task) return;
    screen = O.classify(document, location, A);
    let digest = null;
    if (task.state === "SUBMIT" && screen === "form" && task.approvedDigest) {
      const r = await chrome.runtime.sendMessage({ type: "task-digest", taskId: task.taskId, entries: O.digestInput(document) }).catch(() => null);
      digest = r && r.digest;
    }
    const events = F.decide({
      state: task.state,
      screen,
      loggedIn: O.loggedIn(document, A),
      sessionExpired: O.sessionExpired(document, A),
      receipt: screen === "result" ? O.readReceipt(document, A) : null,
      statusRow: screen === "status" ? O.findStatusRow(document, task.targetName, A) : null,
      digest,
      approvedDigest: task.approvedDigest,
      changeSent: task.changeSent,
    });
    for (const e of events) {
      if (e.type === "PAGE_CHANGED") {
        task.changeSent = true;
        chrome.runtime.sendMessage({ type: "task-patch", taskId: task.taskId, changeSent: true }).catch(() => null);
        note("검토한 뒤 내용이 바뀌었어요. 다시 확인해 주세요. (제출은 막지 않아요)");
      }
      await send(e);
    }
    render();
  }
  const schedule = () => {
    if (!timer) timer = setTimeout(tick, 600);
  };

  new MutationObserver((list) => {
    if (list.every((m) => box.contains(m.target))) return;
    schedule();
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  document.addEventListener("input", (e) => !box.contains(e.target) && schedule(), true);
  document.addEventListener("change", (e) => !box.contains(e.target) && schedule(), true);

  function setTask(t) {
    // 다른 사이트의 신청 작업이면 이 화면에서는 안내하지 않는다
    if (t && t.site && t.site !== A.site) t = null;
    const prev = task && task.state;
    task = t;
    if (!t || t.state !== prev) {
      sent.clear();
      note("");
    }
    schedule();
    render();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === "task-state") {
      setTask(msg.task);
      reply({ ok: true });
    } else if (msg && msg.type === "collect-structure") {
      // 구조 수집(테스터용): 값·숨김·인증 칸 없이 화면 구조만. 서버로 보내지 않고 요청한 쪽(팝업)에 돌려준다
      reply({ structure: O.collectStructure(document, location, A) });
    }
  });
  chrome.runtime.sendMessage({ type: "task-get" }).then((r) => r && r.task && setTask(r.task)).catch(() => null);
})();
