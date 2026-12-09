// 브라우저 E2E (실제 Chromium + 확장 프로그램). vitest 와 분리: tests/browser/*.spec.ts
// 네트워크는 전부 가로챈다 — 아이사랑 주소는 합성 화면으로 응답하고, 그 밖의 외부 요청은 막는다.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  timeout: 60_000,
  workers: 1,
  reporter: [["list"]],
});
