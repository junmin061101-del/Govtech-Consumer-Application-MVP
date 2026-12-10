// CareOS 화면에서 동작. 페이지(AI 상담)와 확장 프로그램 사이에서 정해진 메시지만 전달한다.
(() => {
  document.documentElement.dataset.careosExt = chrome.runtime.getManifest().version;
  const post = (data) => window.postMessage({ source: "careos-ext", ...data }, location.origin);
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    // 확장 → 페이지: 아이사랑 화면 요약·캡처를 AI 상담에 첨부
    if (msg?.type === "isarang-screen") {
      post({ type: "isarang-screen", summary: String(msg.summary || "").slice(0, 4000), image: msg.image || null });
      reply({ ok: true });
    }
    // 확장 → 페이지: 아이사랑에서 관찰한 신청 작업 사건 (페이지가 로그인 토큰으로 서버에 보낸다)
    else if (msg?.type === "task-event") {
      post({ type: "task-event", taskId: String(msg.taskId || "").slice(0, 80), event: msg.event && typeof msg.event === "object" ? msg.event : null });
      reply({ ok: true });
    }
  });
  // 페이지 → 확장
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (d?.source !== "careos-app") return;
    if (d.type === "highlight") {
      chrome.runtime.sendMessage({ type: "highlight", text: String(d.text || "").slice(0, 60), note: String(d.note || "").slice(0, 80) }).catch(() => {});
    } else if (d.type === "task-link") {
      chrome.runtime
        .sendMessage({ type: "task-link", taskId: d.taskId, targetName: d.targetName, officialUrl: d.officialUrl, site: d.site, state: d.state, stateVersion: d.stateVersion })
        .catch(() => {});
    } else if (d.type === "task-family") {
      // 부모가 한 번 입력한 가족 정보: 확장 프로그램의 브라우저 세션 메모리로만 (CareOS 서버로 보내지 않는다)
      chrome.runtime
        .sendMessage({ type: "task-family", taskId: d.taskId, values: d.values && typeof d.values === "object" ? d.values : null })
        .then((r) => post({ type: "task-family-ack", taskId: d.taskId, ok: Boolean(r && r.ok), invalidated: Boolean(r && r.invalidated) }))
        .catch(() => post({ type: "task-family-ack", taskId: d.taskId, ok: false }));
    } else if (d.type === "task-state") {
      chrome.runtime.sendMessage({ type: "task-state", taskId: d.taskId, state: d.state, stateVersion: d.stateVersion }).catch(() => {});
    }
  });
  // 닫혀 있는 동안 쌓인 사건 받기
  chrome.runtime.sendMessage({ type: "careos-ready" }).catch(() => {});
})();
