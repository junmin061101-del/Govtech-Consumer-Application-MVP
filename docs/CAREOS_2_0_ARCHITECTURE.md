# CareOS 2.0 아키텍처

기준: `CAREOS_2_0_CLAUDE_SPEC` (2026-12-08 확정안). 이 문서는 그 스펙을 이 저장소(`Govtech-Consumer-Application-MVP`)에 구현한 현재 상태를 적는다.
`(실측)`은 직접 호출·화면으로 확인한 값, `(설계 목표)`는 아직 실측 전 목표다.

## 1. 현재 저장소와 2.0 모듈 위치

| 구분 | 위치 | 상태 |
|---|---|---|
| 앱(웹·PWA) | `app/`, `components/` (Next.js 16 정적 내보내기) | 운영 중 (careos-dev-1103174.web.app) |
| 서버 | `server/api/**/route.ts` → Firebase Functions v2 `api` (asia-northeast3) | 운영 중 |
| 기존 수집 | `lib/server/sources/*` (서울 ChildCareInfo·유치원·지역아동센터·키움센터) | 일 1회 05:00 |
| **crypto/vault** | `crypto/vault/index.ts` | 2.0 신규 · 테스트 5 |
| **security/piiScrubber** | `security/piiScrubber/index.ts` (+ `lib/server/agent.ts` `maskForLlm` 연결) | 2.0 신규 · 테스트 8 · **AI 상담에 적용됨** |
| **b2g/analyticsLogger** | `b2g/analyticsLogger/index.ts` | 2.0 신규 · 테스트 5 |
| **agent/stateMachine** | `agent/stateMachine/index.ts` | 2.0 신규 · 테스트 6 |
| **sources/gov24** | `sources/gov24/{fields,index}.ts` | 2.0 신규 · 테스트 5 (fixture) |
| **sources/bokjiro** | `sources/bokjiro/index.ts` | 2.0 신규 · 테스트 3 (fixture) |
| **sources/childcare** | `sources/childcare/index.ts` | 2.0 신규 · 테스트 3 (fixture) |
| **eligibility** | `eligibility/index.ts` | 2.0 신규 · 테스트 5 |
| **adapters/playbook** | `adapters/playbook/{index,profileKeys}.ts`, `bridge/protocol.ts` | 2.0 신규 · 테스트 5 |

테스트: `tests/careos2/*.test.ts` (vitest). 전체 `npm test` 175개 통과 (2026-12-08).

## 2. 데이터 흐름

```
 ┌──────────────────────── ① 부모 기기 (앱·WebView·확장 프로그램) ─────────────────────────┐
 │  채팅 UI ──► 온보딩 4문항(확인 카드) ──► 가족 프로필 볼트(EncryptedField, 기기 메모리에서만 복호화) │
 │      │                                    ▲ restore() — FILL_FIELDS 직전에만                │
 │      │ scrubPII() 를 지난 텍스트만             │                                                │
 │      ▼                                    │                                                │
 │  숨은 WebView ◄── FILL_FIELDS(비밀 칸 차단) ──┘    SHOW_AUTH_SHEET / AUTH_DONE / SUBMIT 확인       │
 │      (본인인증 1회 + 제출 1회는 부모 손)                                                        │
 └──────┬────────────────────────────────────────────────────────────────────────────────┘
        │ 마스킹된 텍스트 · 태그형 프로필(지역코드·개월수·가구·소득구간)
 ┌──────▼──────────────── ② 오케스트레이터 (Functions) ──────────────────────────────────────┐
 │  agent/stateMachine ── eligibility(step1 태그 컷 → step2 LLM 판정, 인용·citation 강제)         │
 │        │                     ▲ 자체 수집 DB(services, facilities)만 조회 — 요청 때 원천 API 호출 없음 │
 │        │                     │                                                            │
 │        │   일 1회 배치: sources/gov24(11쪽 전량) · sources/bokjiro(캐시·100건/일) · ChildCareInfo │
 │        │   월 1회: sources/childcare SHEET                                                  │
 │        │ 세션 쿠키 저장 금지                                                                   │
 └────────┼────────────────────────────────────────────────────────────────────────────────┘
          │ 비식별 이벤트만 (모든 이탈 지점)
 ┌────────▼──────────────── ③ B2G 저장소 (물리 분리) ────────────────────────────────────────┐
 │  b2g/analyticsLogger: zod .strict() → 금지 키 스캔(거부+알람) → B2GSink                       │
 │  { regionCode, serviceId, stage, dropReason, ageGroup, timestampBucket }                    │
 │  집계: 월 × 지역 × 서비스 × 단계 × 사유, k<5 비표시 · 개별 이벤트 90일 후 삭제                     │
 └──────────────────────────────────────────────────────────────────────────────────────────┘
```

## 3. 보안 경계

| 경계 | 무엇이 넘어가나 | 강제 위치 |
|---|---|---|
| 기기 → 서버 | 마스킹된 글, 태그형 프로필. L0(주민번호 뒷자리·인증서/계좌 비밀번호·세션 쿠키)는 안 넘어감 | `security/piiScrubber.scrubPII`, 앱 입력 단계 |
| 서버 → 외부 LLM(Gemini) | 부모 글은 `maskForLlm` 으로 토큰화. 판정 프롬프트는 공개 사업 원문 + 태그만 | `lib/server/agent.ts` `maskForLlm`, `eligibility.buildPrompt` |
| LLM 응답 → 화면·폼 | 실제 값이 섞여 오면 `detectLeak` 로 잡고 복원하지 않음. 판정 인용이 원문에 없으면 `NEEDS_CONFIRMATION` | `piiScrubber.detectLeak`, `eligibility.finalize` |
| Agent ↔ WebView | `FILL_FIELDS` 에 비밀 칸·주민번호 값 금지, 계좌는 끝 4자리만 | `adapters/playbook/bridge/protocol.validateOutgoing` |
| 앱 DB ↔ B2G DB | 식별자 0. 타입·런타임·저장소 3중 차단 | `b2g/analyticsLogger` |
| 저장 | L1(이름·생년월일·주소·소득구간·가구·전화)은 AES-256-GCM, IV 12B 랜덤, 태그 16B 분리, AAD=`테이블.컬럼.레코드ID` | `crypto/vault` |
| 로그·오류 | 같은 스크러버를 지남 | `piiScrubber.safeLog` / `scrubForLog` |

불변 조건(스펙 §1): 마지막 두 터치(본인인증·최종 제출)는 부모. `agent/stateMachine` 이 HITL 두 번 없이 `COMPLETED` 로 못 가게 막고, `adapters/playbook` 이 최종 제출 클릭 단계를 정의 단계에서 거부한다.

## 4. ERD (논리)

```
앱 DB (Firestore 기본 DB)                                       B2G DB (분리: 다른 데이터베이스/계정)
─────────────────────────                                       ─────────────────────────────────
users/{uid}                                                     b2g_events/{autoId}           (90일)
  regionCode(L2)  dongCode(L2)                                    regionCode  serviceId  stage
  name(L1·Enc)  childBirthDate(L1·Enc)  address(L1·Enc)           dropReason  ageGroup  timestampBucket
  incomeBracket(L1·Enc)  household(L1·Enc)  phone(L1·Enc)         receivedAt
  interestServiceIds(L2)                                        b2g_aggregates/{month_region_service}
                                                                  stage × dropReason → count | null(k<5)
agent_sessions/{sessionId}   (L2, 쿠키·L0 없음)
  uid  state(9개 중 하나)  authPassed  submitShown
  manual  manualReason  drop{stage,dropReason}  history[]

services/{source_serviceId}   (공개 원천, 일 1회)                 facilities/{id}  (기존, 일 1회)
  source(GOV24|BOKJIRO_*)  serviceId  name  agency  audience      kind  name  capacity  enrolled
  regionCodes[]  ageMin/MaxMonths  incomeBrackets[]  householdTags[]   vacancy  waitlist[]  hours  …
  target criteria content howToApply  citation{lastModYmd,sourceUrl}
  variants[] (지역 변형)

bokjiro_cache/{key}  { xml, at }      bokjiro_quota/{api_day} { count }
```

## 5. WebView 딥링크 복귀 주의 (§5.4 S1 스파이크 체크리스트)

- **앱 전환 후 복귀**: 카카오·PASS 간편인증은 외부 앱으로 넘어갔다가 돌아온다. iOS 는 `SFSafariViewController`/`ASWebAuthenticationSession` 이 아닌 일반 WKWebView 에서 유니버설 링크·커스텀 스킴(`kakaotalk://`, `passauth://` 등)을 열어야 하고, 돌아올 때 **원래 WebView 인스턴스가 살아 있어야** 세션이 유지된다. 백그라운드에서 WebView 를 해제(메모리 압박)하면 세션이 끊긴다 → 복귀 시 `SESSION_DESTROYED` 로 알리고 수동 분기.
- **쿠키 저장소**: Android `CookieManager`/iOS `WKHTTPCookieStore` 는 앱 프로세스 안에만 둔다. 서버로 쿠키를 보내지 않는다(세션 쿠키 L0). 제출 직후 `removeAllCookies` + 캐시 삭제 → `SESSION_DESTROYED`.
- **팝업·새 창**: 아이사랑은 팝업이 많다. `window.open`·`target=_blank` 를 같은 WebView 의 자식 창으로 받는 설정(`setSupportMultipleWindows`, `createWebViewWith`)이 필요하다.
- **인증 창을 전체 화면으로 덮지 않는다**: 부모가 승인 내용을 보면서 누른다.
- **No-Go**: S1(앱 전환·복귀 후 세션 유지)이 3개 서비스 중 2개 이상 실패하면 WebView 단독 전략을 접고 "브라우저 열기 + 클립보드 초안" 하이브리드 또는 서버 Playwright 폴백으로 바꾼다.
- **현재 상태**: 이 저장소에는 네이티브 앱(Flutter/RN)이 없다. 웹 PWA 와 PC 확장 프로그램(`extension/`, 아이사랑 화면 보내기·다음 버튼 표시)이 있다. 확장 프로그램은 같은 브리지 프로토콜의 '기기 안 실행기'로 쓸 수 있다.

## 6. 운영 전 남은 일

| 항목 | 필요 | 비고 |
|---|---|---|
| 보조금24·복지로 수집 배치 연결 | data.go.kr 키 (`15113968`, `15090532`, `15108347` 활용신청) | 키가 없어 실제 수집은 아직. 모듈·테스트는 fixture 기준 |
| gov24 응답 키 확정 | 첫 수집 결과 | `sources/gov24/fields.ts` 한 곳만 고침 |
| cpmsapi030 | 어린이집정보공개포털 키 (승인심의) | |
| SHEET 형식 확정 | 첫 내려받기 | 페이지가 스크립트로 그려져 형식 미확인 → `SHEET_COLUMNS` |
| B2G 분리 저장소 | Firestore 이름 있는 데이터베이스(예: `b2g`) 또는 별도 프로젝트 + 별도 서비스 계정 | 인프라 생성은 결정 필요 |
| 볼트 마스터 키 | Cloud KMS 키 또는 Secret Manager `CAREOS_VAULT_KEY` + 회전 정책 | |
| 네이티브 앱 + S1 스파이크 | Flutter/RN 중 선택, 실기기 | §5.4 Go/No-Go |
| 법·약관 확인 | C1(주민번호 처리 근거), C2(대리 인증 금지선), C6(사이트별 자동화 금지) | 출시 전 |

## 7. 구현 중 둔 가정 (스펙에 없던 선택)

1. **모듈 위치**: 스펙 §7.1 경로를 저장소 루트에 그대로 만들었다 (`crypto/`, `security/` …). 기존 `lib/server/sources/` 와 별개다.
2. **암호화 API**: Node `crypto` 대신 WebCrypto(`crypto.subtle`)를 썼다 — 기기(브라우저·WebView)와 서버에서 같은 코드가 돈다. WebCrypto 가 붙여 주는 태그를 잘라 따로 저장한다.
3. **Step 1 빈 태그**: 스펙 코드 그대로면 가구·소득 조건이 없는 사업(태그가 빈 사업)이 가구·소득을 고른 부모에게서 모두 빠진다. **서비스 쪽 태그가 비면 '조건 없음'** 으로 보았다.
4. **30건 초과 좁히기**: 지역 > 연령 > 소득 순으로 '명시적으로 맞는' 사업을 앞에 두고 30건으로 자른 뒤, 그래도 구분이 안 되면 질문 1개("어떤 도움이 가장 급하세요?" 4지선다).
5. **k<5**: B2G 이벤트에 사용자 식별자가 없으므로 '셀당 사용자 수' 대신 **셀당 이벤트 수**로 판단한다(같거나 커서 보수적).
6. **보조금24 연령 단위**: `JA0110/JA0111` 을 '세'로 보고 개월로 바꿨다(종료는 ×12+11). 첫 수집 때 확인.
7. **지역 정규화**: 지금 시군구 표는 서울 25개 구뿐이다. 그 밖 지자체 사업은 스펙대로 `regionCodes=[]`(전국 노출) + `regionLabel` 원문 보존. 전국 시군구 표를 넣으면 그대로 확장된다. ⚠ 전국 표 전까지는 타 시도 지역 사업이 서울 부모에게 보일 수 있다.
8. **변형 통합 키**: 이름에서 지역명·괄호를 뺀 문자열이 같으면 같은 사업으로 묶고, 국가(전국) 사업이 있으면 그것을 상위로 둔다.
9. **복지로 지자체 오퍼레이션 이름**: 스펙에 '동일 계열 상세'만 있어 `LcgvWelfarelist`/`LcgvWelfaredetailed` 로 두었다. 첫 호출 때 확인.
10. **Playbook 선택자**: 실화면을 볼 수 없어 6종 모두 진입·인증 감지까지만 정의하고 이후는 MANUAL. 진입 URL 은 아이사랑 등록대기(`?menuno=175`, 실측)만 확인, 나머지는 `verified:false`.
11. **AI 상담 PII 마스킹 범위**: 부모가 쓴 글(user text)만 가리고 도구 결과(공개 시설 주소 등)는 가리지 않는다 — 시설 안내가 깨지지 않게.
