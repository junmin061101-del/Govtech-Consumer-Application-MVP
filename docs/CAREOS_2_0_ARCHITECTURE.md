# CareOS 2.0 아키텍처

기준: `CAREOS_2_0_CLAUDE_SPEC` (2026-12-08 확정안). 이 문서는 그 스펙을 이 저장소(`Govtech-Consumer-Application-MVP`)에 구현한 현재 상태를 적는다.
`(실측)`은 직접 호출·화면으로 확인한 값, `(설계 목표)`는 아직 실측 전 목표다.

## 1. 현재 저장소와 2.0 모듈 위치

| 구분 | 위치 | 상태 |
|---|---|---|
| 앱(웹·PWA) | `app/`, `components/` (Next.js 16 정적 내보내기) | 운영 중 (careos-dev-1103174.web.app) |
| 서버 | `server/api/**/route.ts` → Firebase Functions v2 `api` (asia-northeast3) | 운영 중 |
| 기존 수집 | `lib/server/sources/*` (서울 ChildCareInfo·유치원·지역아동센터·키움센터) | 일 1회 05:00 |
| **crypto/vault** | `crypto/vault/index.ts`, `envelope.ts`(봉투), `kms.ts`(Cloud KMS) · `lib/server/vault.ts` | 2.0 신규 · 테스트 5+5 |
| **security/piiScrubber** | `security/piiScrubber/index.ts` (+ `lib/server/agent.ts` `maskForLlm` 연결) | 2.0 신규 · 테스트 8 · **AI 상담에 적용됨** |
| **b2g/analyticsLogger** | `b2g/analyticsLogger/index.ts` · 별도 프로젝트 저장소 `lib/server/b2g.ts` | 2.0 신규 · 테스트 5+3 |
| **agent/stateMachine** | `agent/stateMachine/index.ts` | 2.0 신규 · 테스트 6 |
| **sources/gov24** | `sources/gov24/{fields,index}.ts` · 전국 시군구 표 `data/regions/sigungu-kr.json` | 2.0 신규 · 테스트 6 (**실응답 표본**) |
| **sources/bokjiro** | `sources/bokjiro/index.ts` | 2.0 신규 · 테스트 6 (**실응답 표본** 중앙·지자체) |
| **수집 배치** | `lib/server/services.ts` → 함수 `servicesSync` (매일 04:30 KST) → Firestore `services` | 2.0 신규 · 테스트 3 |
| **sources/childcare** | `sources/childcare/index.ts` · 서울 어린이집 보강 `enrichWithCpms` (`lib/server/sources/seoulChildcare.ts`) | 2.0 신규 · 테스트 3 |
| **mobile (RN·Expo SDK 58)** | `mobile/` — 공유 코어 3종을 Metro 로 그대로 번들, S1 스파이크 화면 | 2.0 신규 · 타입검사·안드로이드 번들 통과 · 테스트 3 |
| **eligibility** | `eligibility/index.ts` | 2.0 신규 · 테스트 5 |
| **adapters/playbook** | `adapters/playbook/{index,profileKeys}.ts`, `bridge/protocol.ts` | 2.0 신규 · 테스트 5 |

테스트: `tests/careos2/*.test.ts` (vitest). 전체 `npm test` 통과 (2026-12-08, 아래 §8 참고).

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
 │        │   cpmsapi030(운영계정 승인 2026-12-14, 전국 매일)                                 │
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
- **현재 상태**: React Native(Expo SDK 58) 앱 `mobile/` 을 세웠다 (§8.4). S1 스파이크 화면이 있고, 실기기 측정은 아직이다. PC 확장 프로그램(`extension/`)도 같은 브리지 프로토콜의 '기기 안 실행기'로 쓸 수 있다.

## 6. 운영 전 남은 일

| 항목 | 필요 | 비고 |
|---|---|---|
| 보조금24·복지로 수집 | ✅ 키 승인·실호출 확인 (2026-12-08), `servicesSync` 배포 | 첫 정기 실행 04:30 KST → `sync_runs/services` |
| gov24 응답 키 | ✅ 실응답으로 확정 (`fields.ts`, 실측 건수는 §8.1) | |
| cpmsapi030 | 어린이집정보공개포털 운영계정 (2026-12-14~2027-12-14, 일 1,000건) — **전국 어린이집 매일 수집(서울 밖 227회) + 서울 입소대기 보강(25회)** | Secret `CHILDCARE_CPMS_KEY` (index.ts 연결됨 — 배포 전 `functions:secrets:set` 필수). 키 없으면 월 1회 CSV |
| B2G 분리 저장소 | ✅ 코드 / ⏳ 인프라: `scripts/infra/careos-2.sh` 의 프로젝트 생성·IAM | 실행 후 `B2G_PROJECT_ID` |
| 볼트 KEK | ✅ 코드 / ⏳ 인프라: 같은 스크립트의 KMS 키링·키·키 단위 IAM | 실행 후 `CAREOS_KMS_KEY` |
| 네이티브 앱 + S1 스파이크 | ✅ RN(Expo) 세팅 / ⏳ 실기기: `cd mobile && npx expo run:android` (개발 빌드) | §5.4 Go/No-Go |
| **🔒 필수 보안 과제 SEC-01 (출시 전 차단 조건)** | 함수 전용 서비스 계정 분리 + 최소 권한 | 현재 함수 3종(`api`·`dailySync`·`servicesSync`)이 기본 compute SA(`1017614215629-compute@`)로 돌고, 이 SA 는 앱 프로젝트 **Editor**. 개발 환경에서는 유지(2026-12-08 결정), 출시 전 §9.4 절차로 교체 |
| 법·약관 확인 | C1(주민번호 처리 근거), C2(대리 인증 금지선), C6(사이트별 자동화 금지) | 출시 전 |

## 7. 구현 중 둔 가정 (스펙에 없던 선택)

1. **모듈 위치**: 스펙 §7.1 경로를 저장소 루트에 그대로 만들었다 (`crypto/`, `security/` …). 기존 `lib/server/sources/` 와 별개다.
2. **암호화 API**: Node `crypto` 대신 WebCrypto(`crypto.subtle`)를 썼다 — 기기(브라우저·WebView)와 서버에서 같은 코드가 돈다. WebCrypto 가 붙여 주는 태그를 잘라 따로 저장한다.
3. **Step 1 빈 태그**: 스펙 코드 그대로면 가구·소득 조건이 없는 사업(태그가 빈 사업)이 가구·소득을 고른 부모에게서 모두 빠진다. **서비스 쪽 태그가 비면 '조건 없음'** 으로 보았다.
4. **30건 초과 좁히기**: 지역 > 연령 > 소득 순으로 '명시적으로 맞는' 사업을 앞에 두고 30건으로 자른 뒤, 그래도 구분이 안 되면 질문 1개("어떤 도움이 가장 급하세요?" 4지선다).
5. **k<5**: B2G 이벤트에 사용자 식별자가 없으므로 '셀당 사용자 수' 대신 **셀당 이벤트 수**로 판단한다(같거나 커서 보수적).
6. **보조금24 연령 단위**: `JA0110/JA0111` 을 '세'로 보고 개월로 바꿨다(종료는 ×12+11). 첫 수집 때 확인.
7. **지역 정규화**: 전국 시군구 표(`data/regions/sigungu-kr.json`, 269개: 시군구 256 + 구가 있는 시, `scripts/build-sigungu.mjs` 로 생성)로 바꿨다. 시도 단위 → 그 시도 전 코드, 구가 있는 시 → 시+구 코드, 재단·교육청 이름 속 시군구도 찾는다. 실데이터 미해결 2건만 `regionCodes=[]` + `regionLabel`.
8. **변형 통합 키**: 이름에서 지역명·괄호를 뺀 문자열이 같으면 같은 사업으로 묶고, 국가(전국) 사업이 있으면 그것을 상위로 둔다.
9. **복지로 지자체 오퍼레이션 이름**: `LcgvWelfarelist`/`LcgvWelfaredetailed` — 실호출로 확인 (2026-12-08).
10. **Playbook 선택자**: 실화면을 볼 수 없어 6종 모두 진입·인증 감지까지만 정의하고 이후는 MANUAL. 진입 URL 은 아이사랑 등록대기(`?menuno=175`, 실측)만 확인, 나머지는 `verified:false`.
11. **AI 상담 PII 마스킹 범위**: 부모가 쓴 글(user text)만 가리고 도구 결과(공개 시설 주소 등)는 가리지 않는다 — 시설 안내가 깨지지 않게.

## 8. 2026-12-08 결정 반영

### 8.1 공공데이터 실수집 (data.go.kr 키: Secret Manager `DATA_GO_KR_SERVICE_KEY`)

| 원천 | 실측 | 처리 |
|---|---|---|
| 보조금24 serviceList | 전체 10,892 · 보육·교육 1,502 · 임신·출산 913 · 보호·돌봄 635 (= 3,050) | perPage 1000 × 11쪽, 상세·지원조건 합침 |
| 보조금24 형식 | 사용자구분 `\|\|` 구분 · 지원조건 `"Y"`/null · 연령 '세' · 수정일시 `YYYYMMDDhhmmss` | `fields.ts` 에 키 고정 |
| 복지로 중앙 | 배열이 코드가 아니라 **이름**으로 옴 · 목록에 수정일 없음(최초 등록일) | 상세는 7일마다. 받는 주제: 영유아·보육, 영유아·교육(유아학비), 임신·출산 |
| 복지로 지자체 | `ctpvNm`·`sggNm`·`aplyMtdNm`, 상세는 `wlfareInfo*`·`sprtTrgtCn`·`aplyMtdCn` | 시도·시군구 → 지역 코드 |
| 새 시도 | 전남광주통합특별시(코드 앞 12) | 옛 이름(광주광역시·전라남도) 별칭 |

`servicesSync`(04:30, 540초): 해시가 바뀐 문서만 쓰고, 원천을 빠짐없이 받은 날만 사라진 사업을 지운다. 복지로 상세는 새로 생기거나 바뀐 것만, 하루 중앙 80·지자체 800건 안에서 6개씩 동시에 부른다. 실패하면 직전 스냅샷 유지.

### 8.2 볼트 키 — Cloud KMS 봉투 암호화

```
Cloud KMS KEK  projects/careos-dev-1103174/locations/asia-northeast3/keyRings/careos-vault/cryptoKeys/dek-kek
  (90일 자동 회전 · 함수 SA 에 그 키 하나만 cryptoKeyEncrypterDecrypter · 키 바이트는 KMS 밖으로 안 나옴)
   └─ DEK (사용자 1명 = 1개, AES-256)  Firestore vault_keys/users:<uid> = { kek, wdek(KMS 암호문), createdAt }
        AAD = "dek.users:<uid>"  → 감싼 키를 다른 사용자 문서로 옮기면 KMS 가 거절
        └─ 컬럼 암호문 (AES-256-GCM, AAD = 테이블.컬럼.레코드ID)
```

- 회전: KMS 새 버전이 encrypt, 옛 버전 암호문도 decrypt → 데이터 재암호화 불필요. 키 교체는 `vault.rewrap()` (감싼 DEK 만).
- 탈퇴: `vault_keys/users:<uid>` 삭제 = crypto-shredding (`withdraw` 에 연결됨). 백업에 남은 암호문도 못 푼다.
- 인증: 함수 메타데이터 서버 토큰. 키 파일 없음. 추가 패키지 없이 KMS REST v1.
- 운영에서 `CAREOS_KMS_KEY` 가 없으면 볼트를 열지 않는다(로컬 키 `CAREOS_VAULT_KEY` 는 에뮬레이터 전용).
- 기기(RN)는 같은 `envelope.ts` 에 기기 KEK(키체인·키스토어)를 `KeyWrapper` 로 끼운다.

### 8.3 B2G — 별도 GCP/Firebase 프로젝트

```
앱 프로젝트 careos-dev-1103174           B2G 프로젝트 careos-b2g-dev (B2G_PROJECT_ID)
 users·contacts·agent_logs·vault_keys   b2g_events/{autoId}      90일 TTL(expireAt) + purgeOld
 함수 SA ── roles/datastore.user ──────►  b2g_aggregates/{월_지역_서비스_단계_사유}  k<5 숨김
            (반대 방향 권한 없음)           보안 규칙: 클라이언트 전면 거부
```

- 코드: `lib/server/b2g.ts` — 이름이 다른 Admin 앱(`b2g`)으로 B2G 프로젝트에만 붙는다. `B2G_PROJECT_ID` 가 없거나 앱 프로젝트와 같으면 **열지 않는다**(앱 DB 로 대신 쓰는 경로 없음).
- `logB2G()`: zod `.strict()` + 금지 키 → 거부해도 사용자 흐름은 막지 않음. `b2gDaily()`: dailySync 에서 90일 삭제 + 최근 3개월 집계 게시.
- 인프라: `scripts/infra/careos-2.sh` (프로젝트 생성·결제 연결·Firestore·TTL·IAM). 되돌리기 어려운 작업이라 사람이 실행한다.

### 8.4 네이티브 앱 — React Native (Expo SDK 58) `mobile/`

- 공유 코어: `@careos/crypto/*`·`@careos/security/*`·`@careos/bridge/*` 를 `metro.config.js` 가 저장소 루트의 원본으로 연결(복사 없음). 공유 파일이 부르는 패키지(zod)는 앱 `node_modules` 에서 찾는다.
- WebCrypto: `react-native-quick-crypto` 의 `install()` 을 `_layout.tsx` 맨 앞에서 → `crypto/vault` 그대로 동작. 네이티브 모듈이라 **Expo Go 가 아니라 개발 빌드**(`expo-dev-client`, `npx expo run:android`)가 필요하다.
- 첫 화면: 공유 코어 자체 점검(볼트 GCM·AAD 교차 거부, 봉투 암호화, PII 스크러버, 브리지 비밀 칸 차단).
- S1 스파이크(`src/app/spike/[site].tsx`): 복지로·정부24·아이사랑을 WebView 로 열고
  ① `intent://`·앱 스킴(카카오·PASS·네이버·토스 인증서)을 `classifyNavigation` 으로 바꿔 OS 로 넘김(없으면 대체 주소 → 마켓),
  ② `AppState` 로 복귀 감지, ③ 세션 확인 스크립트(로그인 표시 여부·쿠키 개수만, 값은 안 읽음) → 기록(경로까지만, 쿼리 제거) 내보내기.
  자동 로그인·입력·제출 없음. iOS `LSApplicationQueriesSchemes` 에 인증 앱 스킴 등록.
- 검증: `tsc --noEmit` 통과, `expo export --platform android` 번들 통과(공유 코어 포함 확인). 실기기 측정은 남음 → §5.4 Go/No-Go 판단.

### 8.5 어린이집 — 전국 (2026-12-09 정정: 앱은 전국용)

- 서울: 열린데이터 ChildCareInfo (매일, 시설코드·반 정보) + cpmsapi030 으로 입소대기 등 보강.
- 서울 밖: cpmsapi030 시군구별 매일 (`lib/server/sources/childcareCpms.ts`, 시설 ID = 공식 시설코드). 2026-12-14 확인 2만 722곳.
  - 지역 코드 예외: 용인·천안·포항은 시 코드, 제주·서귀포는 49xxx, 여주는 41730으로 부른다.
  - 대구 군위·당진·계룡·증평은 API 결과가 없어 CSV 자료를 유지한다.
  - CSV → API 첫 전환 때 CSV ID(해시)에 걸린 리뷰·빈자리 알림·신청 작업을 시설코드로 옮기고, 받은 시군구의 CSV 자료를 정리한다 (`migrateFacilityIds`).
- (키가 없을 때·API 결과 없는 4개 지역) 어린이집정보공개포털 기본정보 SHEET (`data/childcare_YYYYMMDD_compressed.zip`, 월 1회) → `childcare-sheet` 소스 (§12).

## 9. 인프라 구성 (2026-12-08 적용)

### 9.1 스크립트

| 파일 | 하는 일 |
|---|---|
| `scripts/infra/careos-2.sh check` | 읽기 전용 점검: gcloud·firebase 로그인, 앱 프로젝트 결제·역할, 함수 실행 SA, KMS·B2G 존재 여부, 결제 계정별 연결 수 |
| `scripts/infra/careos-2.sh plan` | check + 생성 계획 출력 (아무것도 만들지 않음) |
| `scripts/infra/careos-2.sh apply` | plan 출력 → `yes` 입력 시 생성. 이미 있는 리소스는 건너뛴다(다시 실행해도 안전) |
| `scripts/infra/verify-careos-2.sh` | 검증: KMS 회전·키 IAM·암복호화·AAD 거부, B2G 결제·위치·IAM·반대 방향 권한 없음·TTL·규칙·무인증 거부·가상 이벤트 쓰기/읽기/삭제, 예산, 기존 서비스 응답 |

변수: `BILLING_ACCOUNT`(필수, apply·plan), `B2G_PROJECT_ID`(기본 `careos-b2g-dev-1103174`), `BUDGET_KRW`(기본 30000).
gcloud 는 Codespace 의 `~/google-cloud-sdk`(PATH: `~/.bashrc`, `~/.local/bin` 링크). 인증은 사람이 `gcloud auth login --no-launch-browser`.

### 9.2 만든 리소스와 상태

| 리소스 | 값 | 상태 |
|---|---|---|
| KMS 키링 | `careos-vault` (asia-northeast3, 앱 프로젝트) | ✅ 생성 · 삭제 불가 |
| KMS 키 | `dek-kek` ENCRYPT_DECRYPT · SOFTWARE · 회전 90일(다음 2027-03-08) | ✅ |
| 키 IAM | `1017614215629-compute@developer.gserviceaccount.com` → `roles/cloudkms.cryptoKeyEncrypterDecrypter` (이 키 하나) | ✅ |
| 함수 환경변수 | `CAREOS_KMS_KEY` = 위 키 리소스 이름 (`functions/.env.careos-dev-1103174`, 비밀 아님) | ✅ 재배포 |
| 결제 예산 | `CareOS 월 예산` 30,000원/월, 결제 계정 `017FBD-…`(Firebase 결제) 전체, 실제 50/90/100% + 예측 100% → 결제 관리자 메일. 알림만, 사용 중단 없음 | ✅ |
| B2G 프로젝트 | `careos-b2g-dev-1103174` | ⏳ **미생성**: 계정 프로젝트 생성 한도 초과(활성 6개). `B2G_PROJECT_ID` 는 주석 상태 → 코드상 B2G 적재는 멈춤(앱 DB 로 대체 쓰기 없음) |

### 9.3 검증 결과 (가상 데이터만)

| 항목 | 결과 |
|---|---|
| 함수 SA → KMS (운영 `dailySync` 실행) | `vault: { ok: true, kek: "kms", aadSwapRejected: true }` — 시스템 전용 DEK `vault_keys/system:healthcheck` 를 KMS 로 감싸 저장, 가상 문자열 왕복 |
| KMS REST (사람 계정) | encrypt/decrypt 왕복 일치, 다른 AAD → 400 |
| 결제 예산 | 있음 |
| 기존 서비스 | `/`, `/community/`, `/me/`, `/api/regions/locate` 200 · 전체 테스트 203 통과 |
| B2G DB 권한·규칙·TTL | ⏳ 프로젝트 생성 후 `verify-careos-2.sh` 재실행 |

매일 `dailySync` 가 같은 KMS 점검을 돌리고 로그(`dailySync {… vault …}`)에 남긴다. 두 번째 실행부터는 KMS decrypt 경로를 탄다.

### 9.4 SEC-01: 함수 전용 서비스 계정 분리 (출시 전 필수)

지금은 기본 compute SA(앱 프로젝트 Editor)를 그대로 쓴다(개발 환경 한정 결정). 출시 전에:

1. 전용 SA 생성: `careos-fn@careos-dev-1103174.iam.gserviceaccount.com`
2. 필요한 역할만 부여 (프로젝트 수준)
   - `roles/datastore.user` (Firestore), `roles/secretmanager.secretAccessor` (사용하는 비밀값에만, 비밀 단위 IAM 권장)
   - `roles/aiplatform.user` (Gemini/Vertex), `roles/firebaseauth.admin` (탈퇴·계정 관리), `roles/logging.logWriter`
   - KMS: `dek-kek` 키 단위 `cryptoKeyEncrypterDecrypter` / B2G 프로젝트 `roles/datastore.user`
3. `functions/src/index.ts` 의 `setGlobalOptions` 에 `serviceAccount: "careos-fn@…"` → 재배포
4. 기본 compute SA 에서 위 키·B2G 바인딩 제거, Editor 역할 축소 검토 (다른 서비스가 쓰는지 확인 후)
5. `verify-careos-2.sh` 와 운영 스모크 재실행, 결과를 이 절에 기록

## 10. 혜택 탭 (`/benefits`, 2026-12-08)

5탭 구조(지도 → **혜택** → AI 상담 → 커뮤니티 → 내 정보) 중 혜택 탭. AI 에이전트 실행 화면은 아직 만들지 않았고, 버튼은 핸드오프 주소(`/agent?targetType=benefit&targetId=…&action=apply|check`)로만 연결해 둔다.

| 구성 | 내용 |
|---|---|
| 입력 | 회원 프로필(아이 개월 수·관심 동네 → 시군구) + **선택 정보**: 사는 시군구, 임신 여부, 가구 상황(맞벌이·한부모·다자녀·장애·다문화·북한이탈·기초생활/차상위·보훈, '해당 없음'), 소득 구간(기준 중위소득) |
| 저장 | `benefit_profiles/{uid}` = 볼트 암호문만(KMS 봉투, AAD `benefit_profiles.profile.<uid>`). 지우기 버튼·탈퇴 시 삭제 + DEK 파기 |
| 데이터 | `servicesSync` → `services` → 영유아 가정 관련만 추린 색인 `services_index`(400건씩, 실측 2,296건). API 는 색인을 10분 캐시 |
| 판정 | 지역(전국·우리 시군구·지역 변형) → 연령(개월) → 학령기(초등) → 임신·출산 → 가구 → 이름에 드러난 대상 가구 → 소득. 답하지 않은 조건이 걸리면 **확인 필요**, 답했는데 안 맞으면 제외, 위탁·보호 아동 등 특수 대상은 늘 확인 필요 |
| 원천 해석 | 보조금24 지원조건은 '해당 대상' 표시: 소득 5구간 전부 = 조건 없음, 특수 가구 유형 4개 이상 = 보편 사업(근로자·구직자 표시는 제한 아님) |
| 정렬·중복 | 신청 가능 > 아이 관련 이름 > 혜택성 이름 > 우리 동네 > 신규, 견학·행사 뒤로. 원천이 달라도 같은 사업은 하나(보조금24 우선) |
| 신규 | 원천 등록일 60일 이내, 또는 첫 수집 다음 날 이후 처음 본 사업(30일) |
| 화면 | 상단 요약(신청 가능·확인 필요·신규 혜택) · 필터(전체·신청 가능·확인 필요·신규) · 카드별 `[AI로 신청하기]`/`[AI로 자격 확인하기]`·자세히(지원대상·선정기준·지원내용·신청방법·원문 링크·"최종 자격은 담당 기관 판정") |
| API | `GET /api/benefits`, `GET /api/benefits/:id`, `GET·PUT·DELETE /api/me/benefit-profile` (회원만) |

운영 검증(가상 계정, 끝나고 탈퇴로 정리): 30개월·동작구 → 92건(신청 가능 52 · 확인 필요 40). 맞벌이·소득 101~200%·임신 아님 입력 후 신청 가능 56 · 확인 필요 3, 부모급여·아동수당·보육료·가정양육수당·아이돌봄 유지. 저장값은 암호문만 확인.
남은 한계: 원문 산문 조건(예: 맞벌이 증빙, 소득 산정 방식)은 아직 판단하지 않는다 → AI 자격 확인(Step 2, Gemini) 연결 때 처리.

**에이전트 완성 후 핸드오프 동작 (2026-12-08 결정, 아직 미구현)**: 지도·혜택의 `[AI로 신청하기]`/`[AI로 자격 확인하기]`를 누르면 AI 상담 화면으로 바로 이동해 빈 채팅 대신 "〈대상 이름〉에 대해 대화하기"로 시작한다. 첫 메시지에서 그 대상(혜택·시설)을 맥락으로 잡고, 부모가 필요한 도움(신청·자격 확인·서류 등)을 말하게 한다.

## 11. 보안 점검 (2026-12-08)

| 항목 | 결과 |
|---|---|
| Firestore 규칙 | 기본 거부. 배포본 = 저장소 파일. 새 컬렉션(benefit_profiles·vault_keys·services_index·sync_runs 등)은 클라이언트 접근 불가 |
| API 인증 | 회원 전용 경로 모두 `requireMember`/`requireLogin`. 공개 경로(config·regions·facilities·locate)는 호출 제한. 개발 로그인·수동 일일작업은 운영에서 404 (실측). 위조 토큰 401 |
| 호출 제한 | 혜택 목록·상세 60회/분, 선택 정보 저장 20회/분 추가 |
| 비밀값 | Secret Manager. 배포 환경에서 비밀값이 없으면 대체값 없이 실패. `.env*.local`·`scripts-secret.sh` 는 git 무시 |
| 로그 | 인증번호·알림 본문 로그는 로컬/테스트에서만. B2G 오류는 이름만 |
| 개인정보 | 혜택 선택 정보는 KMS 봉투 암호문만, 탈퇴 시 삭제 + DEK 파기. AI 로 보내기 전 이름·전화 가림 |
| 의존성 | `npm audit fix` + nodemailer 10 으로 critical 0. 남은 것: firebase 웹 SDK 의 gRPC 계열 high 4건(상위 수정 대기, 브라우저 전송 경로 아님), moderate 2건 |
| 헤더 | CSP·HSTS(preload)·X-Frame-Options DENY·nosniff·Referrer-Policy·Permissions-Policy |

**남은 보안 과제 (결정 필요)**
1. SEC-01 함수 전용 서비스 계정 (기본 compute·App Engine SA 가 Editor) — 출시 전 필수.
2. ✅ 안 쓰는 비밀값 `ANTHROPIC_API_KEY`·`KAKAO_CLIENT_SECRET` 비활성화 (2026-12-08).
3. GitHub Actions 배포 계정의 사용자 관리 키(2026-11-10 생성) → 키 없는 Workload Identity Federation 으로 교체.
   - ✅ 풀 `github` / 공급자 `github-oidc`(careos-dev-1103174, 대시보드 저장소만 허용), 배포 계정에 그 저장소만 `workloadIdentityUser`
   - ✅ 대시보드 PR #5: 두 배포 설정을 키 없는 방식으로, 저장소 변수 등록, PR 미리보기 배포로 검증 성공
   - ✅ PR #5 병합, main 배포·데이터 자동 갱신 키 없이 성공, Secret 삭제·배포 계정 사용자 키 0개 (2026-12-08)
4. App Check 강제(`APP_CHECK_ENFORCE`) — reCAPTCHA Enterprise 키 등록 후.
5. ✅ Firestore 삭제 보호 켬 (2026-12-08). PITR(시점 복구)은 저장 비용이 있어 출시 전 결정.
6. CSP `script-src 'unsafe-inline'` (Next 정적 내보내기 인라인 스크립트) — nonce/hash 방식 검토.

## 12. 전국 확장 (2026-12-09, 1·2단계)

### 12.1 전국 어린이집 (서울 밖)
| 항목 | 내용 |
|---|---|
| 원천 | 어린이집정보공개포털 SHEET, 기준 2026-11-30. 전국 25,538행(23열). 비서울 파일 = 전국 − 서울(행 단위 동일) → 전국 파일만 쓴다 |
| 서울 행 | 쓰지 않는다. 기존 DB 와 이름·주소로 3,867/3,870(99.9%) 일치하고 기존 DB 가 더 새롭다(매일) |
| 시설 ID | 원천 코드 없음 → `cc<시군구>_<sha1(이름|도로명 주소 핵심부)>` (같은 시설은 매달 같은 ID, 실측 충돌 0) |
| 시군구 | 원천 표기 → 코드: 22곳(2,805행) 띄어쓰기·세종·김해시장유출장소·마산시(구) 보정, 실패 0 |
| 좌표 | 뒤바뀐 1건 보정, 한국 밖·없음 6건 + 원천 자리표시 좌표(서울시청 37.56647,126.977963) 183건·시도 불일치 → 카카오 주소 검색으로 다시 찾기(결과 `geocodes` 캐시) |
| 행정동 | 좌표로 찾고, 단순화한 경계 밖(해안·섬)이면 원천 시군구 안 가장 가까운 동 |
| 수집 | `dailySync` 에 소스로 붙임. 원본 zip 은 함수 배포본에 들어간다(`functions/build.mjs`). 같은 원본(기준일·파일 해시·변환 버전)이면 건너뜀 |
| 안전장치 | 머리글·열 수 검사, 지난번보다 10% 넘게 줄면 멈춤(쓰기·지우기 없음), 전국 파일 전체를 받았을 때만 사라진 시설 삭제(이 원천 것만) |
| 화면 | 시설 상세에 보육실·놀이터·CCTV·통학차량·인가일, "월 1회 자료·반/입소대기 없음" 안내 |
| 갱신 | 새 달 zip 을 `data/` 에 넣고 `node scripts/run-ts.mjs scripts/childcare-sheet.ts <CSV> --asOf=YYYY-MM-DD` 로 미리보기 → 배포하면 다음 수집 때 반영 |

### 12.2 전국 지역 (회원·커뮤니티·알림·현재 위치·AI 상담)
- 행정동: 서울 `seoul-emd.json`(기존 코드 그대로) + 서울 밖 `emd-nonseoul.json` (vuski/admdongkor ver20261001, `scripts/build-emd.mjs`, Douglas–Peucker 약 50m·소수 4자리, 3,132개 동, 3.8MB, 서버 전용).
- 좌표 → 행정동: 0.05° 격자 색인. 실측 21,157곳 변환 0.1초.
- 화면 지역 목록(`/api/regions`): 경계 없이 이름·코드·중심점만, 16개 시도·256개 시군구·3,559개 동.
- 지역 선택: 시·도 → 시·군·구 → 행정동. 가입·관심 지역·커뮤니티·빈자리 알림이 전국 동 코드를 받는다.
- AI 상담: 전국 부모 대상 안내, 동네 찾기는 서울 밖이면 시도 이름을 붙여 구분, 현재 위치는 국내 범위면 사용.

### 12.3 Firestore 비용
- **바뀐 시설만 쓰기**(모든 시설 원천): 원천별 목록표 `facility_manifests/<원천>`(+`_<n>` 4,000건씩)에 {ID: [해시, 빈자리, 시군구]}. 매일 읽기 = 목록표 몇 개, 쓰기 = 바뀐 시설만. 서울도 매일 전체(약 5천 건) 다시 쓰던 것을 바뀐 것만으로.
- 전국 첫 적재 쓰기 약 2.1만 건(1회). 이후 같은 원본이면 0, 새 달에는 바뀐 시설만.
- 지도 조회: 화면 범위를 0.02° 격자로 맞추고 `Cache-Control: public, s-maxage=1800` → 같은 격자는 Hosting CDN 에서 응답(Firestore 읽기 없음). 공개 데이터라 토큰 없이 호출(App Check 예외, IP 호출 제한 유지).

### 12.4 적재·검증 결과 (2026-12-09, 운영)
| 항목 | 결과 |
|---|---|
| 첫 적재 | 서울 밖 어린이집 21,144곳 쓰기 (좌표 바로잡음 232곳, 주소로도 못 찾아 제외 13곳). 전체 시설 26,367곳 |
| 두 번째 수집 | 모든 원천 쓰기 0건 (서울 3,919곳 변화 없음, 전국 SHEET 는 같은 원본이라 건너뜀) |
| 지도 | 수원 화면 169곳, 같은 격자 두 번째 요청 `x-cache: HIT` |
| 지역 목록 | 16개 시도·256개 시군구·3,559개 동, gzip 66KB(원래 400KB), CDN 캐시 |
| 현재 위치 | 부산시청 → 연제구, 제주시청 → 제주시, 노량진 → 동작구 |
| 서울 밖 회원(가상 계정) | 가입(수원 동네)·내 정보·혜택(경기도 사업 포함)·동네 커뮤니티 글쓰기·목록·빈자리 알림 모두 정상, 탈퇴로 정리 |
