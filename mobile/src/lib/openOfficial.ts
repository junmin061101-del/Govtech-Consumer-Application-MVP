// 공식 신청 페이지 열기 — 기본은 AI 상담 안 '신청 진행 중' 화면(위: 공식 사이트, 아래: AI 상담). 앱을 떠나지 않는다.
// 서버가 브라우저 열기로 정한 사이트(embeddable=false)나 https 가 아닌 주소만 앱 안 브라우저로 연다.
import { router } from "expo-router";
import { applySites as AS } from "../shared";
import { USE_EMULATORS } from "./config";
import { openWeb } from "./openWeb";

/** 개발(에뮬레이터)에서만: 합성 공식 사이트(scripts/synthetic-sites.mjs) */
export const DEV_HOSTS = USE_EMULATORS ? ["http://10.0.2.2:4310/", "http://localhost:4310/"] : [];

export interface ApplyTarget {
  url: string;
  site: AS.ApplySite;
  name: string;
}
let target: ApplyTarget | null = null;
/** '신청 진행 중' 화면이 읽는다. careos://apply?url=… 같은 외부 링크로는 채워지지 않는다 → 가짜 신청 사이트를 띄우지 못한다 */
export const applyTarget = () => target;

export function openOfficial(o: { url: string; name?: string; site?: string; task?: string | null; embeddable?: boolean }) {
  if (!o.url) return;
  if (o.embeddable === false || !AS.isOpenableUrl(o.url, DEV_HOSTS)) {
    void openWeb(o.url);
    return;
  }
  const site = o.site && (AS.APPLY_SITES as readonly string[]).includes(o.site) ? (o.site as AS.ApplySite) : AS.siteOfUrl(o.url);
  target = { url: o.url, site, name: o.name ?? "" };
  router.push("/apply");
}
