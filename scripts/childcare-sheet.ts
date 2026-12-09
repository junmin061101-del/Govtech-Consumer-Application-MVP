// 전국 어린이집 SHEET CSV 점검·적재 도구.
//   미리보기(쓰기 없음): node scripts/run-ts.mjs scripts/childcare-sheet.ts <CSV 경로> --asOf=2026-11-30 [--out=<결과 JSON>]
// 실제 적재는 승인 후 별도 단계(--apply)로만. 이 파일은 지금 쓰기를 하지 않는다.
import fs from "node:fs";
import { facilityHash, parseSheet, sheetToFacilities } from "@/lib/server/sources/childcareSheet";
import { encodeGeohash } from "@/lib/geohash";

const [csvPath, ...flags] = process.argv.slice(2);
const opt = Object.fromEntries(flags.map((f) => f.replace(/^--/, "").split("=")));
if (!csvPath || !opt.asOf) {
  console.error("사용: childcare-sheet.ts <CSV> --asOf=YYYY-MM-DD [--out=파일]");
  process.exit(2);
}
if ("apply" in opt) {
  console.error("적재(--apply)는 아직 열지 않았습니다 (승인 후).");
  process.exit(2);
}
const rows = parseSheet(fs.readFileSync(csvPath, "utf8"));
const { facilities, pendingGeocode, report } = sheetToFacilities(rows, { asOf: opt.asOf });
const docs = facilities.map((f) => ({ ...f, geohash: encodeGeohash(f.lat, f.lng), hash: facilityHash(f) }));
const sizes = docs.map((d) => Buffer.byteLength(JSON.stringify(d)));
const bySido = new Map<string, number>();
for (const d of docs) bySido.set(d.sidoCode, (bySido.get(d.sidoCode) ?? 0) + 1);
console.log(JSON.stringify({ report, docs: docs.length, avgDocBytes: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length), maxDocBytes: Math.max(...sizes), bySido: Object.fromEntries([...bySido].sort()), pendingGeocode: pendingGeocode.map((r) => `${r.시군구} ${r.어린이집명}`).slice(0, 30) }, null, 1));
if (opt.out) fs.writeFileSync(opt.out, JSON.stringify(docs));
