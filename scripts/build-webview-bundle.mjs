// 앱 내장 Agent Browser 주입 묶음 만들기: 확장 프로그램과 같은 공통 엔진·어댑터 파일을 그대로 이어 붙여
// mobile/src/agent/injected.generated.ts 로 쓴다 (react-native-webview injectJavaScript 에 넣을 문자열). 손으로 고치지 않는다.
import fs from "node:fs";
import path from "node:path";

const EXT = "extension";
const files = ["adapters/isarang.js", "adapters/bokjiro.js", "adapters/gov24.js", "observe.js", "flow.js", "fill.js", "webview-runtime.js"];
const body = files.map((f) => `// --- ${f}\n${fs.readFileSync(path.join(EXT, f), "utf8")}`).join("\n;\n");
const out = path.join("mobile", "src", "agent", "injected.generated.ts");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(
  out,
  `// 생성 파일 (scripts/build-webview-bundle.mjs). 원본: extension/${files.join(", ")}\n` +
    `/** 주입 묶음. 앞에 window.__careosSite 를 정해 두면 합성·테스트 주소에서도 어댑터를 고른다 */\n` +
    `export const AGENT_PAGE_BUNDLE = ${JSON.stringify(body)};\n` +
    `export const agentPageBundle = (site?: string) => (site ? \`window.__careosSite=\${JSON.stringify(site)};\\n\` : "") + AGENT_PAGE_BUNDLE + "\\n;true;";\n`,
);
console.log(`webview bundle → ${out} (${body.length} chars)`);
