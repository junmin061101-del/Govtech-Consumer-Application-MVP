// 신청서 채우기 공통 엔진 (테스트판 전용 · 합성 화면에서만). 사이트 차이는 어댑터의 fill 설정(칸 라벨·다음 버튼)에만 둔다.
//
// 하는 것: 부모가 한 번 입력한 가족 정보로 '무엇을 어디에 넣을지' 미리보기 → 부모가 고른 칸만 입력 → 최종이 아닌 '다음' 버튼만 누름
//          → 서류 칸은 테두리만(파일 선택은 부모가) → 오류 문구를 읽어 다시 미리보기로.
// 하지 않는 것: 비밀 칸(비밀번호·인증번호·주민번호 등) 읽기·쓰기, 파일 넣기, 제출·신청 버튼 누르기, 값을 CareOS 서버로 보내기.
// 켜지는 조건: 공개판 아님 + 테스터 모드에서 그 사이트를 켬 + 화면이 합성 화면(data-careos-synthetic)이거나 어댑터 fill.verified.
//            실제 사이트는 어댑터 fill.verified 가 false 인 동안 켜지지 않는다 (지금 모두 false).
(function (root) {
  const O = root.CareOSObserve;
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();

  /** 한 번 입력하는 가족 정보 (볼트 저장 없음 · 브라우저 세션 메모리에만). L0(주민번호·비밀번호·인증번호)는 없다 */
  const KEYS = ["applicantName", "applicantPhone", "address", "childName", "childBirthDate", "hopeStartDate", "facilityName"];
  const KEY_LABEL = {
    applicantName: "보호자 이름",
    applicantPhone: "보호자 연락처",
    address: "주소",
    childName: "아이 이름",
    childBirthDate: "아이 생년월일",
    hopeStartDate: "이용 희망일",
    facilityName: "시설 이름",
  };
  const PRIVATE_KEYS = ["applicantPhone", "address"];

  /** 최종 제출로 보이는 버튼 글자 (엔진은 절대 누르지 않는다) */
  const FINAL = /제출|신청\s*하기|신청\s*완료|최종|접수\s*하기|등록대기\s*신청|입소대기\s*신청|결제|동의\s*후\s*신청|^신청$/;
  /** 확인창·최종 확인 화면 문구가 보이면 '다음'도 누르지 않는다 */
  const CONFIRM_SCREEN = /제출하시겠습니까|신청하시겠습니까|위\s*내용으로\s*신청|최종\s*(?:신청|제출)/;
  const FIELD_ERROR = /([^\n.]{0,30}(?:입력해\s*주세요|선택해\s*주세요|올바르지\s*않|형식이\s*맞지|필수\s*항목)[^\n.]{0,30})/g;
  const MAX_NAV = 30;

  function ready(doc, adapter) {
    if (!adapter || !adapter.fill) return false;
    if (adapter.fill.verified === true) return true;
    return Boolean(doc.querySelector("[data-careos-synthetic]"));
  }

  const labelText = (el) => {
    const doc = el.ownerDocument;
    const byFor = el.id ? doc.querySelector(`label[for="${String(el.id).replace(/["\\]/g, "")}"]`) : null;
    const th = el.closest && el.closest("tr") && el.closest("tr").querySelector("th");
    return norm((byFor && byFor.textContent) || el.getAttribute("aria-label") || (th && th.textContent) || el.placeholder || el.title || "");
  };

  /** 어댑터 칸 설정 → 화면의 칸 (비밀·숨김·파일·라디오·체크박스 칸은 대상 아님) */
  function findField(doc, spec) {
    const cands = O.editableFields(doc).filter((el) => !["radio", "checkbox", "file"].includes(el.type) && !O.isSensitive(el));
    return cands.find((el) => spec.labels.some((l) => labelText(el) === l)) || cands.find((el) => spec.labels.some((l) => labelText(el).includes(l))) || null;
  }

  const currentOf = (el) => (el.tagName === "SELECT" ? norm(el.options[el.selectedIndex] ? el.options[el.selectedIndex].textContent : "") : norm(el.value));
  const optionFor = (el, value) => [...el.options].find((o) => o.value && (norm(o.textContent) === norm(value) || o.value === value)) || null;

  /** 미리보기: 무엇을 어디에 넣을지 (아직 아무것도 바꾸지 않는다) */
  function preview(doc, adapter, values) {
    return adapter.fill.fields.map((spec) => {
      const value = norm(values && values[spec.key]);
      const el = findField(doc, spec);
      const base = { key: spec.key, label: KEY_LABEL[spec.key] || spec.key, value, private: PRIVATE_KEYS.includes(spec.key) || (el ? O.isPrivate(el) : false) };
      if (!el) return { ...base, status: "NO_FIELD" };
      if (!value) return { ...base, status: "NO_VALUE", fieldLabel: labelText(el) };
      if (el.tagName === "SELECT" && !optionFor(el, value)) return { ...base, status: "NO_OPTION", fieldLabel: labelText(el) };
      const current = currentOf(el);
      const same = el.tagName === "SELECT" ? current === norm(optionFor(el, value).textContent) : current === value;
      return { ...base, status: same ? "SAME" : "WILL_FILL", fieldLabel: labelText(el), current };
    });
  }

  function setValue(el, value) {
    const proto = el.tagName === "SELECT" ? root.HTMLSelectElement : el.tagName === "TEXTAREA" ? root.HTMLTextAreaElement : root.HTMLInputElement;
    const desc = proto && Object.getOwnPropertyDescriptor(proto.prototype, "value");
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new root.Event("input", { bubbles: true }));
    el.dispatchEvent(new root.Event("change", { bubbles: true }));
  }

  /** 부모가 승인한 칸만 입력. approved = { key: value } (승인 뒤 background 가 값이 그대로인지 확인해 준 것만) */
  function apply(doc, adapter, approved) {
    const filled = [];
    const failed = [];
    for (const spec of adapter.fill.fields) {
      if (!Object.prototype.hasOwnProperty.call(approved, spec.key)) continue;
      const el = findField(doc, spec);
      const value = norm(approved[spec.key]);
      // 마지막 확인: 비밀·숨김·파일 칸에는 절대 쓰지 않는다
      if (!el || !value || O.isSensitive(el) || ["hidden", "password", "file"].includes(el.type)) {
        failed.push(spec.key);
        continue;
      }
      if (el.tagName === "SELECT") {
        const o = optionFor(el, value);
        if (!o) {
          failed.push(spec.key);
          continue;
        }
        setValue(el, o.value);
      } else setValue(el, value);
      filled.push(spec.key);
    }
    return { filled, failed };
  }

  const CLICKABLE = "button, input[type=button], input[type=submit], a, [role=button]";
  const btnText = (el) => norm(el.tagName === "INPUT" ? el.value : el.textContent || el.getAttribute("aria-label") || "");
  const visible = (el) => !(el.closest && el.closest("[hidden], [aria-hidden=true], [data-careos]"));

  /** 최종이 아닌 '다음' 버튼. 제출·신청 글자이거나 확인 화면이면 null (누르지 않는다) */
  function findNext(doc, adapter) {
    const text = norm(doc.body ? doc.body.textContent : "");
    if (CONFIRM_SCREEN.test(text)) return null;
    const labels = adapter.fill.nextLabels || [];
    const submits = (adapter.submitLabels || []).map(norm);
    return (
      [...doc.querySelectorAll(CLICKABLE)].find((el) => {
        const t = btnText(el);
        return visible(el) && labels.includes(t) && !FINAL.test(t) && !submits.includes(t);
      }) || null
    );
  }

  /** 서류 칸: 테두리만 표시하고 부모가 파일을 고르면 개수만 알려 준다 (파일 이름·내용은 읽지 않는다) */
  function fileInputs(doc) {
    return [...doc.querySelectorAll("input[type=file]")].filter((el) => !(el.closest && el.closest("[data-careos]")));
  }
  const attachedCount = (doc) => fileInputs(doc).reduce((n, el) => n + (el.files ? el.files.length : 0), 0);

  /** 화면의 오류 문구 (어댑터 오류 글자 + 칸 오류). 민감 정보는 가려서 */
  function errors(doc, adapter) {
    const text = doc.body ? doc.body.textContent || "" : "";
    const out = [];
    for (const w of (adapter.text && adapter.text.error) || []) if (text.includes(w)) out.push(w);
    for (const m of text.matchAll(FIELD_ERROR)) out.push(O.mask(m[1]).trim());
    return [...new Set(out)].slice(0, 5);
  }

  /** 가족 정보 입력값 정리 (허용한 칸·길이만) */
  function cleanValues(v) {
    const out = {};
    if (!v || typeof v !== "object") return out;
    for (const k of KEYS) {
      const s = norm(v[k]).slice(0, 100);
      if (s) out[k] = s;
    }
    return out;
  }

  root.CareOSFill = { KEYS, KEY_LABEL, PRIVATE_KEYS, MAX_NAV, ready, preview, apply, findNext, fileInputs, attachedCount, errors, cleanValues, FINAL };
})(typeof window !== "undefined" ? window : globalThis);
