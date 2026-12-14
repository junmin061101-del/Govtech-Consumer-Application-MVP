# CareOS 모바일 앱 — 기존 기능 전수 목록 (2026-12-10)

> **기준**: 운영 중인 CareOS 웹 (`app/`·`components/`·`lib/`, 서버 API 34개). 모바일 앱은 이 기능을 **세부 기능 단위까지 누락 없이** 구현한다.
> - 화면·디자인은 현재 웹 기준을 따르고 임의로 재설계하지 않는다.
> - 완료 판단은 테스트 개수가 아니라 실제 앱에서 동작하는지다.
>
> **표기**
> - 방식: **N** 네이티브 화면 · **N+W** 네이티브 화면 안에 웹 기술 컴포넌트(예: 카카오 JS 지도) · **B** 앱 안 브라우저로 웹 페이지 열기 (문서·관리자) · **—** 모바일 해당 없음
> - 단계: F0~F7 (`MOBILE_APP_SPEC.md` §6)
> - 상태: ⬜ 미착수 · 🟡 진행 · ✅ 앱에서 동작 확인 · 🔒 승인·외부 조건 필요
>
> F0 확인 (2026-12-12): Android 에뮬레이터(API 36 ATD)에서 앱 실행 → 개발용 로그인(Firebase 에뮬레이터) → `/api/me` → 가입 가드 → 5탭 → 내 정보 프로필 · 기기 자체 점검(볼트·봉투 암호화·개인정보 가림·브리지·Agent 실행기) 통과 · Agent Browser 합성 화면 본인인증 단계 감지.
>
> F1 확인 (2026-12-13): 새 계정 개발 로그인 → 회원가입(약관·아이 만 3세·동작구 상도1동) → 가입 뒤 토큰을 새로 받아 바로 5탭 → 내 정보에 새 프로필 · 로그아웃 → 계정 찾기(재설정 메일 발송·아이디 찾기 탭) · 이메일·비밀번호 로그인.
> F2-1 확인 (2026-12-13): 지도 탭에 카카오 지도(JS 키·웹 도메인) → 관심 동(회현동) 반경 도보 10분 시설 5곳 핀·목록 · 핀 누르면 시트 77% + 상세 표, 지도는 시트 위 영역에 맞춰 선택 시설을 가운데로 · 닫기 38% · 손잡이 끌어 92%·22% · '지도에서 위치 찍기' → 그 위치 반경으로 새 영역 조회·재검색.
> F2-2·3 확인 (2026-12-13): 조건 바(만 3세 → '조건이 바뀌었어요' → 검색 8곳) · 장소 검색('coex' → 코엑스 반경 3곳) · 내 위치(Google API 에뮬레이터 careos-g, 권한·정확도 허용 → 상도1동 13곳, 끄기로 관심 동 복귀) · 상세(빈자리·요청 시간대·정보 표·신청 단계·링크) · 빈자리 알림 등록 · 비교 2곳(★ 표) · 리뷰 별점 5·태그 등록(닉네임 가림·실시간 반영).
> F3 확인 (2026-12-14): 에뮬레이터 전용 가상 혜택 6건(scripts/seed-emulator-benefits.ts) → 지도 홈 '우리 가족 맞춤 혜택' 요약 · 혜택 탭 요약(신청 가능 2·확인 필요 4) · 한 번에 답하기 '예' → 확인 필요 3 · 자세히(자격 조건 ✓·원문·신청) · 가족 상황 저장(맞벌이·101~200%) → 확인 필요 2 · 'AI로 신청하기' → AI 상담 탭. 에뮬레이터에 로컬 볼트 키가 없어 저장이 막히던 것을 scripts/emulator-secrets.mjs 가 functions/.env.local 에 만들도록 보완.
>
> 웹 출처는 화면 파일을 적었다. 서버 API는 모두 그대로 쓴다 (Bearer 토큰).

## 0. 공통 기반
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| C-01 | 하단 5탭 (지도·혜택·AI 상담·커뮤니티·내 정보) | `BottomNav.tsx` | N (expo-router 탭) | F0 | ✅ 에뮬레이터 (5탭·웹과 같은 이름·아이콘) |
| C-02 | 화면 머리(뒤로·제목), 하단 시트(끌어 올리기·높이 조절) | `PageShell.tsx`, `Sheet.tsx`, 지도 시트 | N | F0/F2 | 🟡 화면 바탕·카드만 (머리·시트는 F2) |
| C-03 | 로그인 상태·프로필·기능 플래그 불러오기 (`/api/me`), 가입 전·로그인 전 화면 막기 | `AuthProvider.tsx`, `lib/guard.ts` | N (같은 규칙 공유) | F0 | ✅ 에뮬레이터 (/api/me·가입 가드: 가입 전 → 회원가입, 로그인 유지) |
| C-04 | API 호출 (토큰·오류 문구·코드·상태) | `lib/ui.ts api()`, `lib/firebase.ts authFetch` | N (공유 규칙) | F0 | ✅ 에뮬레이터 (lib/apiCore 공유) |
| C-05 | 기능 플래그 (matching·vacancy·community·agent·ai) | `lib/flags.ts`, 서버 Remote Config | N | F0 | 🟡 코드 (플래그 끈 상태 기기 확인 전) |
| C-06 | 이용 통계 이벤트 (수요 이벤트 `/api/events`, Analytics) | `lib/logEvent.ts`, `lib/events.ts` | N (Analytics는 앱 SDK, 광고 신호 끔 유지) | F0/F7 | ⬜ |
| C-07 | 디자인 토큰 (emerald·stone, 모서리 20, 그림자, 글꼴·숫자 글꼴), 아이콘 | `globals.css`, `lib/ui.ts`, `icons.tsx` | N (NativeWind 토큰 + 같은 아이콘 SVG) | F0 | 🟡 토큰·공통 조각 (아이콘은 탭만) |
| C-08 | 지역 목록 (시·도 → 시·군·구 → 행정동, 전국 3,132동) | `lib/regions.ts`, `RegionPicker.tsx`, `/api/regions` | N | F1 | ✅ 에뮬레이터 |
| C-09 | 현재 위치 (권한·오류 안내) | `useCurrentLocation.ts`, `/api/regions/locate` | N (expo-location) | F2 | ✅ expo-location, 보통 정확도 10초 → GPS 15초, 좌표 저장 안 함 (Google Play 서비스 필요 — 에뮬레이터는 careos-g) |
| C-10 | App Check (웹 reCAPTCHA) | `lib/firebase.ts` | N (Play Integrity·App Attest) | F7 | 🔒 |
| C-11 | 딥링크 (재설정 메일·공유 링크 → 앱 화면) | — (웹 주소) | N (유니버설·앱 링크) | F7 | ⬜ |

## 1. 계정 (로그인·가입)
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| A-01 | 이메일·비밀번호 로그인 / 계정 만들기 | `app/login` | N (Firebase Auth, 같은 계정) | F1 | ✅ 에뮬레이터 (이메일 로그인 → 가입 전이면 회원가입) |
| A-02 | 가입: 약관·개인정보·만 14세·알림·AI 대화 수집(선택) 동의 | `app/signup` | N | F1 | ✅ 에뮬레이터 (전체 동의·필수/선택·약관 링크는 앱 안 브라우저) |
| A-03 | 가입: 아이 연령 (개월·만 나이, 여러 명) | `ChildAgesInput.tsx` | N | F1 | ✅ 에뮬레이터 (개월/만 나이 선택) |
| A-04 | 가입: 관심 지역 1~2개 (행정동) | `RegionPicker.tsx` | N | F1 | ✅ 에뮬레이터 (시·도·시·군·구 선택 + 동 칩, 웹과 같은 표시) |
| A-05 | 가입: 휴대폰 인증(선택, 알림톡용) | `PhoneVerify.tsx`, `/api/phone/*` | N | F1 | 🟡 화면 (개발 인증번호 흐름 기기 확인 전) · 운영 문자 🔒 |
| A-06 | 계정 찾기: 아이디(인증 번호) · 비밀번호 재설정 메일(Firebase noreply) | `app/find-account`, `account/flows.tsx` | N (재설정 링크는 웹 처리 → 앱 복귀) | F1 | ✅ 에뮬레이터 (재설정 메일·아이디 찾기 화면) · 아이디 찾기 운영 🔒 |
| A-07 | 개발용 로그인 (에뮬레이터 전용) | `app/login DevLogin` | N (개발 빌드만) | F0 | ✅ 에뮬레이터 |

## 2. 지도 (`/`)
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| M-01 | 카카오 지도 표시, 이동·확대·축소, 화면 영역 시설만 조회 (0.02° 격자, CDN 캐시) | `KakaoMap.tsx`, `app/page.tsx`, `/api/facilities` | **결정: 네이티브 SDK 우선 / JS 지도(N+W) 비교** | F2 | 🟡 JS 지도(WebView)로 동작 · 네이티브 SDK 는 ARM 기기에서만 실행 → 실기기 비교 대기 (명세 §3.5.1) |
| M-02 | 시설 마커·선택 강조·다수 마커 (클러스터) | `KakaoMap.tsx` | 같음 | F2 | 🟡 핀·선택 강조 ✅ · 클러스터 미정 |
| M-03 | 유치원·지역아동센터 등 카카오 장소 검색 보강 (가까이 볼 때만) | `lib/extras.ts`, `lib/kakao.ts` | N (카카오 로컬 REST) | F2 | ✅ 지도 WebView 안 카카오 검색 + 공유 lib/kakaoPlaces |
| M-04 | 조건: 아이 나이(만 0~8세) · 요일·시간대 · 이동 범위(도보 분) · 시설 종류(여러 개) | `FilterBar.tsx` | N | F2 | ✅ |
| M-05 | 기준 위치: 관심 지역 · 내 위치 · 장소 검색(역·건물) · 지도에서 찍기 · 초록 원 범위 | `FilterBar.tsx`, `app/page.tsx` | N | F2 | ✅ |
| M-06 | 조건 바뀜 안내 → 검색 · 조건 창 접기 | `FilterBar.tsx` | N | F2 | ✅ |
| M-07 | 결과 목록 (끌어 올리는 시트, 높이 단계) · 일치 배지 · 정보 없음 표시 | `ResultPanel.tsx`, `lib/filter.ts`, `lib/status.ts` | N | F2 | ✅ |
| M-08 | 결과 없음 → 범위 넓혀 다시 찾기(단계별) · 두 시설 이어 맡기기(조합) | `lib/widen.ts`, `lib/combos.ts`, `ResultPanel.tsx` | N | F2 | 🟡 넓히기·조합 화면 ✅ (에뮬레이터는 결과 있는 경우만 확인) |
| M-09 | 시설 상세: 정보·정원·현원·빈자리(추정)·운영·연락·홈페이지 | `ResultPanel.tsx FacilityDetail`, `lib/facilityFacts.ts` | N | F2 | ✅ |
| M-10 | 시설 상세: 신청 방법 안내(아이사랑 절차·준비 서류) | `lib/applyGuide.ts`, `lib/isarang.ts` | N | F2 | ✅ 단계·서류(lib/facilityFacts applySteps 공유) |
| M-11 | 시설 상세: 리뷰(별점·글, 내 리뷰) · 블로그 후기 · 후기 링크 | `Reviews.tsx`, `BlogPosts.tsx`, `lib/reviewLinks.ts`, `/api/reviews/blog` | N (리뷰는 Firestore 직접 → 같은 규칙) | F2 | ✅ 리뷰 Firestore(같은 규칙) · 블로그 · 후기 링크 |
| M-12 | 시설 비교 (최대 개수, 담기·비우기·비교 시트) | `CompareSheet.tsx`, `lib/facilityFacts.ts` | N | F2 | ✅ |
| M-13 | 빈자리 알림 받기 (시설·조건, 알림 받을 동) | `AlertSheet.tsx`, `/api/alerts` | N | F2 | ✅ |
| M-14 | 'AI와 함께 신청하기' → AI 상담 핸드오프 (대상 정보) | `agentHref` | N | F2/F4 | 🟡 AI 상담 탭으로 대상 전달 · 받는 화면은 F4 |
| M-15 | 지도 홈 '우리 가족 맞춤 혜택' 요약 | `HomeBenefits.tsx` | N | F3 | ✅ |
| M-16 | 검색·넓히기·결과 없음 수요 이벤트 | `lib/events.ts`, `/api/events` | N | F2 | ✅ |

## 3. 혜택 (`/benefits`)
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| B-01 | 상단 요약 (신청 가능·확인 필요·신규) → 필터 | `app/benefits` | N | F3 | ✅ |
| B-02 | 판정에 쓴 정보 (지역·아이 나이) + 선택 정보 입력 시트 (사는 시군구·임신·가구 상황·소득) | `ProfileSheet`, `/api/me/benefit-profile` | N | F3 | ✅ |
| B-03 | 한 번에 답하기 (어린이집 이용·고용보험·아이 국적, 헤더 전달·세션만, 저장 안 함) | `OnceQuestions`, `lib/benefits.ts` | N (앱 메모리) | F3 | ✅ |
| B-04 | 필터 탭 (전체·신청 가능·확인 필요·신규·맞지 않음) · 더 보기 | `app/benefits` | N | F3 | ✅ |
| B-05 | 혜택 행: 상태 배지·기관·범위·출처·요약·확인할 것·확인 필요 원인·맞지 않는 조건 · 'AI로 신청/자격 확인' · 자세히 | `BenefitRow` | N | F3 | ✅ |
| B-06 | 상세 시트: 자격 2단계(조건별 충족·불충족·확인 필요, 근거·질문)·준비 서류·신청 경로·원문 출처·기준일 | `DetailSheet`, `EligibilityCard` | N | F3 | ✅ |

## 4. AI 상담 (`/agent`)
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| G-01 | 대화 (질문 하나 = turnId, 도구 단계 반복, 기록은 이 기기에만) | `AgentChat.tsx`, `/api/agent` | N | F4 | ⬜ |
| G-02 | 핸드오프 대상 ('〈대상〉에 대해 대화하기', 대상 지우기) | `AgentChat.tsx` | N | F4 | ⬜ |
| G-03 | 첫 화면 안내·예시 질문 | `AgentChat.tsx` | N | F4 | ⬜ |
| G-04 | 음성 입력 (받아쓰기, 이어 듣기, 미리 쓴 글 유지) | `useSpeechInput.ts` | **N (네이티브 음성 인식)** | F4 | ⬜ |
| G-05 | 사진·파일 첨부 (대화당 3개) | `AgentChat.tsx`, `lib/capture.ts` | N (사진 선택·카메라) | F4 | ⬜ |
| G-06 | 도구 사용 표시·카드: 시설 결과·후기 링크 버튼·메일 카드·아이사랑 안내 카드 | `AgentChat.tsx`, `IsarangGuideCard.tsx` | N | F4 | ⬜ |
| G-07 | 메일 보내기: Gmail(로그인 창) · 네이버(앱 비밀번호) · 메일 앱(mailto) | `EmailCompose.tsx`, `lib/gmail.ts`, `/api/mail/naver` | N (Gmail은 시스템 인증 세션) | F4 | ⬜ |
| G-08 | 45초 초과 대응 (짧은 답 재시도·'다시 시도'·지연 안내) | `AgentChat.tsx` | N (같은 규칙) | F4 | ⬜ |
| G-09 | 내 신청 패널: 단계·할 일·공식 링크·진행 버튼(제출 결과 모름·제출 안 함·신청현황·그만두기) | `TaskPanel.tsx`, `/api/agent/tasks*` | N | F4 | ⬜ |
| G-10 | 준비 체크리스트 (8단계, 원문/일반 구분) | `PlanList`, `/plan` | N | F4 | ⬜ |
| G-11 | 신청서 채울 정보 1회 입력 (기기 메모리) | `FamilyOnce` | N | F4 | ⬜ |
| G-12 | **Agent Browser** (공식 사이트 + Agent 패널, 미리보기·승인 입력·다음·서류·검토·제출 감지·접수 확인·복구) | — (PC는 확장 프로그램) | N + 공식 사이트 WebView | F4/F6 | 🟡 합성 환경 (M0~M2) · 에뮬레이터에서 본인인증 단계 감지 확인 · 실제 사이트는 다른 방법으로 대체 예정(보류) |
| G-13 | 아이사랑 화면 정보 첨부 · 버튼 표시 (PC 확장 프로그램 연동) | `AgentChat.tsx`, `point_on_isarang` | — (모바일은 Agent Browser가 대신) | — | — |
| G-14 | 떠 있는 작은 상담 창 (PC Document PiP) | `FloatingAgent.tsx` | — (모바일은 Agent Browser 패널) | — | — |

## 5. 커뮤니티 (`/community`)
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| K-01 | 동네 선택·글 목록 (분류·최신) | `app/community`, `/api/community/posts` | N | F5 | ⬜ |
| K-02 | 글쓰기 (분류·제목·내용, 필요한 돌봄 시간·나이 → 수요 통계) · 개인정보 차단 안내 | `app/community` | N | F5 | ⬜ |
| K-03 | 링크·연락처 글 검토 대기 (나에게만 보임) | `lib/moderation.ts` | N | F5 | ⬜ |
| K-04 | 글 보기·공감·신고·내 글 삭제 | `/api/community/posts/[id]`, `/like` | N | F5 | ⬜ |
| K-05 | 댓글·답글·삭제(답글 있으면 자리만)·신고 | `/api/community/posts/[id]/comments`, `/comments/[id]` | N | F5 | ⬜ |
| K-06 | 관리자 게시판 검토 | `app/admin/community` | B (관리자 웹) | F5 | ⬜ |

## 6. 내 정보 (`/me`)
| ID | 기능 | 웹 출처 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| P-01 | 프로필 카드: 프로필 사진(작게 줄임)·닉네임 바꾸기·아이·관심 지역 | `me/ProfileCard.tsx`, `/api/me` | N | F5 | ⬜ |
| P-02 | 아이·관심 지역·알림 설정 (휴대폰 번호·알림톡 동의) | `app/me/profile`, `me/sections.tsx` | N | F5 | ⬜ |
| P-03 | 빈자리 알림 목록·삭제·연장 | `app/me/alerts`, `/api/alerts/[id]` | N | F5 | ⬜ |
| P-04 | 알림함 (읽음·원탭 응답 버튼) | `app/me/inbox`, `/api/notifications*` | N | F5 | ⬜ |
| P-05 | 약관·동의 (AI 대화 수집 동의 끄기 등) | `app/me/consents` | N | F5 | ⬜ |
| P-06 | 계정·비밀번호 (로그인 이메일 변경·비밀번호 변경, noreply 링크) | `app/me/account` | N | F5 | ⬜ |
| P-07 | 로그아웃 · 탈퇴 (즉시 삭제) | `me/sections.tsx`, `DELETE /api/me` | N (+ 기기 토큰·저장소 삭제) | F5 | ⬜ |
| P-08 | 이용약관·개인정보 처리방침 | `app/terms`, `app/privacy` | B | F5 | ⬜ |
| P-09 | PC 확장 프로그램 안내 | `app/extension` | — (PC 전용, 앱에서는 숨김) | — | — |

## 7. 알림 (모바일에서 확장)
| ID | 기능 | 현재 | 방식 | 단계 | 상태 |
|---|---|---|---|---|---|
| N-01 | 앱 알림함 (현재 채널 `inapp`) | 운영 | N | F5 | ⬜ |
| N-02 | **푸시** (빈자리·빈자리 후속·알림 만료 + 혜택 신청 기한·신청 진행 상태·커뮤니티 댓글) | 서버 채널 `push` 자리만 있음 | FCM/APNs | F5 | ⬜ · 운영 발송 🔒 |
| N-03 | 기기 토큰 등록·사용자별 설정·수신 동의·중복 방지·로그아웃/탈퇴 시 토큰 삭제 | 없음 | 서버 + 앱 | F5 | ⬜ |
| N-04 | 알림톡 | 사업자 미정 (503) | 서버 | — | 🔒 |

## 8. 모바일 앱에서만 생기는 것
| ID | 기능 | 단계 |
|---|---|---|
| X-01 | 기기 권한 (위치·카메라·사진·마이크·알림) 요청·거절 안내 | F2~F5 |
| X-02 | 앱 복귀·백그라운드 처리 (Agent Browser 작업 이어가기) | F4/F6 |
| X-03 | 앱 버전·업데이트 안내, 오류 수집 | F7 |
| X-04 | 오프라인·느린 네트워크 안내 | F7 |

## 9. 모바일 앱이 건드리지 않는 것 (회귀 금지)
- PC·모바일 웹 (`app/`) 전체 화면과 PC 확장 프로그램: 그대로 운영한다.
- 서버 API 34개, 수집 작업(dailySync·servicesSync), 탈퇴 정리(onUserDeleted): 하위 호환 변경만 허용.
- **구청 대시보드** (`Govtech-Idea-MVP`): 같은 Firestore의 agentInsights·agentSummaries·agentLogs·decisions·waitlists를 읽는다. 앱 상담도 같은 서버(`/api/agent` → `recordTurn`)를 거치므로 통계가 그대로 쌓인다.
