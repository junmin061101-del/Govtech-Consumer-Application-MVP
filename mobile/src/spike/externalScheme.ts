// S1 스파이크: WebView 안에서 정부 사이트가 여는 '바깥 앱' 주소를 분류한다.
// React Native 의존성 없음 → 루트 vitest 에서 바로 테스트한다 (tests/careos2/mobileSpike.test.ts).
//
// · http(s)            → WebView 안에서 그대로
// · intent://…#Intent;scheme=…;package=…;S.browser_fallback_url=…;end   (안드로이드 웹 표준)
//                      → RN Linking 은 intent:// 를 해석하지 못하므로 scheme://… 로 바꿔 열고,
//                        앱이 없으면 browser_fallback_url → 마켓(market://details?id=package) 순
// · kakaotalk:// 등 앱 스킴 → 바깥 앱으로 (본인인증: 카카오·PASS·네이버·토스 인증서 등)
// · about:blank / javascript: / data: → WebView 에 맡긴다

export type Nav =
  | { kind: "web" }
  | { kind: "internal" }
  | { kind: "external"; url: string; fallbacks: string[]; app: string | null };

/** 알려진 인증 앱 (기록·표시용 이름) */
export const AUTH_APPS: Record<string, string> = {
  kakaotalk: "카카오톡",
  kakaokompassauth: "카카오 인증",
  tauthlink: "PASS(SKT)",
  ktauthexternalcall: "PASS(KT)",
  upluscorporation: "PASS(LG U+)",
  navercertificate: "네이버 인증서",
  naversearchapp: "네이버",
  tosscert: "토스 인증서",
  supertoss: "토스",
  payco: "페이코",
  ispmobile: "ISP",
  "kftc-bankpay": "뱅크페이",
};

const PACKAGES: Record<string, string> = {
  "com.kakao.talk": "카카오톡",
  "com.sktelecom.tauth": "PASS(SKT)",
  "com.kt.ktauth": "PASS(KT)",
  "com.lguplus.smartotp": "PASS(LG U+)",
  "com.nhn.android.search": "네이버",
  "viva.republica.toss": "토스",
};

function parseIntent(url: string): Nav {
  // intent://<rest>#Intent;key=value;...;end
  const hash = url.indexOf("#Intent;");
  const rest = url.slice("intent://".length, hash < 0 ? undefined : hash);
  const params = new Map<string, string>();
  if (hash >= 0) {
    for (const part of url.slice(hash + "#Intent;".length).split(";")) {
      const eq = part.indexOf("=");
      if (eq > 0) params.set(part.slice(0, eq), decodeURIComponent(part.slice(eq + 1)));
    }
  }
  const scheme = params.get("scheme");
  const pkg = params.get("package") ?? null;
  const fallbacks: string[] = [];
  const browser = params.get("S.browser_fallback_url");
  if (browser && /^https?:\/\//i.test(browser)) fallbacks.push(browser);
  if (pkg) fallbacks.push(`market://details?id=${pkg}`);
  const app = (scheme && AUTH_APPS[scheme]) || (pkg && PACKAGES[pkg]) || scheme || pkg;
  if (!scheme) return { kind: "external", url: fallbacks[0] ?? url, fallbacks: fallbacks.slice(1), app };
  return { kind: "external", url: `${scheme}://${rest}`, fallbacks, app };
}

export function classifyNavigation(url: string): Nav {
  const u = url.trim();
  if (/^https?:\/\//i.test(u)) return { kind: "web" };
  if (/^(about|javascript|data|blob):/i.test(u)) return { kind: "internal" };
  if (/^intent:\/\//i.test(u)) return parseIntent(u);
  const scheme = u.slice(0, Math.max(0, u.indexOf(":"))).toLowerCase();
  return { kind: "external", url: u, fallbacks: [], app: AUTH_APPS[scheme] ?? (scheme || null) };
}

/** 스파이크 대상: 부모가 직접 로그인·인증하는 공식 사이트만 (자동 로그인·우회 없음) */
export const SPIKE_SITES = {
  bokjiro: { name: "복지로", url: "https://www.bokjiro.go.kr/ssis-tbu/index.do" },
  gov24: { name: "정부24", url: "https://www.gov.kr/portal/main" },
  childcare: { name: "아이사랑", url: "https://www.childcare.go.kr/" },
} as const;
export type SpikeSite = keyof typeof SPIKE_SITES;

/** 스파이크 기록 한 줄. URL 은 경로까지만 (쿼리에 토큰·개인정보가 섞일 수 있어 남기지 않는다) */
export interface SpikeLog {
  at: string;
  site: SpikeSite;
  event: "load" | "external_open" | "external_fail" | "returned" | "session_check" | "error";
  detail: string;
}

export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return url.split(/[?#]/)[0].slice(0, 120);
  }
}

/** 외부 앱에서 돌아온 뒤 WebView 에 주입할 세션 확인 스크립트 (값은 읽지 않고 '있는지'만 본다) */
export const SESSION_PROBE_JS = `(function(){try{
  var t=document.body?document.body.innerText:'';
  var loggedIn=/로그아웃|logout/i.test(t);
  var needLogin=/로그인|login/i.test(t)&&!loggedIn;
  window.ReactNativeWebView.postMessage(JSON.stringify({type:'SPIKE_SESSION',path:location.pathname,loggedIn:loggedIn,needLogin:needLogin,cookieCount:document.cookie?document.cookie.split(';').length:0}));
}catch(e){window.ReactNativeWebView.postMessage(JSON.stringify({type:'SPIKE_SESSION',error:String(e)}))}})();true;`;
