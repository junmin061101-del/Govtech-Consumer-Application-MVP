// 합성 공식 사이트 서버 (개발·에뮬레이터·테스트 전용). 실제 기관 화면이 아니라 tests/fixtures/<site>/*.html 가짜 화면이다.
//   http://<호스트>:4310/<site>/?fx=form1.html   (site: isarang | bokjiro | gov24)
//   Android 에뮬레이터에서는 http://10.0.2.2:4310 , iOS 시뮬레이터에서는 http://localhost:4310
// 실행: node scripts/synthetic-sites.mjs [port]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../tests/fixtures");
const SITES = new Set(["isarang", "bokjiro", "gov24"]);

export function startSyntheticSites(port = 4310, host = "0.0.0.0") {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const [, site] = u.pathname.split("/");
    if (!SITES.has(site)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("합성 사이트: /isarang/ · /bokjiro/ · /gov24/");
      return;
    }
    if (u.pathname === `/${site}`) {
      res.writeHead(301, { location: `/${site}/${u.search}` }).end();
      return;
    }
    const fx = u.searchParams.get("fx") ?? "auth.html";
    const file = path.join(FIX, site, fx);
    if (!/^[\w-]+\.html$/.test(fx) || !fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    // 폼 제출(POST)도 같은 화면 규칙으로 응답한다 (값은 읽지 않고 버린다)
    req.resume();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${site}(합성)</title></head><body>${fs.readFileSync(file, "utf8")}</body></html>`,
    );
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = process.argv[2];
  const srv = await startSyntheticSites(arg === undefined ? 4310 : Number(arg), process.argv[3] || "0.0.0.0");
  const port = srv.address().port;
  console.log(`SYNTHETIC_PORT=${port}`);
  console.log(`합성 사이트 http://localhost:${port}/isarang/ · /bokjiro/ · /gov24/  (Android 에뮬레이터: http://10.0.2.2:${port})`);
}
