// 앱 내장 Agent Browser 주입 묶음(mobile/src/agent/injected.generated.ts)이 확장 프로그램 원본과 같은지 (손으로 고친 생성 파일·갱신 누락 방지)
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const FILES = ["adapters/isarang.js", "adapters/bokjiro.js", "adapters/gov24.js", "observe.js", "flow.js", "fill.js", "webview-runtime.js"];

describe("WebView 주입 묶음", () => {
  it("확장 프로그램 공통 엔진·어댑터 원본과 같다 (다르면 node scripts/build-webview-bundle.mjs)", () => {
    const body = FILES.map((f) => `// --- ${f}\n${fs.readFileSync(path.join(ROOT, "extension", f), "utf8")}`).join("\n;\n");
    const gen = fs.readFileSync(path.join(ROOT, "mobile/src/agent/injected.generated.ts"), "utf8");
    expect(gen.includes(JSON.stringify(body))).toBe(true);
  });
  it("공통 엔진은 크롬 확장 API 를 쓰지 않는다 (WebView 에서 그대로 돌 수 있게)", () => {
    for (const f of FILES) expect(fs.readFileSync(path.join(ROOT, "extension", f), "utf8"), f).not.toMatch(/\bchrome\.(runtime|storage|tabs)\b/);
  });
});

describe("확장 프로그램 실행기 묶음 (규칙 한 벌)", () => {
  it("extension/agent-host.js 는 agent/browserHost 원본으로 만든 것과 같다 (다르면 node scripts/build-extension-host.mjs)", async () => {
    // @ts-expect-error — .mjs 빌드 스크립트 (타입 없음)
    const { buildHost } = await import("../../scripts/build-extension-host.mjs");
    expect(fs.readFileSync(path.join(ROOT, "extension/agent-host.js"), "utf8")).toBe(buildHost({ write: false }));
  });
  it("background.js 는 승인·가족 정보 규칙을 따로 갖지 않는다 (공유 실행기만)", () => {
    const bg = fs.readFileSync(path.join(ROOT, "extension/background.js"), "utf8");
    expect(bg).toContain('importScripts("agent-host.js")');
    expect(bg).not.toMatch(/crypto\.subtle\.(importKey|sign)|approvedDigest|FAMILY_TTL_MS/);
  });
});
