// 혜택의 공식 링크와 종류. 수집 자료의 주소를 '신청 페이지'라고 뭉뚱그리지 않는다.
// 보조금24: 온라인신청사이트URL → 신청(첫 화면 주소면 기관 첫 화면), 상세조회URL → 안내. 복지로: 상세 링크만 있다 → 안내.
import { isHomeUrl, siteOfUrl, type LinkKind } from "@/lib/applySites";
import { SITE_HOME, type Site } from "./sites";

export interface BenefitLinkSource {
  source: string;
  onlineUrl?: string | null;
  citation?: { sourceUrl?: string } | null;
}

/** 원천 주소 정리: 여러 개면 첫 번째, 'www.'로 시작하면 https 를 붙인다. 주소가 아니면 빈 문자열 */
export function cleanUrl(raw: string | null | undefined): string {
  const first = (raw ?? "").trim().split(/\|\||[\s,]+/)[0] ?? "";
  if (/^https?:\/\/[^/?#\s]+\.[^\s]+$/i.test(first)) return first;
  return /^www\.[^/?#\s]+\.[^\s]+$/i.test(first) ? `https://${first}` : "";
}

export const benefitSite = (source: string): Site => (source === "GOV24" ? "gov24" : source.startsWith("BOKJIRO") ? "bokjiro" : "other");

export function benefitLink(s: BenefitLinkSource): { kind: LinkKind; url: string; site: Site } {
  const from = benefitSite(s.source);
  // 주소가 가리키는 사이트로 이름을 붙인다 (보조금24 자료의 신청 주소가 복지로인 경우가 많다)
  const make = (kind: LinkKind, url: string) => ({ kind, url, site: siteOfUrl(url) as Site });
  const online = cleanUrl(s.onlineUrl);
  const cited = cleanUrl(s.citation?.sourceUrl);
  if (online && !isHomeUrl(online)) return make("apply", online);
  if (cited && !isHomeUrl(cited)) return make("detail", cited);
  if (online || cited) return make("home", online || cited);
  return SITE_HOME[from] ? { kind: "home", url: SITE_HOME[from], site: from } : { kind: "none", url: "", site: from };
}
