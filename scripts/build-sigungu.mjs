// 전국 시군구 이름 → 5자리 코드 표 (보조금24·복지로 지역 정규화용).
// 원천: vuski/admdongkor 행정동 경계 (통계청 SGIS 가공, CC BY 4.0). 실행:
//   node scripts/build-sigungu.mjs <HangJeongDong_verYYYYMMDD.geojson>
// 결과 data/regions/sigungu-kr.json: { "<시도> <시군구>": "코드", ... } + 구가 있는 시는 "<시도> <시>" 도 (앞 4자리 + 0)
import fs from "node:fs";
const src = process.argv[2];
if (!src) throw new Error("geojson 경로가 필요해요");
const d = JSON.parse(fs.readFileSync(src, "utf8"));
const out = {};
for (const f of d.features) {
  const { sidonm, sggnm, sgg } = f.properties;
  const name = sggnm.replace(/\s+/g, " ").trim();
  out[`${sidonm} ${name}`] = sgg;
  // "수원시장안구"·"수원시 장안구" → "수원시" 도 등록 (시 전체 사업용)
  const city = name.match(/^(.+?시)\s?.+구$/);
  if (city) out[`${sidonm} ${city[1]}`] ??= `${sgg.slice(0, 4)}0`;
}
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b, "ko")));
fs.writeFileSync("data/regions/sigungu-kr.json", JSON.stringify(sorted, null, 0) + "\n");
console.log(`시군구 ${Object.keys(sorted).length}개 → data/regions/sigungu-kr.json`);
