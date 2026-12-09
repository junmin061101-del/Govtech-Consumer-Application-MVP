// 공식 사이트 화면 관찰 (순수 함수 모음). 확장 프로그램 content script 와 테스트(happy-dom)가 같이 쓴다.
//
// 하지 않는 것: 클릭·입력·제출, 입력값을 밖으로 보내기, 인증·비밀 칸 읽기, 숨김 칸·세션·토큰 읽기.
// 입력값은 '검토 digest' 계산에만 쓰고, digest 는 작업마다 background 만 아는 무작위 salt 로 HMAC 한다.
// → 서버는 '검토한 화면 = 지금 화면' 인지 같고 다름만 알 수 있고, 값을 되돌려 알아낼 수 없다.
(function (root) {
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const mask = (s) =>
    norm(s)
      .replace(/\d{6}\s*-\s*[1-8]\d{6}/g, "[주민번호]")
      .replace(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, "[전화번호]")
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[이메일]")
      .replace(/\b\d{4}[-./]\d{1,2}[-./]\d{1,2}\b/g, "[날짜]");

  /** 인증·비밀 칸: 읽지도, digest 에 넣지도 않는다 */
  const SENSITIVE = /비밀번호|암호|인증번호|주민|외국인등록|password|passwd|pwd|otp|cert|auth|token|session|csrf|card|계좌/i;

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    if (el.closest && el.closest("[hidden], [aria-hidden=true], [data-careos]")) return false;
    const view = el.ownerDocument.defaultView;
    const st = view && view.getComputedStyle ? view.getComputedStyle(el) : null;
    if (st && (st.display === "none" || st.visibility === "hidden")) return false;
    return true;
  }

  const labelOf = (el) => {
    const doc = el.ownerDocument;
    const byFor = el.id ? doc.querySelector(`label[for="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(el.id) : String(el.id).replace(/["\\]/g, "")}"]`) : null;
    const wrap = el.closest && el.closest("label");
    const th = el.closest && el.closest("tr") && el.closest("tr").querySelector("th");
    return mask((byFor && byFor.textContent) || (wrap && wrap.textContent) || el.getAttribute("aria-label") || el.title || el.placeholder || (th && th.textContent) || el.name || el.type || "").slice(0, 40);
  };

  const isSensitive = (el) => el.type === "password" || el.type === "hidden" || SENSITIVE.test(`${el.name || ""} ${el.id || ""} ${el.autocomplete || ""} ${labelOf(el)}`);

  /** 부모가 채우는 칸 (보이고, 숨김·인증·비밀 칸이 아닌 것) */
  function editableFields(doc) {
    return [...doc.querySelectorAll("input, select, textarea")].filter(
      (el) => visible(el) && !["hidden", "submit", "button", "image", "reset", "file"].includes(el.type) && !el.disabled && !el.readOnly && !isSensitive(el),
    );
  }

  const pageText = (doc) => norm(doc.body ? doc.body.innerText || doc.body.textContent : "");
  const has = (text, words) => words.some((w) => text.includes(w));
  const menuOf = (loc) => {
    try {
      return new URL(loc.href).searchParams.get("menuno") || "";
    } catch {
      return "";
    }
  };

  const CLICKABLE = "button, input[type=submit], input[type=button], a, [role=button]";
  const btnText = (el) => norm(el.value && el.tagName === "INPUT" ? el.value : el.textContent || el.getAttribute("aria-label") || "");

  /** 제출 버튼 찾기 (누르지 않는다). 글자가 정확히 같은 것 우선 → 포함하는 것 중 가장 짧은 것 */
  function findSubmit(doc, adapter) {
    const els = [...doc.querySelectorAll(CLICKABLE)].filter((el) => visible(el) && !(el.closest && el.closest("[data-careos]")));
    for (const label of adapter.submitLabels) {
      const exact = els.find((el) => btnText(el) === label);
      if (exact) return exact;
    }
    const partial = els.filter((el) => adapter.submitLabels.some((l) => btnText(el).includes(l)) && btnText(el).length <= 20);
    return partial.sort((a, b) => btnText(a).length - btnText(b).length)[0] || null;
  }

  /**
   * 화면 판별: result · status · error · auth · login · form · other
   * 결과 > 현황 > 오류 > 인증 > 로그인 > 신청서 순 (앞의 것이 더 확실한 신호)
   */
  function classify(doc, loc, adapter) {
    const text = pageText(doc);
    const menu = menuOf(loc);
    if (has(text, adapter.text.result)) return "result";
    const statusAddr = (adapter.statusMenus || []).includes(menu) || (adapter.statusPath ? adapter.statusPath.test(loc.pathname) : false);
    if (statusAddr || (has(text, adapter.text.status) && doc.querySelector("table"))) return "status";
    if (has(text, adapter.text.error)) return "error";
    const pw = [...doc.querySelectorAll("input[type=password]")].some(visible);
    // 인증 화면: 제목·버튼에 인증 수단이 보이고 비밀번호 칸이 없다 (로그인 화면의 '본인인증으로 찾기' 링크와 구분)
    const strong = [...doc.querySelectorAll("h1, h2, h3, h4, caption, legend, button, [role=button], input[type=button], input[type=submit]")]
      .filter(visible)
      .map((el) => btnText(el))
      .join(" ");
    if (!pw && has(strong, adapter.text.auth) && !has(text, adapter.text.loggedIn)) return "auth";
    if (pw) return "login";
    if (editableFields(doc).length >= 1 && findSubmit(doc, adapter)) return "form";
    return "other";
  }

  const loggedIn = (doc, adapter) => has(pageText(doc), adapter.text.loggedIn);
  const sessionExpired = (doc, adapter) => has(pageText(doc), adapter.text.sessionExpired);

  /** 검토용 요약: 칸 이름과 채움 여부만 (값 없음) */
  function fieldSummary(doc) {
    return editableFields(doc).map((el) => ({
      label: labelOf(el),
      filled: el.type === "checkbox" || el.type === "radio" ? Boolean(el.checked) : Boolean(norm(el.value)),
      required: Boolean(el.required || el.getAttribute("aria-required") === "true"),
    }));
  }

  /** 라디오·체크박스는 그룹 단위 (같은 name 끼리 하나의 칸) */
  function fieldEntries(doc) {
    const out = new Map();
    for (const el of editableFields(doc)) {
      const key = el.name || el.id || labelOf(el);
      if (el.type === "radio") {
        if (el.checked) out.set(key, norm(el.value));
        else if (!out.has(key)) out.set(key, "");
      } else if (el.type === "checkbox") {
        const prev = out.get(key) || "";
        out.set(key, el.checked ? `${prev}|${norm(el.value || "on")}` : prev);
      } else out.set(key, norm(el.value));
    }
    return [...out.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  }

  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

  /** digest 입력: 정규화한 칸 목록 (값 포함). 확장 프로그램 안(background)에서만 HMAC 하고 밖으로 보내지 않는다 */
  const digestInput = (doc) => JSON.stringify(fieldEntries(doc));

  /** HMAC-SHA256(salt, text) → hex. background 와 같은 계산 (테스트용) */
  async function hmac(saltHex, text, subtle) {
    const s = subtle || (root.crypto && root.crypto.subtle);
    const enc = new TextEncoder();
    const key = await s.importKey("raw", enc.encode(saltHex), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hex(await s.sign("HMAC", key, enc.encode(text)));
  }

  /** 결과 화면의 접수번호 (서버가 다시 가운데를 가린다) */
  function readReceipt(doc, adapter) {
    const m = pageText(doc).match(adapter.receipt);
    return m ? m[1] : null;
  }

  /**
   * 신청현황 표에서 대상 시설 줄을 찾아 상태 글자만 돌려준다.
   * 줄의 다른 칸(아이 이름 등)은 읽어서 내보내지 않는다.
   */
  function findStatusRow(doc, targetName, adapter) {
    const want = norm(targetName).replace(/\s/g, "");
    if (!want) return null;
    for (const tr of doc.querySelectorAll("tr")) {
      const t = norm(tr.textContent).replace(/\s/g, "");
      if (!t.includes(want)) continue;
      const word = adapter.statusWords.find((w) => t.includes(w));
      if (word) return { status: word };
    }
    return null;
  }

  /** 주소에서 안전한 부분만 (경로 + 공개 메뉴 번호). 나머지 쿼리·조각은 버린다 */
  function safePath(loc) {
    const m = menuOf(loc);
    return `${loc.pathname}${m ? `?menuno=${m}` : ""}`;
  }

  /**
   * 구조 수집 (테스터용, 서버로 자동 전송하지 않음): 제목·칸 종류·이름표·버튼 글자만.
   * 값·숨김 칸·인증/비밀 칸·링크 주소·세션 정보는 넣지 않는다. 글자는 개인정보 형태를 가린다.
   */
  function collectStructure(doc, loc, adapter) {
    const heads = [...doc.querySelectorAll("h1, h2, h3, h4, caption, legend")].filter(visible).map((h) => mask(h.textContent).slice(0, 60)).filter(Boolean);
    const forms = [...doc.querySelectorAll("form")].length ? [...doc.querySelectorAll("form")] : [doc.body];
    return {
      site: adapter.site,
      adapter: adapter.version,
      path: safePath(loc),
      title: mask(doc.title).slice(0, 80),
      screen: classify(doc, loc, adapter),
      headings: [...new Set(heads)].slice(0, 30),
      forms: forms.map((f) => ({
        fields: [...f.querySelectorAll("input, select, textarea")]
          .filter((el) => visible(el) && el.type !== "hidden")
          .map((el) =>
            isSensitive(el)
              ? { kind: "sensitive" }
              : { tag: el.tagName.toLowerCase(), type: el.type || null, label: labelOf(el), required: Boolean(el.required), options: el.tagName === "SELECT" ? el.options.length : undefined },
          )
          .slice(0, 80),
        buttons: [...new Set([...f.querySelectorAll(CLICKABLE)].filter(visible).map((b) => mask(btnText(b)).slice(0, 30)).filter(Boolean))].slice(0, 60),
      })),
      hiddenFieldCount: doc.querySelectorAll("input[type=hidden]").length,
      collectedAt: new Date().toISOString().slice(0, 10),
    };
  }

  root.CareOSObserve = { classify, loggedIn, sessionExpired, findSubmit, fieldSummary, digestInput, hmac, readReceipt, findStatusRow, collectStructure, safePath, mask, editableFields };
})(typeof window !== "undefined" ? window : globalThis);
