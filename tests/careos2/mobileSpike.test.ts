import { describe, expect, it } from "vitest";
import { classifyNavigation, redactUrl } from "../../mobile/src/spike/externalScheme";

describe("RN S1 스파이크: 바깥 인증 앱 주소 처리", () => {
  it("http(s) 는 WebView 안, about/javascript 는 WebView 에 맡긴다", () => {
    expect(classifyNavigation("https://www.bokjiro.go.kr/x")).toEqual({ kind: "web" });
    expect(classifyNavigation("about:blank")).toEqual({ kind: "internal" });
  });

  it("intent:// → scheme:// 로 바꿔 열고, 없으면 브라우저 대체 주소 → 마켓", () => {
    const n = classifyNavigation(
      "intent://kakaopay/cert?tx=abc#Intent;scheme=kakaotalk;package=com.kakao.talk;S.browser_fallback_url=https%3A%2F%2Fwww.kakaocorp.com%2F;end",
    );
    expect(n).toEqual({
      kind: "external",
      url: "kakaotalk://kakaopay/cert?tx=abc",
      fallbacks: ["https://www.kakaocorp.com/", "market://details?id=com.kakao.talk"],
      app: "카카오톡",
    });
    expect(classifyNavigation("intent://x#Intent;package=com.sktelecom.tauth;end")).toMatchObject({ url: "market://details?id=com.sktelecom.tauth", app: "PASS(SKT)" });
  });

  it("앱 스킴은 바깥 앱으로, 기록에는 쿼리를 남기지 않는다", () => {
    expect(classifyNavigation("tauthlink://auth?token=1")).toMatchObject({ kind: "external", app: "PASS(SKT)" });
    expect(redactUrl("https://www.gov.kr/mw/AA020?name=홍길동&rrn=1")).toBe("https://www.gov.kr/mw/AA020");
  });
});
