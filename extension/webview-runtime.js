// 앱 내장 Agent Browser(WebView·WKWebView)용 페이지 실행기. 크롬 확장 프로그램과 같은 공통 엔진을 그대로 쓴다.
//   주입 순서: adapters/<site>.js → observe.js → flow.js → fill.js → webview-runtime.js  (확장 프로그램 manifest 에는 넣지 않는다)
//   앱(네이티브) → 페이지: window.__careosAgent.handle({ id, cmd, ... })   (react-native-webview injectJavaScript)
//   페이지 → 앱: window.ReactNativeWebView.postMessage(JSON)               (react-native-webview onMessage)
// 하는 것: 화면 판별 · 채울 칸 미리보기 · 승인된 칸만 입력 · 최종이 아닌 '다음' 누르기 · 서류 칸 개수 · 오류 문구 · 접수 증거
// 하지 않는 것: 비밀 칸 읽기·쓰기, 파일 넣기, 제출·신청 버튼 누르기, 값 저장. 승인 확인값(HMAC)·가족 정보 보관·이동 횟수는 앱이 한다.
(function (root) {
  if (root.__careosAgent) return; // 다시 주입돼도 한 번만 (페이지 이동·복귀 뒤 재주입)
  const O = root.CareOSObserve;
  const F = root.CareOSFill;
  const FL = root.CareOSFlow;
  const siteHint = root.__careosSite; // 앱이 주입 전에 정한 사이트 (주소로 고르지 못하는 합성·테스트 환경용)
  const A = Object.values(root.CareOSAdapters || {}).find((a) => a.site === siteHint || a.hosts.includes(location.hostname));
  const post = (m) => root.ReactNativeWebView && root.ReactNativeWebView.postMessage(JSON.stringify(m));
  if (!A || !O || !F || !FL) {
    post({ type: "RUNTIME_ERROR", reason: !A ? "no-adapter" : "no-engine" });
    return;
  }

  function status() {
    const screen = O.classify(document, location, A);
    return {
      site: A.site,
      // 주소는 경로까지만 (쿼리에 토큰·개인정보가 섞일 수 있다)
      path: location.pathname,
      screen,
      fillReady: F.ready(document, A),
      loggedIn: O.loggedIn(document, A),
      sessionExpired: O.sessionExpired(document, A),
      receipt: screen === "result" ? O.readReceipt(document, A) : null,
      errors: F.errors(document, A),
      files: F.fileInputs(document).length,
      attached: F.attachedCount(document),
      hasNext: Boolean(F.ready(document, A) && F.findNext(document, A)),
      hasSubmit: Boolean(O.findSubmit(document, A)),
    };
  }

  // 제출 버튼: 테두리만 표시하고 부모의 클릭을 '감지'만 한다 (누르지 않는다, 페이지 동작을 막지 않는다)
  let marked = null;
  function markSubmit(on) {
    const el = on ? O.findSubmit(document, A) : null;
    if (marked && marked !== el) marked.style.outline = marked.dataset.careosOutline || "";
    marked = el;
    if (!el) return false;
    el.dataset.careosOutline = el.dataset.careosOutline || el.style.outline;
    el.style.outline = "4px solid #059669";
    if (!el.dataset.careosWatch) {
      el.dataset.careosWatch = "1";
      el.addEventListener("click", () => post({ type: "SUBMIT_CLICK" }), { capture: true, passive: true });
    }
    return true;
  }

  const handlers = {
    STATUS: () => status(),
    // 관찰: 화면 판별 + (검토·제출 단계의 신청서면) 칸·값 묶음 — 앱 쪽 실행기가 승인 확인값(HMAC)을 계산한다
    OBSERVE: (m) => {
      const screen = O.classify(document, location, A);
      const withEntries = (m.state === "REVIEW" || m.state === "SUBMIT") && screen === "form";
      return { screen, fields: screen === "form" ? O.fieldSummary(document) : [], entries: withEntries ? O.digestInput(document) : null };
    },
    // 사건 결정: 확장 프로그램과 같은 규칙(flow.decide). 값이 바뀌었는지(changed)는 앱이 알려 준다
    DECIDE: (m) => {
      const screen = O.classify(document, location, A);
      return {
        events: FL.decide({
          state: m.state,
          screen,
          loggedIn: O.loggedIn(document, A),
          sessionExpired: O.sessionExpired(document, A),
          receipt: screen === "result" ? O.readReceipt(document, A) : null,
          statusRow: screen === "status" ? O.findStatusRow(document, String(m.targetName || ""), A) : null,
          changed: Boolean(m.changed),
          changeSent: Boolean(m.changeSent),
        }),
      };
    },
    MARK_SUBMIT: (m) => ({ marked: markSubmit(Boolean(m.on)) }),
    // 미리보기: 값은 이 페이지 메모리에서 비교만 하고 보관하지 않는다
    PREVIEW: (m) => (F.ready(document, A) ? { items: F.preview(document, A, F.cleanValues(m.values)) } : { error: "not-ready" }),
    // 승인된 칸만 (앱이 승인 확인값을 검사한 뒤 보낸다)
    APPLY: (m) => (F.ready(document, A) ? F.apply(document, A, F.cleanValues(m.values)) : { error: "not-ready" }),
    NEXT: () => {
      const el = F.ready(document, A) ? F.findNext(document, A) : null;
      if (!el) return { clicked: false };
      setTimeout(() => el.click(), 0); // 응답을 먼저 보내고 이동
      return { clicked: true };
    },
  };

  root.__careosAgent = {
    version: 1,
    handle(m) {
      const h = m && handlers[m.cmd];
      let out;
      try {
        out = h ? h(m) : { error: "unknown-cmd" };
      } catch (e) {
        out = { error: String((e && e.message) || e).slice(0, 120) };
      }
      post({ type: "RESULT", id: m && m.id, cmd: m && m.cmd, ...out });
    },
  };

  // 서류 칸: 부모가 파일을 고르면 개수만 알린다
  document.addEventListener("change", (e) => e.target && e.target.type === "file" && post({ type: "FILES", attached: F.attachedCount(document) }), true);
  // 부모가 칸을 고치면 앱이 다시 관찰하도록 알린다 (값은 싣지 않는다, 0.5초 묶음)
  let inputTimer = null;
  const changed = () => {
    if (inputTimer) return;
    inputTimer = setTimeout(() => {
      inputTimer = null;
      post({ type: "PAGE_INPUT" });
    }, 500);
  };
  document.addEventListener("input", changed, true);
  document.addEventListener("change", changed, true);
  post({ type: "READY", ...status() });
})(typeof window !== "undefined" ? window : globalThis);
