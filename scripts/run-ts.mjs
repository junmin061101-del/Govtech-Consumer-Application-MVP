// 저장소의 TypeScript 스크립트를 실행한다 (esbuild 로 묶어 임시 파일로 실행, "@/" 별칭 지원).
//   node scripts/run-ts.mjs <파일.ts> [인자...]
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [entry, ...args] = process.argv.slice(2);
if (!entry) throw new Error("실행할 .ts 파일을 주세요");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "careos-run-"));
const out = path.join(dir, "run.cjs");
await build({ entryPoints: [path.resolve(entry)], outfile: out, bundle: true, platform: "node", target: "node22", format: "cjs", alias: { "@": root }, packages: "external", logLevel: "warning" });
// 묶은 파일은 임시 폴더에 있으므로 패키지는 저장소의 node_modules 에서 찾게 한다
const NODE_PATH = [path.join(root, "node_modules"), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
const r = spawnSync(process.execPath, [out, ...args], { stdio: "inherit", cwd: root, env: { ...process.env, NODE_PATH } });
fs.rmSync(dir, { recursive: true, force: true });
process.exit(r.status ?? 1);
