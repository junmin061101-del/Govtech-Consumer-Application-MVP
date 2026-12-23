// 앱 아이콘 한 벌을 웹 아이콘(public/icons/icon.svg)과 같은 그림으로 만든다 → mobile/assets. 웹 아이콘을 바꾸면 다시 돌린다.
//   node scripts/build-app-icons.mjs   (Playwright 의 Chromium 으로 그린다)
import { chromium } from "@playwright/test";
import fs from "node:fs";

const svg = fs.readFileSync("public/icons/icon.svg", "utf8");
const [bubble, heart] = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
const GREEN = /<rect[^>]*fill="(#[0-9a-f]{6})"/i.exec(svg)[1];
if (!bubble || !heart) throw new Error("icon.svg 의 말풍선·하트 그림을 찾지 못했어요");

/** scale: 512 칸 안에서 그림 크기 · cut: 하트를 뚫어 바탕이 보이게 (단색 아이콘) */
const draw = ({ bg, scale, cut, raw }) => {
  if (raw) return svg.replace("<svg ", '<svg width="100%" height="100%" ');
  const t = `translate(256 256) scale(${scale}) translate(-256 -262)`; // 말풍선 가운데(꼬리 포함)를 화면 가운데로
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
    ${bg ? `<rect width="512" height="512" fill="${GREEN}"/>` : ""}
    <defs><mask id="m"><rect width="512" height="512" fill="#fff"/><path d="${heart}" fill="#000"/></mask></defs>
    <g transform="${t}"><path d="${bubble}" fill="#fff" ${cut ? 'mask="url(#m)"' : ""}/>${cut ? "" : `<path d="${heart}" fill="${GREEN}"/>`}</g></svg>`;
};
const OUT = [
  // iOS·스토어용: 모서리는 기기가 깎는다 (투명 없이 네모)
  ["icon.png", 1024, { bg: true, scale: 1 }],
  // Android 적응형: 기기마다 다른 모양으로 잘리므로 가운데 안전 영역 안에 (바탕색은 app.json backgroundColor)
  ["android-icon-foreground.png", 1024, { scale: 0.68 }],
  ["android-icon-monochrome.png", 1024, { scale: 0.68, cut: true }],
  // 상태 표시줄 알림: 흰 단색 + 투명
  ["notification-icon.png", 96, { scale: 1.45, cut: true }],
  ["favicon.png", 48, { bg: true, scale: 1 }],
  // 앱을 켤 때 잠깐 보이는 시작 화면: 웹 아이콘 그대로 (둥근 모서리, 바깥 투명)
  ["splash-icon.png", 1024, { raw: true }],
];
const browser = await chromium.launch();
for (const [name, size, opt] of OUT) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px;overflow:hidden}svg{display:block}</style>${draw(opt)}`);
  await page.screenshot({ path: `mobile/assets/${name}`, omitBackground: !opt.bg });
  await page.close();
}
await browser.close();
console.log(`앱 아이콘 ${OUT.length}개 → mobile/assets`);
