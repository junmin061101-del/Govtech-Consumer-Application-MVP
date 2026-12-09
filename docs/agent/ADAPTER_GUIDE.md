# 새 정부 사이트 추가하기 (공통 기능 + 사이트별 어댑터)

## 구조
| 층 | 파일 | 사이트마다 다른가 |
|---|---|---|
| 사이트 규칙(데이터만) | `extension/adapters/<site>.js` | **예** — 이것만 새로 만든다 |
| 화면 관찰(판별·제출 버튼·요약·digest 입력·접수번호·신청현황·구조 수집) | `extension/observe.js` | 아니오 |
| 관찰 → 사건 결정 | `extension/flow.js` | 아니오 |
| 안내 창·제출 클릭 감지·변경 감지 | `extension/task.js` (주소로 어댑터 선택) | 아니오 |
| 연결·중계·salt/HMAC·테스터 모드 | `extension/background.js` (manifest 의 adapters/*.js 를 읽어 사이트 목록 생성) | 아니오 |
| 테스터 모드 설정 | `extension/options.html·js` (어댑터 목록·약관 주의 자동 표시) | 아니오 |
| CareOS 화면 중계 | `extension/careos.js`, `lib/extBridge.ts` | 아니오 |
| 서버 상태 머신·사이트 수준 | `agent/stateMachine`, `lib/server/tasks.ts`, `lib/server/sites.ts` | `SITES`·`SITE_LABEL`·`SITE_HOME` 에 한 줄 |
| 공개판·테스트판 빌드 | `scripts/zip-extension.mjs` (verified:false 사이트는 공개판에서 자동 제외) | 아니오 |

## 추가 순서
1. `extension/adapters/<site>.js` — `bokjiro.js` 를 복사해 site·label·hosts·statusUrl·statusPath(또는 statusMenus)·text·submitLabels·receipt·statusWords·`testerWarning` 을 채운다. **`verified: false` 로 시작.**
2. `extension/manifest.json` — `host_permissions` 에 주소, content_scripts 에 `adapters/<site>.js` → `observe.js` → `flow.js` → `task.js` 순서.
3. `lib/server/sites.ts` — `SITES`·`SITE_LABEL`·`SITE_HOME`, 기본 수준 L2, `ADAPTER_READY` false. 혜택 출처 → 사이트 연결(`tasks.ts resolveTarget`).
4. `lib/extBridge.ts` `EXT_SITES` 에 필요한 확장 프로그램 버전.
5. `tests/fixtures/<site>/` — 표준 합성 화면 8종(login·auth·apply·result·result-no-receipt·status·session-expired·error) + `meta.json`(target·submit·statusWord·statusPath).
6. `npx vitest run tests/careos2/adapterConformance.test.ts` — 필수 항목·manifest·화면 판별·제출 버튼·접수번호·신청현황·오류/세션 만료/복구 흐름을 자동 검사.
7. 실제 사이트는 [SITE_VALIDATION.md](SITE_VALIDATION.md) 게이트 G0~G6 를 그대로 밟는다.
