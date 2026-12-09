import { gzipSync } from "node:zlib";
import { regionsPayload } from "@/lib/server/regions";

// 경계 데이터는 배포 단위로만 바뀐다. 전국 목록(약 400KB)은 gzip 으로 줄여 보내고 CDN·브라우저가 하루 캐시한다
let body: { raw: string; gz: Buffer } | null = null;

export function GET(req: Request) {
  body ??= (() => {
    const raw = JSON.stringify(regionsPayload());
    return { raw, gz: gzipSync(raw) };
  })();
  const gzip = /\bgzip\b/.test(req.headers.get("accept-encoding") ?? "");
  return new Response(gzip ? new Uint8Array(body.gz) : body.raw, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      Vary: "Accept-Encoding",
      ...(gzip ? { "Content-Encoding": "gzip" } : {}),
    },
  });
}
