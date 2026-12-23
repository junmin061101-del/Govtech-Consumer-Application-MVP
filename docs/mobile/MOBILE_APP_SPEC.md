# CareOS 모바일 앱 개발 명세서·로드맵 (2026-12-10 확정)

> **최상위 목표**: CareOS 전체 Android·iOS 앱 완성. AI Agent(Agent Browser 포함)는 앱의 핵심 기능 중 하나다.
> - 웹앱을 WebView로 감싼 것은 최종 앱으로 보지 않는다.
> - 완료 판단 기준은 기존 전체 기능 구현(`FEATURE_INVENTORY.md`), 실제 앱 실행, 사용자 경험, 운영 안정성이다. 테스트 개수가 아니다.

## 1. 확정 결정 (2026-12-10)
| # | 항목 | 결정 |
|---|---|---|
| 1 | 방식 | **C. React Native 우선 하이브리드**. 핵심 화면은 모두 네이티브로 만든다. 문서·관리자 화면만 앱 안 브라우저로 연다 |
| 2 | 지도 | 카카오 JS 지도와 카카오 네이티브 SDK를 짧게 비교한다 (이동·확대·다수 마커·클러스터·현재 위치·하단 시트 연동·메모리). 충분하면 **네이티브 SDK 우선**. 비교에 시간을 과하게 쓰지 않는다 |
| 3 | 푸시 | 도입한다. 대상: 빈자리·혜택 신청 기한·신청 진행·커뮤니티·기존 알림. 사용자별 설정·수신 동의·중복 방지·로그아웃·탈퇴 시 토큰 삭제를 포함한다. **운영 발송 활성화와 처리방침 변경은 별도 승인** |
| 4 | 빌드 | Android SDK·에뮬레이터 로컬 환경을 먼저 만들고, 초기부터 실제 앱 실행으로 검증한다. iOS는 EAS 조건만 검토한다. **EAS 업로드·계정 연결·인증서·비용은 별도 승인** |
| 5 | 공유 코드 | **기존 위치에서 re-export**. Monorepo 전환·저장소 개편은 하지 않는다 |

## 2. 원칙
- 현재 웹 UI·디자인을 기준으로 하고, 임의로 재설계하지 않는다. 웹과 같은 문구·순서·상태·빈 화면·오류 안내를 쓴다.
- 기존 자산을 최대한 재사용한다: Firebase Authentication·계정·서버 API 34개·Firestore·업무 로직·디자인 자산·Agent 엔진(M0~M2).
- PC·모바일 웹, PC 확장 프로그램, 구청 대시보드가 퇴화하면 안 된다. 서버 변경은 하위 호환만 한다.
- 실제 정부 사이트 연동은 기관 허락과 법률 검토 이후에 켠다 (`MOBILE_AGENT_TECH_REVIEW.md` §7·§8).
- 승인 없이 계속 진행할 것: 내부 개발 F0~F7. 승인이 필요한 것: 중요한 아키텍처 변경, 외부 비용, 운영 배포, 개인정보 처리 변경, 외부 계정·업로드.

## 3. 아키텍처
```
            Firebase Auth(같은 계정) · Firestore · Functions API 34개   ← 웹·앱 공용, 그대로
                                   ▲ Authorization: Bearer <ID 토큰>
        ┌──────────────────────────┴──────────────────────────┐
  웹 (Next.js, app/ · components/)                    모바일 앱 (Expo RN, mobile/)
  DOM 화면 · Tailwind · Firebase 웹 SDK                네이티브 화면 · NativeWind · Firebase JS SDK(기기 저장소 유지)
        │                                                     │
        └───────────── 공유 (한 벌, 기존 위치에서 re-export) ───┘
   lib/ 순수 모듈(필터·조합·넓히기·연령·지역·혜택 타입·프로필·시설 정보·상태·정규화·문구 등)
   lib/familyFields · eligibility 결과 타입 · 디자인 토큰
   agent/stateMachine · agent/browserHost(실행기·세션·동기화) · extension/(엔진·어댑터 → 주입 묶음)
   crypto/vault · security/piiScrubber · adapters/playbook/bridge
```

### 3.1 공유 코드 방식 (re-export)
- 공유할 순수 모듈은 **지금 위치에 그대로** 둔다. 웹 import는 바꾸지 않는다.
- 모바일은 Metro 별칭(`@careos/*`)으로 같은 파일을 번들한다. 지금 쓰는 crypto·security·bridge·agent-host와 같은 방식이다.
- 모바일 전용 진입점 `mobile/src/shared/*.ts`가 필요한 것만 다시 내보낸다(re-export). 화면 코드는 이 진입점만 import한다.
- 공유 대상 모듈은 DOM·Next.js·Firebase 웹 SDK에 의존하지 않아야 한다. 시험(`tests/careos2/sharedPurity.test.ts`)으로 막는다.
- 섞여 있는 파일은 순수 부분만 같은 위치의 작은 파일로 나누고, 원래 파일은 그것을 다시 내보낸다. 웹 동작은 변화가 없다. 예: `lib/benefits.ts`의 sessionStorage 부분, `lib/ui.ts`의 api 규칙.

### 3.2 인증·API
- Firebase JS SDK `initializeAuth` + React Native 기기 저장소 지속을 쓴다. 웹과 같은 프로젝트·같은 이메일 계정이다.
- API 클라이언트는 웹 `api()` 규칙을 공유한다: Bearer 토큰, `error`·`code` 오류, 409·504 처리.
- 기준 주소는 환경별로 둔다: 개발은 에뮬레이터 또는 로컬 서버, 운영은 Hosting 주소.
- App Check: 웹은 reCAPTCHA를 쓴다. 앱은 Play Integrity·App Attest를 쓰며 F7에서 적용한다 (적용 시 운영 설정 변경 승인).

### 3.3 Agent — 2026-12-14 방향 변경 (Agent 2.0 코파일럿)
- 초기 출시는 자동 입력·자동 클릭이 아니라 **부모가 공식 신청 사이트에서 직접 신청하면서 기존 AI 상담의 도움을 실시간으로 받는 구조**다.
  허용된 사이트만 상담 안 WebView(위: 공식 사이트, 아래: 기존 상담 UI)로 보이고, 나머지는 공식 브라우저로 연다.
- 자동 DOM 접근·화면 수집·자동 입력·자동 클릭·자동 로그인은 허용 확인 전까지 꺼 둔다. M0~M2 Agent Browser·엔진·어댑터·승인 구조·상태 머신은 **지우지 않고 유지**한다.
- 앱 개발 순서: Agent 2.0 과 무관한 앱 작업(F4 기존 상담 이식·F5·F7 일부)을 먼저 끝내고, 상세 가이드라인을 받은 뒤 Agent 2.0 을 시작한다.
- 이번 F4 앱 상담은 기존 AI 상담 그대로다 (대화·대상 넘김·카드·음성·첨부·내 신청·체크리스트). '내 신청'의 공식 사이트 버튼은 외부 브라우저로 연다.
  신청서 채울 정보 입력(G-11)·Agent Browser 연결(G-12)은 Agent 2.0 범위로 옮겼다.
- 실제 사이트 자동화 조건(어댑터 `fill.verified`·서버 `ADAPTER_READY`·사이트 수준 L3/L4)은 그대로이며 모두 꺼져 있다.

### 3.4 푸시 알림 (F5 구현, 2026-12-14)
- 서버 `notify()`의 `push` 채널 = FCM(`lib/server/push.ts`). 알림은 늘 알림함(inapp)에 남고, 알림톡 동의·인증이면 알림톡이 먼저, 아니면 푸시를 시도한다.
- 기기 토큰: `push_tokens/<토큰 해시>` {uid, token, platform, updated_at} — 같은 기기는 문서 하나, 다른 계정으로 로그인하면 그 계정으로 옮긴다. 무효 토큰은 발송 때 지운다.
- 사용자별 설정: `push_prefs/<uid>` {enabled, kinds}. 종류(`lib/pushKinds.ts`): 빈자리(후속 포함) · 알림 만료 · 커뮤니티 댓글 · 서비스 안내. 기본은 꺼짐 — 앱 '내 정보 > 앱 알림'에서 켤 때 알림 권한을 묻는다.
- 같은 사건은 기기에서 합친다(`tag`/collapse key). 커뮤니티 댓글 알림은 같은 글에 6시간 안 한 번, 댓글 내용은 넣지 않는다.
- 로그아웃하면 앱이 그 기기 토큰을 지우고(`DELETE /api/me/push`), 탈퇴하면 서버가 토큰·설정을 모두 지운다 (보존 전수 목록 반영).
- **발송 스위치 `PUSH_SEND=on` 일 때만 보낸다 (기본 꺼짐).** 운영 발송 활성화와 개인정보 처리방침 개정(기기 토큰 항목)은 별도 승인.
  - 꺼져 있는 동안은 기기 토큰도 받지 않는다. 앱은 '준비 중'으로 보이고 알림 권한을 묻지 않는다 (`GET /api/me/push` 의 `available`, 등록은 503).
  - FCM 이 앱을 켤 때 스스로 토큰을 만드는 것도 껐다 (`mobile/plugins/fcm-manual-init.js`). 사용자가 '앱 알림'을 켤 때만 만든다.
- Firebase 에 Android 앱 `kr.careos.app` 을 등록했다 (2026-12-23 사용자 승인, 앱 ID `1:1017614215629:android:fe2a2033548e1af2fdfc84`).
  - `google-services.json` 은 커밋하지 않는다 (공개 저장소). `scripts/android-phone-build.sh` 가 내려받고, 없으면 푸시만 빠진 채로 빌드된다 (`mobile/app.config.js`).
  - iOS 는 APNs 키가 필요하다 (Apple Developer 계정 → EAS 승인과 같이).
- 혜택 신청 기한·신청 진행 상태 알림은 Agent 2.0(신청 이력·후속 일정)에서 같은 채널로 붙인다.

### 3.5 지도 결정 방법 (F2 앞, 1~2일 한도)
- 같은 화면(전국 시설 일부, 마커 500개 이상)에서 ① 카카오 JS 지도(WebView 컴포넌트)와 ② 카카오 네이티브 SDK를 비교한다.
- 비교 항목: 이동·확대 프레임 체감, 마커 표시 시간, 클러스터, 현재 위치, 하단 시트 끌기와의 제스처 충돌, 메모리.
- 네이티브 SDK가 충분하면 채택한다. RN 연동 모듈 품질·키 발급 조건도 기록한다.

#### 3.5.1 중간 결과 (2026-12-13)
| 항목 | ① JS 지도 (WebView, `mobile/src/components/KakaoMapView.tsx`) | ② 네이티브 SDK (`@react-native-kakao/map` 3.2.0, Kakao Maps SDK Android 2.15.2 / iOS 2.12.19) |
|---|---|---|
| 상태 | **동작 중** (F2-1~3, 에뮬레이터 확인) | 키 발급 완료(네이티브 앱 키·디버그 키 해시 등록), 아직 미연동 |
| 핀 모양 | 웹과 같은 HTML 핀(빈자리 숫자·선택 이름) 그대로 | 이미지+글자 라벨 스타일로 다시 만들어야 함 |
| 클러스터 | 없음 (웹과 같음) | 모듈에 없음 → 직접 구현 |
| 장소 검색·다함께돌봄 보강 | JS SDK services 로 웹과 같은 호출 | 별도로 카카오 로컬 REST(REST 키 필요) |
| 키 | 웹 JavaScript 키 + 웹 도메인 | 네이티브 앱 키 + 패키지·키 해시 (출시 키 해시 추가 필요) |
| 확인 환경 | x86_64 에뮬레이터에서 동작 | **Android 지도 실행은 ARM 기기·ARM 에뮬레이터만** (모듈 안내) → 이 개발 컨테이너(x86_64 KVM)에서는 확인 불가, 실제 휴대폰 필요 |
| 기타 | 이동·확대는 WebView 위 제스처, 시트 끌기와 충돌 없음 | 새 아키텍처 필요(현재 사용 중), Expo 개발 빌드 필요 |

판단: 지금은 ①로 F2 를 마무리한다 (동작·웹과 같은 모양·검색 재사용). ②는 같은 속성(props)의 `KakaoNativeMapView` 로 바꿔 끼울 수 있게 두고,
실제 Android 휴대폰(ARM)에서 프레임·마커 500개·메모리를 재서 ①보다 확실히 나으면 바꾼다 — 휴대폰 확인은 사용자 기기 설치가 필요하다.

## 4. 기술 스택
| 영역 | 선택 |
|---|---|
| 앱 | Expo SDK 58 · React Native 0.88 · React 19 · expo-router(탭·스택) · 개발 빌드(expo-dev-client) |
| 스타일 | 디자인 토큰 모듈(`mobile/src/lib/theme.ts`, 웹 stone·emerald·모서리·그림자 값)과 공통 조각(`mobile/src/ui`)으로 시작. NativeWind는 Expo 58·RN 0.88 호환(Tailwind v3·Reanimated 필요)을 F2에서 짧게 확인한 뒤 도입 여부를 정한다 |
| 인증 | Firebase JS SDK + 기기 저장소 지속 |
| 위치·사진·카메라·알림 | expo-location · expo-image-picker · expo-notifications(+FCM) |
| 음성 | 네이티브 음성 인식 모듈 (Android·iOS) |
| 지도 | §3.5 결정 |
| Agent | react-native-webview + 주입 묶음 · agent/browserHost |
| 암호 | react-native-quick-crypto (WebCrypto) — 이미 동작 |
| 시험 | vitest(공유 로직·서버) · Playwright(웹·Agent 엔진) · **Maestro(에뮬레이터 앱 E2E)** |
| 빌드 | 로컬: JDK 21 · Android SDK 37 · NDK 27 · 에뮬레이터 API 36 (`scripts/android-dev-setup.sh`) · iOS: EAS (승인 후) |

## 5. 개발 환경
- Android: `bash scripts/android-dev-setup.sh`(한 번) → `bash scripts/android-build.sh`(APK) → `bash scripts/android-run.sh`.
  - 실행 스크립트는 Firebase 에뮬레이터, Android 에뮬레이터, Metro, 합성 사이트를 띄우고 앱을 연다.
  - 에뮬레이터 이미지는 Google 서비스가 없는 ATD(API 36)다. google_apis 이미지는 2코어 컨테이너에서 시스템 감시자에 죽었다.
  - 이 이미지의 WebView는 개발용 빌드라 자체 포인터 검사에 걸리면 앱째 멈춘다(`Detected dangling raw_ptr`). 시험 전에 검사를 끈다:
    `adb shell "echo '_ --disable-features=PartitionAllocDanglingPtr,PartitionAllocUnretainedDanglingPtr' > /data/local/tmp/webview-command-line"`
  - ATD 는 화면 그리기를 꺼 두어 캡처가 검게 나온다. `scripts/android-ui.py shot` 이 켜고 찍는다 (글자 위치만 보지 말고 실제 화면으로 확인한다).
  - 휴대폰용 APK 는 `bash scripts/android-phone-build.sh`(운영 연결) → `dist/careos-1.0.0.apk`. 끝나면 권한·백업·서버 주소를 스스로 검사한다.
  - 앱 설정값은 `process.env.EXPO_PUBLIC_이름` 으로 직접 읽는다. 변수에 담아 읽으면(`const env = process.env`) 배포용 빌드에서 값이 비어 개발용 서버에 붙는다.
  - Android 는 키보드가 떠도 창을 줄이지 않는다(edge-to-edge). 화면은 루트의 `KeyboardAvoidingView` 가 올리고, 따로 뜨는 `Sheet` 는 스스로 처리한다. 화면마다 또 넣지 않는다.
  - 빌드는 메모리 부족을 막으려 병렬·메모리를 낮춘다 (필요하면 4GB 스왑).
  - 큰 파일은 `/tmp/careos-android`에 둔다 (컨테이너를 새로 만들면 다시 설치).
  - 2코어·7GB 개발 컨테이너라 에뮬레이터가 느릴 수 있다. KVM 가속을 쓴다.
- iOS: 로컬 맥이 없다. EAS Build 무료 플랜은 월 30회 저우선 빌드다 (iOS 비중 제한 있음, 실패한 빌드는 제외, 초과 과금 없음).
  - 시뮬레이터 빌드에는 Expo 계정이 필요하다.
  - 기기·TestFlight 배포에는 Apple Developer Program(연 99달러)과 인증서가 필요하다.
  - **계정 연결·프로젝트 업로드·인증서 등록·비용은 승인 후** 진행한다.

## 6. 로드맵 (단계별 완료 기준)
| 단계 | 범위 (FEATURE_INVENTORY ID) | 완료 기준 (실제 앱에서) |
|---|---|---|
| **F0 기반** ✅ (12-12, 에뮬레이터 확인) | C-01~C-07, A-07 · 공유 코드 re-export · Android 로컬 환경 · 5탭 골격 · API·인증 클라이언트 · 디자인 토큰 · CI(타입·단위·번들) | 에뮬레이터에서 앱 실행 · 개발용 로그인 → `/api/me` 프로필 표시 · 5탭 이동 · 웹 시험 전부 통과 |
| **F1 계정** ✅ (12-13, 에뮬레이터 확인) | A-01~A-06, C-08 | 웹과 같은 계정으로 앱 로그인·가입·재설정 · 가입 정보가 웹에도 보임 |
| **F2 지도** ✅ (12-13) | 지도 결정 + M-01~M-14, M-16, C-09 | 시설 조회·필터·목록·상세·비교·알림 등록이 웹과 같은 결과 · 성능 측정치 |
| **F3 혜택** ✅ (12-14) | B-01~B-06, M-15 | 같은 계정에서 웹과 같은 판정 |
| **F4 AI 상담·내 신청** | G-01~G-10 (G-11·G-12 는 Agent 2.0 으로) | 상담 대화·카드·메일·음성·첨부 · 내 신청·체크리스트 |
| **F5 커뮤니티·내 정보·알림** | K-01~K-06, P-01~P-08, N-01~N-03 | 게시판·프로필·알림함·탈퇴 · 푸시 토큰 등록·설정 (발송은 개발용만) |
| ~~F6 Agent 네이티브~~ → **Agent 2.0** | 공식 사이트 WebView + 기존 AI 상담 분할 화면·신청 이력·후속 일정 (가이드라인 받은 뒤, docs/agent) | Agent 2.0 명세 기준 |
| **F7 출시 준비** | C-10, C-11, X-03, X-04 · 개인정보 고지·데이터 보안 양식 · 내부 테스트 배포 | 스토어 사전 점검표 · (승인 후) 내부 테스트 배포 |
| 병행 | 공식 사이트 WebView 호환성 실기기 점검(사용자 휴대폰) · 실제 사이트 자동화는 기관 허락·법률 검토 후 | 외부 일정 |

**전체 완료**: `FEATURE_INVENTORY.md`의 모든 '모바일 해당' 항목이 ✅ (실제 앱에서 동작 확인)이고, 웹·대시보드 회귀가 없어야 한다.

## 7. 승인이 필요한 항목 (모아 두기)
- 운영 배포 (서버 변경 포함)
- 푸시 운영 발송 활성화 · 개인정보 처리방침 개정 (기기 토큰·푸시 항목)
- EAS 계정 연결·프로젝트 업로드·iOS 인증서·Apple Developer Program 비용
- 카카오 네이티브 SDK 앱 키 발급 (카카오 개발자 콘솔 앱 등록)
- App Check 운영 적용
- 스토어 등록·심사 제출
- 실제 정부 사이트 자동화 (기관 허락·법률 검토)

## 8. 관련 문서
- `docs/mobile/FEATURE_INVENTORY.md`: 기능 전수 목록·진행 상태
- `docs/agent/MOBILE_AGENT_TECH_REVIEW.md`: Agent Browser 기술 검토·M0~M2 결과 (이 명세 기준으로 갱신)
- `docs/agent/AGENT_2_0_OVERVIEW.md`: Agent 2.0 전체 정리
- `docs/agent/RETENTION_AUDIT.md`: 보존·삭제 (푸시 토큰 추가 예정)
