// 서울 밖 행정동 경계·코드 표 (서버 전용: 좌표 → 행정동, 지역 목록).
// 원천: vuski/admdongkor 행정동 경계 (통계청 SGIS 가공, CC BY 4.0) — 서울 파일(seoul-emd.json)과 같은 판(ver20261001).
//   node scripts/build-emd.mjs <HangJeongDong_verYYYYMMDD.geojson>
// 결과 data/regions/emd-nonseoul.json. 서울은 기존 seoul-emd.json 을 그대로 쓴다 (회원·커뮤니티·알림의 기존 코드 보존).
// 경계는 Douglas–Peucker(약 50m)로 줄이고 소수 4자리(약 10m)로 자른다. 아주 작은 섬 조각은 빼되 동마다 가장 큰 조각은 남긴다.
// 화면에는 내려가지 않는다(중심점만). 경계선 50m 안의 점은 이웃 동으로 잡힐 수 있다 (행정동 단위 기능에는 충분).
import fs from "node:fs";
import path from "node:path";

const src = process.argv[2];
if (!src) throw new Error("geojson 경로가 필요해요");
const geo = JSON.parse(fs.readFileSync(src, "utf8"));
const version = path.basename(src).replace(/\.geojson$/, "");
const TOL = 0.0005;
const MIN_AREA = 2e-6; // 약 0.02km²
const r5 = (n) => Math.round(n * 1e5) / 1e5;
const r4 = (n) => Math.round(n * 1e4) / 1e4;

/** 닫힌 링: 시작점에서 가장 먼 점으로 둘로 나눠 각각 줄인다 (시작=끝이면 선분 길이가 0 이라 그대로는 못 줄인다) */
function simplifyRing(ring, tol) {
  if (ring.length <= 5) return ring;
  const [x0, y0] = ring[0];
  let far = 1;
  let best = -1;
  for (let i = 1; i < ring.length - 1; i++) {
    const d = (ring[i][0] - x0) ** 2 + (ring[i][1] - y0) ** 2;
    if (d > best) (best = d), (far = i);
  }
  const a = simplify(ring.slice(0, far + 1), tol);
  const b = simplify(ring.slice(far), tol);
  return [...a, ...b.slice(1)];
}

function simplify(pts, tol) {
  if (pts.length <= 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > max) (max = d), (idx = i);
    }
    if (max > tol && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** 넓이 가중 중심 (가장 큰 링 기준) */
function centroid(ring) {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f;
    cx += (ring[j][0] + ring[i][0]) * f;
    cy += (ring[j][1] + ring[i][1]) * f;
  }
  return a ? { lng: cx / (3 * a), lat: cy / (3 * a), area: Math.abs(a / 2) } : { lng: ring[0][0], lat: ring[0][1], area: 0 };
}

const sgName = (n) => n.replace(/^(.+?시)(\S+구)$/, "$1 $2");
const sido = new Map();
const sigungu = {};
const dongs = [];
let points = 0;
for (const f of geo.features) {
  const p = f.properties;
  if (p.sido === "11") continue;
  sido.set(p.sido, p.sidonm);
  sigungu[p.sgg] = sgName(p.sggnm);
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  // 외곽 링만 (구멍 무시: 행정동 안의 구멍은 드물고 다른 동이 덮는다)
  const all = polys.map((poly) => ({ ring: poly[0], area: centroid(poly[0]).area })).sort((a, b) => b.area - a.area);
  const rings = all
    .filter((x, i) => i === 0 || x.area >= MIN_AREA)
    .map((x) => simplifyRing(x.ring, TOL).map(([lng, lat]) => [r4(lng), r4(lat)]))
    .filter((r) => r.length >= 4);
  let minLat = 90, minLng = 180, maxLat = -90, maxLng = -180;
  for (const r of rings) for (const [x, y] of r) (minLat = Math.min(minLat, y)), (maxLat = Math.max(maxLat, y)), (minLng = Math.min(minLng, x)), (maxLng = Math.max(maxLng, x));
  const big = rings.map(centroid).sort((a, b) => b.area - a.area)[0];
  points += rings.reduce((s, r) => s + r.length, 0);
  dongs.push({
    emd_code: p.adm_cd2,
    name: p.adm_nm.split(" ").pop(),
    sigungu_code: p.sgg,
    sido_code: p.sido,
    center: { lat: r5(big.lat), lng: r5(big.lng) },
    bbox: [r5(minLat), r5(minLng), r5(maxLat), r5(maxLng)],
    rings,
  });
}
dongs.sort((a, b) => a.emd_code.localeCompare(b.emd_code));
const out = {
  version,
  source: "통계청 SGIS 행정동 경계(공공누리 제1유형) 가공: vuski/admdongkor (CC BY 4.0)",
  sido: [...sido].map(([code, name]) => ({ code, name })).sort((a, b) => a.code.localeCompare(b.code)),
  sigungu: Object.fromEntries(Object.entries(sigungu).sort()),
  dongs,
};
fs.writeFileSync("data/regions/emd-nonseoul.json", JSON.stringify(out));
console.log(`시도 ${out.sido.length} · 시군구 ${Object.keys(sigungu).length} · 행정동 ${dongs.length} · 점 ${points} · ${(fs.statSync("data/regions/emd-nonseoul.json").size / 1e6).toFixed(1)}MB`);
