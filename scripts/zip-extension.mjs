// 확장 프로그램 빌드 (next build 전에 돈다). 같은 extension/ 소스에서 두 가지를 만든다.
//
// 1) 공개판  public/extension/careos-helper.zip  — 설치 안내 페이지(/extension)에서 누구나 받는다.
//    · 검증을 마친 사이트(어댑터 verified: true)와 아이사랑 화면 보내기만. 검증 전 사이트의 어댑터·주소 권한은 빼고,
//      channel=public 이라 테스터 모드를 켤 수 없다 (검증 전 신청 기능은 동작하지 않음).
// 2) 테스트판 dist/extension/careos-helper-tester-<버전>.zip — 공개하지 않는다(배포 폴더 밖). 권한 있는 성인 테스터에게만 직접 전달.
//    · 모든 어댑터. 검증 전 사이트는 설정 화면에서 테스터 모드를 직접 켜야 동작.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SRC = "extension";
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, "manifest.json"), "utf8"));
const TESTER_VERSION = manifest.version; // 예: 0.3.0
const PUBLIC_VERSION = "0.2.1";

/** 어댑터 파일 → { site, hosts, verified } (파일을 실행해 읽는다) */
function readAdapter(file) {
  const g = {};
  new Function("window", fs.readFileSync(path.join(SRC, file), "utf8"))(g);
  return Object.values(g.CareOSAdapters)[0];
}
const adapterFiles = [...new Set(manifest.content_scripts.flatMap((c) => c.js).filter((f) => f.startsWith("adapters/")))];
const adapters = adapterFiles.map((f) => ({ file: f, ...readAdapter(f) }));

function stage(name, edit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `careos-ext-${name}-`));
  fs.cpSync(SRC, dir, { recursive: true });
  // 앱 내장 Agent Browser 전용 실행기는 확장 프로그램에 넣지 않는다
  fs.rmSync(path.join(dir, "webview-runtime.js"), { force: true });
  const m = structuredClone(manifest);
  edit(m, dir);
  fs.writeFileSync(path.join(dir, "manifest.json"), `${JSON.stringify(m, null, 2)}\n`);
  return dir;
}

function zip(dir, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.rmSync(out, { force: true });
  execFileSync("zip", ["-qr", path.resolve(out), "."], { cwd: dir });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`extension → ${out} (${fs.statSync(out).size} bytes)`);
}

// --- 공개판 ---
const keep = (a) => a.verified || a.site === "isarang"; // 아이사랑은 화면 보내기·버튼 표시(0.1 기능) 때문에 남긴다 (신청 기능은 verified 전까지 꺼짐)
const dropped = adapters.filter((a) => !keep(a));
const publicDir = stage("public", (m, dir) => {
  m.version = PUBLIC_VERSION;
  // 검증 전 사이트 주소 + 개발용 주소(localhost)는 공개판 권한에서 뺀다
  const dropHosts = new Set([...dropped.flatMap((a) => a.hosts.map((h) => `https://${h}/*`)), "http://localhost:3000/*"]);
  m.host_permissions = m.host_permissions.filter((h) => !dropHosts.has(h));
  m.content_scripts = m.content_scripts
    .map((c) => ({ ...c, matches: c.matches.filter((h) => !dropHosts.has(h)), js: c.js.filter((f) => !dropped.some((a) => a.file === f)) }))
    .filter((c) => c.matches.length);
  for (const a of dropped) fs.rmSync(path.join(dir, a.file), { force: true });
  // 신청서 채우기 엔진(fill.js)은 공개판에 넣지 않는다 (검증 전 기능)
  m.content_scripts = m.content_scripts.map((c) => ({ ...c, js: c.js.filter((f) => f !== "fill.js") }));
  fs.rmSync(path.join(dir, "fill.js"), { force: true });
  fs.writeFileSync(path.join(dir, "channel.js"), '// 공개판: 검증 전 기능을 켤 수 없다\nself.CAREOS_CHANNEL = "public";\n');
});
zip(publicDir, "public/extension/careos-helper.zip");

// --- 테스트판 (공개 폴더 밖) ---
const testerDir = stage("tester", (m, dir) => {
  m.name = `${manifest.name} (테스트판)`;
  fs.writeFileSync(path.join(dir, "channel.js"), '// 테스트판: 권한 있는 성인 테스터 전용. 공개 배포하지 않는다\nself.CAREOS_CHANNEL = "tester";\n');
});
zip(testerDir, `dist/extension/careos-helper-tester-${TESTER_VERSION}.zip`);
