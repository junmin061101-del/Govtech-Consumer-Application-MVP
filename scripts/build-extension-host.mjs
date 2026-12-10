// 확장 프로그램용 '앱 쪽 실행기' 묶음: agent/browserHost(TS, 모바일 앱과 같은 파일)를 esbuild 로 묶어
// extension/agent-host.js (self.CareOSAgentHostLib) 로 쓴다. background.js 가 importScripts 로 읽는다. 손으로 고치지 않는다.
import { buildSync } from "esbuild";
import fs from "node:fs";

export function buildHost({ write = true } = {}) {
  const r = buildSync({
    entryPoints: ["agent/browserHost/index.ts"],
    bundle: true,
    format: "iife",
    globalName: "CareOSAgentHostLib",
    platform: "browser",
    target: "chrome110",
    legalComments: "none",
    write: false,
    banner: { js: "// 생성 파일 (scripts/build-extension-host.mjs) — 원본 agent/browserHost/index.ts. 손으로 고치지 않는다." },
    // importScripts·테스트(new Function) 어디서 읽어도 전역에 남도록
    footer: { js: "(typeof self !== 'undefined' ? self : globalThis).CareOSAgentHostLib = CareOSAgentHostLib;" },
  });
  const code = r.outputFiles[0].text;
  if (write) fs.writeFileSync("extension/agent-host.js", code);
  return code;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const code = buildHost();
  console.log(`extension host → extension/agent-host.js (${code.length} chars)`);
}
