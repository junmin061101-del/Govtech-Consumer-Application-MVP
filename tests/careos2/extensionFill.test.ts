// @vitest-environment happy-dom
// 신청 대행 Agent 핵심(합성 환경): 가족 정보 1회 입력 → 미리보기 → 부모가 고른 칸만 입력 → 값이 바뀌면 승인 무효
// → 최종이 아닌 '다음'만 → 서류 칸은 부모가 → 오류 읽고 다시 미리보기. 아이사랑·복지로·정부24 같은 엔진 + 어댑터.
// 합성 화면(tests/fixtures/<site>/form*.html)에서의 동작이다. 실제 사이트 연동 완료가 아니다 (어댑터 fill.verified=false).
import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Adapter = { site: string; hosts: string[]; submitLabels: string[]; fill: { verified: boolean; fields: { key: string; labels: string[] }[]; nextLabels: string[] } };
type Item = { key: string; status: string; value: string; fieldLabel?: string; private: boolean };
type Fill = {
  KEYS: string[];
  MAX_NAV: number;
  ready(d: Document, a: Adapter): boolean;
  preview(d: Document, a: Adapter, v: Record<string, string>): Item[];
  apply(d: Document, a: Adapter, v: Record<string, string>): { filled: string[]; failed: string[] };
  findNext(d: Document, a: Adapter): HTMLElement | null;
  fileInputs(d: Document): HTMLInputElement[];
  errors(d: Document, a: Adapter): string[];
  cleanValues(v: unknown): Record<string, string>;
};

const EXT = path.join(__dirname, "../../extension");
let FL: Fill;
let AD: Record<string, Adapter>;
beforeAll(() => {
  for (const f of ["adapters/isarang.js", "adapters/bokjiro.js", "adapters/gov24.js", "observe.js", "fill.js"]) new Function(fs.readFileSync(path.join(EXT, f), "utf8"))();
  const w = globalThis as unknown as { CareOSFill: Fill; CareOSAdapters: Record<string, Adapter> };
  FL = w.CareOSFill;
  AD = w.CareOSAdapters;
});

const FAMILY = { applicantName: "가상보호자", applicantPhone: "010-1234-5678", address: "서울 동작구 가상로 1", childName: "가상아동", childBirthDate: "2024-06-01", hopeStartDate: "2027-03-02" };
const show = (site: string, f: string) => (document.body.innerHTML = fs.readFileSync(path.join(__dirname, "../fixtures", site, f), "utf8"));
const val = (name: string) => (document.querySelector(`[name=${name}]`) as HTMLInputElement).value;

describe.each(["isarang", "bokjiro", "gov24"])("%s: 같은 엔진 + 어댑터", (site) => {
  const A = () => AD[site];

  it("어댑터 채우기 설정은 검증 전(fill.verified=false) → 실제 화면(합성 표시 없음)에서는 꺼짐, 합성 화면에서만 켜짐", () => {
    expect(A().fill.verified).toBe(false);
    show(site, "apply.html"); // 기존 합성 화면(표시 없음) = 실제 사이트와 같은 취급
    expect(FL.ready(document, A())).toBe(false);
    show(site, "form1.html");
    expect(FL.ready(document, A())).toBe(true);
  });

  it("미리보기: 넣을 칸·값을 보여 주기만 하고 화면을 바꾸지 않는다, 비밀 칸(주민번호 뒷자리)은 대상 아님", () => {
    show(site, "form1.html");
    const p = FL.preview(document, A(), FAMILY);
    expect(p.filter((i) => i.status === "WILL_FILL").map((i) => i.key).sort()).toEqual(Object.keys(FAMILY).sort());
    expect(p.find((i) => i.key === "applicantPhone")!.private).toBe(true);
    expect(val("nm")).toBe("");
    expect(p.some((i) => /주민/.test(i.fieldLabel ?? ""))).toBe(false);
  });

  it("부모가 고른 칸만 입력 (선택 상자는 보이는 글자로), 고르지 않은 칸·비밀 칸·숨김 칸은 그대로", () => {
    show(site, "form1.html");
    const r = FL.apply(document, A(), { applicantName: FAMILY.applicantName, childName: FAMILY.childName, hopeStartDate: FAMILY.hopeStartDate });
    expect(r.filled.sort()).toEqual(["applicantName", "childName", "hopeStartDate"]);
    expect(val("nm")).toBe("가상보호자");
    expect(val("childSeq")).toBe("K1");
    expect(val("hope")).toBe("2027-03-02");
    expect(val("hp")).toBe(""); // 고르지 않음
    expect(val("juminBack")).toBe("");
    expect(val("_csrf")).toBe("SYNTHETIC-TOKEN");
    expect(val("certPassword")).toBe("");
  });

  it("입력은 페이지가 알아채도록 input·change 사건을 낸다", () => {
    show(site, "form1.html");
    const seen: string[] = [];
    document.querySelector("[name=nm]")!.addEventListener("input", () => seen.push("input"));
    document.querySelector("[name=nm]")!.addEventListener("change", () => seen.push("change"));
    FL.apply(document, A(), { applicantName: "가상보호자" });
    expect(seen).toEqual(["input", "change"]);
  });

  it("선택지에 없는 값은 NO_OPTION 으로 미리보기에서 알리고 입력하지 않는다", () => {
    show(site, "form1.html");
    expect(FL.preview(document, A(), { childName: "없는아이" }).find((i) => i.key === "childName")!.status).toBe("NO_OPTION");
    expect(FL.apply(document, A(), { childName: "없는아이" }).failed).toEqual(["childName"]);
  });

  it("'다음'만 누를 수 있고, 최종 신청 버튼·확인 화면에서는 찾지 않는다", () => {
    show(site, "form1.html");
    expect(FL.findNext(document, A())!.textContent).toBe("다음");
    show(site, "form2.html");
    expect(FL.findNext(document, A())).toBeNull(); // '다음 단계 없음'·최종 신청 버튼은 대상 아님
    document.body.insertAdjacentHTML("beforeend", "<p>위 내용으로 신청하시겠습니까?</p><button>다음</button>");
    expect(FL.findNext(document, A())).toBeNull();
  });

  it("서류 칸: 찾기만 한다 (파일은 부모가 고른다), 오류 문구를 읽어 다시 미리보기로", () => {
    show(site, "form2.html");
    expect(FL.fileInputs(document)).toHaveLength(2);
    expect(FL.preview(document, A(), FAMILY).every((i) => i.status === "NO_FIELD")).toBe(true);
    show(site, "form1-error.html");
    expect(FL.errors(document, A()).join(" ")).toMatch(/올바르지 않습니다/);
  });
});

describe("최종 버튼 차단 (어댑터 설정이 잘못돼도)", () => {
  it("nextLabels 에 '신청하기'를 넣어도 누르지 않는다", () => {
    show("isarang", "form2.html");
    const bad = { ...AD.isarang, fill: { ...AD.isarang.fill, nextLabels: ["입소대기 신청", "신청하기", "제출"] } };
    expect(FL.findNext(document, bad)).toBeNull();
  });
  it("가족 정보는 정해진 칸·길이만 (주민번호·비밀번호 같은 칸은 받지 않는다)", () => {
    expect(FL.cleanValues({ ...FAMILY, juminBack: "1234567", password: "x", applicantName: "가".repeat(300) })).toEqual({ ...FAMILY, applicantName: "가".repeat(100) });
  });
});

// --- background.js: 가족 정보 보관·승인·무효·이동 한도 (가짜 chrome API 위에서 실제 코드) ---
describe("background: 1회 입력 → 승인 → 값이 바뀌면 승인 무효 → 이동 한도", () => {
  type Listener = (msg: Record<string, unknown>, sender: { tab?: { url: string } }, reply: (r: unknown) => void) => boolean;
  let listener: Listener;
  let session: Record<string, unknown>;
  let toTabs: { url: string; msg: Record<string, unknown> }[];
  const CAREOS = { tab: { url: "http://localhost:3000/agent" } };
  const SITE = { tab: { url: "https://www.childcare.go.kr/?menuno=175&fx=form1.html" } };
  const call = (msg: Record<string, unknown>, sender: { tab?: { url: string } }) => new Promise<Record<string, unknown>>((res) => listener(msg, sender, (r) => res(r as Record<string, unknown>)));

  function boot(channel: "dev" | "public") {
    session = {};
    toTabs = [];
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));
    const g = globalThis as unknown as Record<string, unknown>;
    g.chrome = {
      runtime: { getManifest: () => manifest, onMessage: { addListener: (l: Listener) => (listener = l) } },
      storage: {
        local: { get: async () => ({ careosTester: { enabled: true, sites: ["isarang", "bokjiro", "gov24"] } }) },
        session: {
          get: async (k: string) => ({ [k]: session[k] }),
          set: async (o: Record<string, unknown>) => Object.assign(session, structuredClone(o)),
          remove: async (ks: string[]) => ks.forEach((k) => delete session[k]),
        },
      },
      tabs: {
        query: async (q: { url: string | string[] }) => {
          const urls = ([] as string[]).concat(q.url);
          return urls.some((u) => u.includes("childcare")) ? [{ id: 1, url: SITE.tab.url }] : [{ id: 2, url: CAREOS.tab.url }];
        },
        sendMessage: async (id: number, msg: Record<string, unknown>) => {
          toTabs.push({ url: id === 1 ? SITE.tab.url : CAREOS.tab.url, msg });
          return { ok: true };
        },
        create: async () => ({ id: 1 }),
        update: async () => ({}),
      },
      action: { onClicked: { addListener: () => {} } },
      commands: { onCommand: { addListener: () => {} } },
    };
    g.importScripts = (...files: string[]) => {
      for (const f of files) {
        if (f === "channel.js") g.CAREOS_CHANNEL = channel;
        else if (f === "fill.js" && channel === "public") throw new Error("공개판에는 없음");
        else new Function(fs.readFileSync(path.join(EXT, f), "utf8"))();
      }
    };
    new Function(fs.readFileSync(path.join(EXT, "background.js"), "utf8"))();
  }

  beforeEach(async () => {
    delete (globalThis as Record<string, unknown>).CareOSFill;
  });

  async function linked() {
    expect(await call({ type: "task-link", taskId: "T1", targetName: "가상 해님 어린이집", officialUrl: "https://www.childcare.go.kr/?menuno=175", site: "isarang", state: "EXECUTE", stateVersion: 3 }, CAREOS)).toMatchObject({ ok: true });
  }

  it("가족 정보는 세션 메모리에만, 사이트 탭·CareOS 탭으로 가는 작업 상태에는 값이 없다", async () => {
    boot("dev");
    await linked();
    expect(await call({ type: "task-family", taskId: "T1", values: FAMILY }, CAREOS)).toMatchObject({ ok: true });
    const all = JSON.stringify(toTabs);
    expect(all).not.toContain("가상보호자");
    expect(all).not.toContain("010-1234-5678");
    // 사이트 탭(우리 content script)만 미리보기용으로 받는다
    const got = await call({ type: "fill-get", taskId: "T1" }, SITE);
    expect(got).toMatchObject({ enabled: true, values: FAMILY, approvedKeys: null, navLeft: 30 });
    const t = await call({ type: "task-get" }, SITE);
    expect(JSON.stringify(t)).not.toContain("가상보호자");
  });

  it("승인한 칸만 값이 나오고, 그 값이 바뀌면 승인 무효 (다른 칸이 바뀌면 유지)", async () => {
    boot("dev");
    await linked();
    await call({ type: "task-family", taskId: "T1", values: FAMILY }, CAREOS);
    const a = await call({ type: "fill-approve", taskId: "T1", keys: ["applicantName", "childName", "juminBack"] }, SITE);
    expect(a).toMatchObject({ ok: true });
    expect(await call({ type: "fill-values", taskId: "T1", approvalId: a.approvalId }, SITE)).toEqual({ values: { applicantName: "가상보호자", childName: "가상아동" } });
    // 승인 번호가 다르면 거절
    expect(await call({ type: "fill-values", taskId: "T1", approvalId: "x" }, SITE)).toEqual({ invalid: true });
    // 승인 안 한 칸만 바뀜 → 승인 유지
    expect(await call({ type: "task-family", taskId: "T1", values: { ...FAMILY, address: "다른 주소" } }, CAREOS)).toMatchObject({ ok: true, invalidated: false });
    expect(await call({ type: "fill-values", taskId: "T1", approvalId: a.approvalId }, SITE)).toHaveProperty("values");
    // 승인한 칸이 바뀜 → 무효
    expect(await call({ type: "task-family", taskId: "T1", values: { ...FAMILY, childName: "가상둘째" } }, CAREOS)).toMatchObject({ ok: true, invalidated: true });
    expect(await call({ type: "fill-values", taskId: "T1", approvalId: a.approvalId }, SITE)).toEqual({ invalid: true });
    expect(toTabs.some((x) => x.msg.type === "fill-changed")).toBe(true);
  });

  it("최종이 아닌 이동은 작업당 30번까지", async () => {
    boot("dev");
    await linked();
    for (let i = 0; i < 30; i++) expect(await call({ type: "fill-nav", taskId: "T1" }, SITE)).toMatchObject({ ok: true });
    expect(await call({ type: "fill-nav", taskId: "T1" }, SITE)).toEqual({ ok: false, reason: "cap" });
  });

  it("작업이 끝나면(COMPLETED 등) 가족 정보를 지운다, 연결 끊기도", async () => {
    boot("dev");
    await linked();
    await call({ type: "task-family", taskId: "T1", values: FAMILY }, CAREOS);
    await call({ type: "task-state", taskId: "T1", state: "COMPLETED", stateVersion: 9 }, CAREOS);
    expect(JSON.stringify(session)).not.toContain("가상보호자");
    await call({ type: "task-state", taskId: "T1", state: "EXECUTE", stateVersion: 10 }, CAREOS);
    await call({ type: "task-family", taskId: "T1", values: FAMILY }, CAREOS);
    await call({ type: "task-unlink", taskId: "T1" }, SITE);
    expect(JSON.stringify(session)).not.toContain("가상보호자");
  });

  it("보관 기간: 30분이 지나면 가족 정보·승인을 쓰지 않는다 (다시 입력)", async () => {
    boot("dev");
    await linked();
    await call({ type: "task-family", taskId: "T1", values: FAMILY }, CAREOS);
    const a = await call({ type: "fill-approve", taskId: "T1", keys: ["applicantName"] }, SITE);
    const now = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(now + 31 * 60_000);
    try {
      expect(await call({ type: "fill-get", taskId: "T1" }, SITE)).toMatchObject({ values: null });
      expect(await call({ type: "fill-values", taskId: "T1", approvalId: a.approvalId }, SITE)).toEqual({ invalid: true });
      expect(JSON.stringify(session)).not.toContain("가상보호자"); // 꺼내려 할 때 지워졌다
    } finally {
      spy.mockRestore();
    }
  });

  it("다른 작업 번호·CareOS 가 아닌 탭에서 온 가족 정보는 받지 않는다", async () => {
    boot("dev");
    await linked();
    expect(await call({ type: "task-family", taskId: "T2", values: FAMILY }, CAREOS)).toMatchObject({ ok: false });
    expect(await call({ type: "task-family", taskId: "T1", values: FAMILY }, SITE)).toBeNull();
    expect(JSON.stringify(session)).not.toContain("가상보호자");
  });

  it("공개판: 채우기 엔진이 없어 가족 정보를 받지 않고 채우기가 꺼져 있다", async () => {
    boot("public");
    // 공개판은 검증 전 사이트를 켤 수 없어 작업 연결부터 거절된다
    expect(await call({ type: "task-link", taskId: "T1", targetName: "x", officialUrl: "https://www.childcare.go.kr/?menuno=175", site: "isarang", state: "EXECUTE", stateVersion: 1 }, CAREOS)).toMatchObject({ ok: false });
    expect(await call({ type: "task-family", taskId: "T1", values: FAMILY }, CAREOS)).toMatchObject({ ok: false });
  });
});
