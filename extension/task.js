// 아이사랑 화면의 '신청 작업' 모드 (0.2). CareOS 의 '아이사랑에서 함께 진행'으로 연결됐을 때만 동작한다.
// 하는 것: 화면 판별, 부모에게 단계 안내, 검토 확인(값 비교는 브라우저 안에서만), 제출 버튼 테두리 표시·클릭 '감지', 결과·신청현황 관찰.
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

  let task = null; // { taskId, targetName, state, stateVersion, approved, changeSent } — 확인값(digest)은 background 에만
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
  const fillEl = document.createElement("div");
  box.append(head, body, fillEl, foot, msgEl);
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

  // --- 신청서 채우기 (테스트판·합성 화면에서만. 공개판에는 fill.js 가 없다) ---
  const FL = window.CareOSFill;
  const fill = { info: null, preview: null, picked: new Set(), result: "" };
  async function loadFill() {
    if (!FL || !task || task.state !== "EXECUTE" || !FL.ready(document, A)) {
      fill.info = null;
      return;
    }
    fill.info = await chrome.runtime.sendMessage({ type: "fill-get", taskId: task.taskId }).catch(() => null);
    if (!fill.info || !fill.info.values) fill.preview = null;
  }
  function fillButton(text, onClick, primary = false) {
    const b = button(text, onClick, primary);
    fillEl.appendChild(b);
    return b;
  }
  async function startPreview() {
    // 미리보기는 항상 지금 값으로 (가족 정보가 방금 바뀌었을 수 있다)
    await loadFill();
    if (!fill.info || !fill.info.values) return render();
    fill.preview = FL.preview(document, A, fill.info.values);
    fill.picked = new Set(fill.preview.filter((i) => i.status === "WILL_FILL").map((i) => i.key));
    fill.result = "";
    render();
  }
  async function approveAndFill() {
    const keys = [...fill.picked];
    if (!keys.length) return note("입력할 칸을 하나 이상 골라 주세요.");
    const a = await chrome.runtime.sendMessage({ type: "fill-approve", taskId: task.taskId, keys }).catch(() => null);
    if (!a || !a.ok) return note("승인을 만들지 못했어요. 다시 해 주세요.");
    const v = await chrome.runtime.sendMessage({ type: "fill-values", taskId: task.taskId, approvalId: a.approvalId }).catch(() => null);
    if (!v || v.invalid) {
      fill.preview = null;
      render();
      return note("가족 정보가 바뀌어 승인이 무효가 됐어요. 미리보기부터 다시 해 주세요.");
    }
    const r = FL.apply(document, A, v.values);
    fill.preview = null;
    fill.result = `${r.filled.length}칸 입력했어요${r.failed.length ? ` · ${r.failed.length}칸은 직접 입력해 주세요` : ""}. 화면에서 한 번 더 확인해 주세요.`;
    render();
  }
  async function goNext(el) {
    const r = await chrome.runtime.sendMessage({ type: "fill-nav", taskId: task.taskId }).catch(() => null);
    if (!r || !r.ok) return note("자동 이동 한도에 닿았어요. 이어서 직접 진행해 주세요.");
    el.click();
  }
  function renderFill() {
    fillEl.textContent = "";
    if (!FL || !task || task.state !== "EXECUTE" || !fill.info || !fill.info.enabled || !FL.ready(document, A)) return;
    fillEl.style.cssText = "margin-top:8px;padding-top:8px;border-top:1px solid #e7e5e4;display:flex;flex-wrap:wrap;gap:6px";
    const line = (t, color = "#44403c") => {
      const d = document.createElement("div");
      d.textContent = t;
      d.style.cssText = `width:100%;font-size:12px;color:${color}`;
      fillEl.appendChild(d);
      return d;
    };
    const errs = FL.errors(document, A);
    if (errs.length) {
      line(`화면 오류: ${errs.join(" / ")}`, "#b91c1c");
      if (fill.info.values) fillButton("미리보기 다시", startPreview);
    }
    if (fill.result) line(fill.result, "#047857");
    if (!fill.info.values) line("CareOS 화면에서 가족 정보를 한 번 입력하면 이 화면에 채울 수 있어요. (저장하지 않아요)", "#78716c");
    else if (!fill.preview) {
      if (FL.preview(document, A, {}).some((i) => i.status !== "NO_FIELD")) fillButton("가족 정보로 채우기 미리보기", startPreview, true);
    } else {
      line("넣을 내용을 확인하고, 넣을 칸만 골라 주세요. 고른 칸만 입력해요.");
      const ul = document.createElement("ul");
      ul.style.cssText = "width:100%;margin:0;padding:0;list-style:none;max-height:180px;overflow:auto";
      const WHY = { NO_FIELD: "화면에 칸 없음", NO_VALUE: "입력한 정보 없음", NO_OPTION: "선택지에 없음", SAME: "이미 같음" };
      for (const it of fill.preview) {
        const li = document.createElement("li");
        li.style.cssText = "display:flex;gap:6px;align-items:flex-start;font-size:12px;padding:2px 0";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.disabled = it.status !== "WILL_FILL";
        cb.checked = fill.picked.has(it.key);
        cb.addEventListener("change", () => (cb.checked ? fill.picked.add(it.key) : fill.picked.delete(it.key)));
        const t = document.createElement("span");
        t.textContent = `${it.label}${it.fieldLabel ? ` → '${it.fieldLabel}'` : ""}: ${it.status === "WILL_FILL" ? it.value : WHY[it.status]}`;
        li.append(cb, t);
        ul.appendChild(li);
      }
      fillEl.appendChild(ul);
      fillButton("고른 칸 입력하기", approveAndFill, true);
      fillButton("취소", () => {
        fill.preview = null;
        render();
      });
    }
    const next = FL.findNext(document, A);
    if (next) fillButton("다음 화면으로 (제출 아님)", () => goNext(next));
    const files = FL.fileInputs(document);
    if (files.length) {
      for (const f of files) f.style.outline = "3px dashed #059669";
      line(`서류 칸 ${files.length}개: 파일은 직접 골라 주세요 (CareOS 로 보내지 않아요) · 고른 파일 ${FL.attachedCount(document)}개`, "#047857");
    }
  }

  function render() {
    renderFill();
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
            const r = await chrome.runtime.sendMessage({ type: "task-approve", taskId: task.taskId, entries: O.digestInput(document) }).catch(() => null);
            if (!r || !r.reviewId) return note("확인 정보를 만들지 못했어요. 다시 눌러 주세요.");
            task.approved = true;
            send({ type: "REVIEW_APPROVED", reviewId: r.reviewId });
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
    await loadFill();
    // 승인 뒤 값이 바뀌었는지: background 가 비교해 예/아니오만 돌려준다
    let changed = false;
    if (task.state === "SUBMIT" && screen === "form" && task.approved) {
      const r = await chrome.runtime.sendMessage({ type: "task-check", taskId: task.taskId, entries: O.digestInput(document) }).catch(() => null);
      changed = Boolean(r && r.changed);
    }
    const events = F.decide({
      state: task.state,
      screen,
      loggedIn: O.loggedIn(document, A),
      sessionExpired: O.sessionExpired(document, A),
      receipt: screen === "result" ? O.readReceipt(document, A) : null,
      statusRow: screen === "status" ? O.findStatusRow(document, task.targetName, A) : null,
      changed,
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
    } else if (msg && msg.type === "fill-changed") {
      // 가족 정보가 바뀌면 미리보기를 버리고 다시 받는다 (승인 무효 여부는 background 가 판단)
      fill.preview = null;
      fill.result = "";
      schedule();
      reply({ ok: true });
    } else if (msg && msg.type === "collect-structure") {
      // 구조 수집(테스터용): 값·숨김·인증 칸 없이 화면 구조만. 서버로 보내지 않고 요청한 쪽(팝업)에 돌려준다
      reply({ structure: O.collectStructure(document, location, A) });
    }
  });
  chrome.runtime.sendMessage({ type: "task-get" }).then((r) => r && r.task && setTask(r.task)).catch(() => null);
})();
