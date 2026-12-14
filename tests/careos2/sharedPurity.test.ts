// 웹·모바일 앱 공유 모듈 (기존 위치에서 re-export, docs/mobile/MOBILE_APP_SPEC.md §3.1).
// 여기 적힌 파일은 브라우저 전역(DOM·저장소)·Next.js·Firebase 웹 SDK 에 기대면 안 되고, 상대 경로로만 서로 부른다.
// → 모바일(Metro)이 같은 파일을 그대로 번들한다. 새 공유 모듈은 이 목록과 mobile/src/shared 에 함께 추가한다.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
export const SHARED_LIB = [
  "apiCore", "appVersion", "applyGuide", "applySites", "authMessages", "childAges", "consents", "benefits", "combos", "community", "events", "facilityFacts", "familyFields", "filter", "flags", "geohash", "guard",
  "agentChat", "isarang", "kakaoPlaces", "kinds", "mailDraft", "mapView", "moderation", "navTabs", "normalize", "profile", "pushKinds", "regions", "reviewLinks", "reviewsCore", "speechText", "status", "taskView", "types", "uiClasses", "widen",
];
/** 이유가 있는 예외: 브라우저 저장소를 try 안에서만 쓰는 함수 (앱은 부르지 않는다) */
const ALLOW: Record<string, RegExp[]> = { benefits: [/sessionStorage/] };
const BROWSER = /\b(window|document|sessionStorage|localStorage|navigator)\b\s*[.?[]/;

describe("공유 모듈 순수성", () => {
  for (const m of SHARED_LIB) {
    it(`lib/${m}.ts`, () => {
      const src = fs.readFileSync(path.join(ROOT, "lib", `${m}.ts`), "utf8");
      const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((x) => x[1]);
      for (const i of imports) expect(i.startsWith("./"), `${m}: '${i}' 는 상대 경로가 아님 (모바일 번들 불가)`).toBe(true);
      for (const i of imports) expect(SHARED_LIB.includes(i.replace("./", "")), `${m}: 공유 목록 밖 모듈 '${i}' 를 부름`).toBe(true);
      let code = src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const a of ALLOW[m] ?? []) code = code.replace(new RegExp(a.source, "g"), "");
      expect(BROWSER.test(code), `${m}: 브라우저 전역 사용`).toBe(false);
    });
  }
  it("모바일 re-export 진입점이 공유 목록과 같다", () => {
    const entry = fs.readFileSync(path.join(ROOT, "mobile/src/shared/index.ts"), "utf8");
    const listed = [...entry.matchAll(/@careos\/lib\/(\w+)/g)].map((x) => x[1]).sort();
    expect(listed).toEqual([...SHARED_LIB].sort());
  });
});
