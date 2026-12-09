// 테스터 모드 설정. 공개판(public)에서는 켤 수 없다. 켠 사이트·시각만 이 브라우저(chrome.storage.local)에 저장한다
(async () => {
  const files = [...new Set(chrome.runtime.getManifest().content_scripts.flatMap((c) => c.js).filter((f) => f.startsWith("adapters/")))];
  await Promise.all(files.map((f) => new Promise((ok) => { const s = document.createElement("script"); s.src = f; s.onload = ok; s.onerror = ok; document.head.appendChild(s); })));
  const adapters = Object.values(window.CareOSAdapters || {});
  const channel = self.CAREOS_CHANNEL;
  document.getElementById("channel").textContent = `버전 ${chrome.runtime.getManifest().version} · ${channel === "public" ? "공개판" : channel === "tester" ? "테스트판" : "개발판"}`;
  if (channel === "public") {
    document.getElementById("tester").innerHTML = "<p>이 배포판에는 테스터 기능이 없어요. 검증을 마친 사이트만 동작해요.</p>";
    return;
  }
  const cur = (await chrome.storage.local.get("careosTester")).careosTester ?? { enabled: false, sites: [] };
  const box = document.getElementById("sites");
  for (const a of adapters) {
    const div = document.createElement("div");
    div.className = "site";
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = a.site;
    cb.checked = cur.enabled && cur.sites.includes(a.site);
    cb.disabled = a.verified;
    label.append(cb, ` ${a.label} (${a.hosts.join(", ")}) ${a.verified ? "— 검증 완료, 항상 켜짐" : "— 검증 전"}`);
    div.appendChild(label);
    if (a.testerWarning) {
      const w = document.createElement("div");
      w.className = "warn";
      w.textContent = `약관 주의: ${a.testerWarning}`;
      div.appendChild(w);
    }
    box.appendChild(div);
  }
  const msg = (t) => (document.getElementById("msg").textContent = t);
  document.getElementById("save").addEventListener("click", async () => {
    if (document.getElementById("phrase").value.trim() !== "테스트에 동의합니다") return msg("동의 문구를 정확히 적어 주세요.");
    const sites = [...box.querySelectorAll("input:checked:not(:disabled)")].map((x) => x.value);
    if (!sites.length) return msg("켤 사이트를 하나 이상 고르세요.");
    await chrome.storage.local.set({ careosTester: { enabled: true, sites, at: new Date().toISOString() } });
    msg(`테스터 모드를 켰어요: ${sites.join(", ")}`);
  });
  document.getElementById("off").addEventListener("click", async () => {
    await chrome.storage.local.set({ careosTester: { enabled: false, sites: [] } });
    box.querySelectorAll("input").forEach((x) => (x.checked = false));
    msg("테스터 모드를 껐어요.");
  });
})();
