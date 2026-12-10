// 생성 파일 (scripts/build-extension-host.mjs) — 원본 agent/browserHost/index.ts. 손으로 고치지 않는다.
"use strict";
var CareOSAgentHostLib = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // agent/browserHost/index.ts
  var index_exports = {};
  __export(index_exports, {
    AgentBrowserHost: () => AgentBrowserHost,
    FAMILY_TTL_MS: () => FAMILY_TTL_MS,
    MAX_NAV: () => MAX_NAV
  });

  // lib/familyFields.ts
  var FAMILY_FIELDS = [
    ["applicantName", "\uBCF4\uD638\uC790 \uC774\uB984", "text"],
    ["applicantPhone", "\uBCF4\uD638\uC790 \uC5F0\uB77D\uCC98", "tel"],
    ["address", "\uC8FC\uC18C", "text"],
    ["childName", "\uC544\uC774 \uC774\uB984", "text"],
    ["childBirthDate", "\uC544\uC774 \uC0DD\uB144\uC6D4\uC77C", "date"],
    ["hopeStartDate", "\uC774\uC6A9 \uD76C\uB9DD\uC77C", "date"]
  ];

  // agent/browserHost/index.ts
  var FAMILY_TTL_MS = 30 * 6e4;
  var MAX_NAV = 30;
  var KEYS = [...FAMILY_FIELDS.map(([k]) => k), "facilityName"];
  var norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  var hex = (b) => [...new Uint8Array(b instanceof Uint8Array ? b : b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  var AgentBrowserHost = class _AgentBrowserHost {
    constructor(opts) {
      this.opts = opts;
      this.salt = opts.salt ?? hex(opts.random(32));
    }
    opts;
    values = null;
    setAt = 0;
    approved = null;
    nav = 0;
    review = null;
    salt;
    /** 저장해 둔 상태로 다시 만든다 (service worker 재시작·앱 화면 재생성) */
    static restore(snap, deps) {
      const h = new _AgentBrowserHost(deps);
      if (snap) {
        h.values = snap.values ? { ...snap.values } : null;
        h.setAt = snap.setAt ?? 0;
        h.approved = snap.approved ?? null;
        h.nav = snap.nav ?? 0;
        h.review = snap.review ?? null;
      }
      return h;
    }
    snapshot() {
      return { values: this.values, setAt: this.setAt, approved: this.approved, nav: this.nav, review: this.review };
    }
    now() {
      return this.opts.now ? this.opts.now() : Date.now();
    }
    live() {
      if (this.values && this.now() - this.setAt >= FAMILY_TTL_MS) {
        this.values = null;
        this.approved = null;
      }
      return this.values;
    }
    async hmac(text) {
      const key = await this.opts.subtle.importKey("raw", new TextEncoder().encode(this.salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return hex(await this.opts.subtle.sign("HMAC", key, new TextEncoder().encode(String(text ?? ""))));
    }
    subset(values, keys) {
      return JSON.stringify([...keys].sort().map((k) => [k, values[k] ?? ""]));
    }
    // --- 가족 정보 (1회 입력) ---
    /** 허용한 칸·길이만 남긴다. 승인한 칸 값이 바뀌면 승인 무효 */
    async setFamily(v) {
      const clean = {};
      for (const k of KEYS) {
        const s = norm(v?.[k]);
        if (s) clean[k] = s;
      }
      const had = this.approved;
      this.values = clean;
      this.setAt = this.now();
      if (had && await this.hmac(this.subset(clean, had.keys)) !== had.digest) this.approved = null;
      return { invalidated: Boolean(had && !this.approved) };
    }
    clearFamily() {
      this.values = null;
      this.approved = null;
    }
    /** 미리보기용 값 (보관 기간 안일 때만) */
    familyValues() {
      const v = this.live();
      return v ? { ...v } : null;
    }
    approvedKeys() {
      this.live();
      return this.approved ? [...this.approved.keys] : null;
    }
    navLeft() {
      return MAX_NAV - this.nav;
    }
    // --- 승인 기반 입력 ---
    /** 부모가 고른 칸 승인 → 승인 번호 (값이 있는 허용 칸만) */
    async approve(keys) {
      const v = this.live();
      if (!v) return null;
      const ok = [...new Set((Array.isArray(keys) ? keys : []).filter((k) => KEYS.includes(k) && v[k]))];
      if (!ok.length) return null;
      const id = hex(this.opts.random(16));
      this.approved = { keys: ok, digest: await this.hmac(this.subset(v, ok)), id };
      return id;
    }
    /** 승인한 칸·값이 지금도 같을 때만 그 칸의 값 (다르면 승인 무효) */
    async approvedValues(approvalId) {
      const v = this.live();
      const a = this.approved;
      if (!v || !a || a.id !== approvalId) return { invalid: true };
      if (await this.hmac(this.subset(v, a.keys)) !== a.digest) {
        this.approved = null;
        return { invalid: true };
      }
      return { values: Object.fromEntries(a.keys.map((k) => [k, v[k]])) };
    }
    /** 최종이 아닌 이동 한 번 세기 (작업당 MAX_NAV) */
    countNav() {
      if (this.nav >= MAX_NAV) return { ok: false, reason: "cap" };
      this.nav += 1;
      return { ok: true, left: MAX_NAV - this.nav };
    }
    // --- 검토 승인 (제출 전, 화면 값 묶음) ---
    /** 화면 칸·값 묶음(observe.digestInput) 승인 → 무작위 승인 번호. 값·확인값은 밖으로 나가지 않는다 */
    async approveReview(entries) {
      const id = hex(this.opts.random(16));
      this.review = { digest: await this.hmac(entries), id };
      return id;
    }
    /** 승인 뒤 화면 값이 바뀌었는가 (승인 전이면 false) */
    async reviewChanged(entries) {
      if (!this.review) return false;
      return await this.hmac(entries) !== this.review.digest;
    }
    hasReview() {
      return Boolean(this.review);
    }
    // --- 페이지와 함께 (앱 내장 Agent Browser) ---
    status(page) {
      return page.send("STATUS");
    }
    /** 미리보기 (화면은 바꾸지 않는다) */
    async preview(page) {
      const v = this.live();
      if (!v) return [];
      const r = await page.send("PREVIEW", { values: v });
      return r.items ?? [];
    }
    /** 승인한 칸·값이 지금도 같을 때만 그 칸만 입력 */
    async apply(page, approvalId) {
      const a = await this.approvedValues(approvalId);
      if ("invalid" in a) return a;
      const r = await page.send("APPLY", { values: a.values });
      return { filled: r.filled ?? [], failed: r.failed ?? (r.error ? Object.keys(a.values) : []) };
    }
    /** 최종이 아닌 '다음' (작업당 MAX_NAV 번) */
    async next(page) {
      if (this.nav >= MAX_NAV) return { ok: false, reason: "cap" };
      const r = await page.send("NEXT");
      if (!r.clicked) return { ok: false, reason: "no-next" };
      this.nav += 1;
      return { ok: true };
    }
    /** 작업 끝 (접수 확인·미제출·인계·그만둠): 가족 정보·승인 삭제 */
    end() {
      this.clearFamily();
      this.nav = 0;
      this.review = null;
    }
  };
  return __toCommonJS(index_exports);
})();
(typeof self !== 'undefined' ? self : globalThis).CareOSAgentHostLib = CareOSAgentHostLib;
