# P0 보고 — 최신 코드 기준 정합성 (2026-12-09)

기준: `CAREOS_2_0_AGENT_IMPLEMENTATION_ROADMAP.md`(최신 우선) + `CAREOS_2_0_COST_OPTIMIZATION_FINAL.md` + 사용자 결정(부모 직접 인증·제출, 8단계, L1~L4, 아이사랑 PC 확장 L4 우선).
P0 은 조사·문서만. 코드·배포·데이터는 바꾸지 않았다.

## 1. 저장소·배포

| 항목 | 값 |
|---|---|
| 작업 브랜치 | `feat/reviews` @ `79d118e` (origin 과 같음, 작업 트리 깨끗 — 로컬 전용 `scripts-secret.sh` 제외) |
| `main` | `8be4d73` (PR #4 병합 시점). `feat/reviews` 가 그 뒤 수십 커밋 앞섬 → **운영(dev) 배포는 feat/reviews 기준** |
| 배포 | 2026-12-09 13:17~13:25 KST — Hosting live 13:25, Functions api 13:25 · dailySync·servicesSync 13:17 · onUserDeleted 13:18. `79d118e` 와 같은 코드 |
| 구청 대시보드 | 별도 저장소, PR #5(키 없는 배포) 병합 완료 |

## 2. 현황 (근거 파일)

| 기능 | 상태 | 근거 |
|---|---|---|
| 5탭 UI·혜택 탭 | ✅ 구현·배포 | `components/BottomNav.tsx`, `app/benefits/page.tsx` |
| 전국 시설 26,367곳·바뀐 것만 쓰기·지도 CDN | ✅ | `lib/server/facilities.ts`(목록표), `lib/server/sources/childcareSheet.ts`, `server/api/facilities/route.ts` |
| 전국 행정동·지역 선택 | ✅ | `lib/server/regions.ts`, `data/regions/emd-nonseoul.json`, `components/RegionPicker.tsx` |
| 혜택 1차 판정 + 선택 정보 KMS 암호화 | ✅ (미확인 조건은 '확인 필요') | `lib/server/benefits.ts`, `lib/server/vault.ts` |
| 정책 색인 | ✅ `services_index` 6조각·10분 캐시 | `lib/server/benefits.ts` |
| KMS·예산 알림(3만 원)·삭제 보호·키 없는 배포 | ✅ | `docs/CAREOS_2_0_ARCHITECTURE.md` §9·§11 |
| AI 상담 | ✅ gemini-3.8-flash, SYSTEM 3,353자, 도구 10, 출력 2,048, 8스텝 | `lib/server/agent.ts`, `components/AgentChat.tsx` |
| 비용 통제 | 🔶 사용자당 10분 60·하루 400 **요청**만. 전역 상한·중복 방지·사용량 기록 없음 | `server/api/agent/route.ts`, `lib/server/http.ts` `rateLimit` |
| Spend Cap | ❌ 미설정 (승인 필요) | — |
| 상태 머신 | 🔶 라이브러리만(IDLE…DROPPED 9개), **저장 데이터 없음**, 호출부 없음 | `agent/stateMachine/index.ts` |
| Playbook | 🔶 6종 진입·인증 감지 정의만. 아이사랑 입소대기 진입 URL 만 검증 | `adapters/playbook/index.ts` |
| 브리지 프로토콜 | 🔶 메시지 검증·비밀 칸 차단 | `adapters/playbook/bridge/protocol.ts` |
| PC 확장 프로그램 0.1 | 🔶 **L2**: 아이사랑 화면 요약 보내기(값 없음·마스킹)·다음 버튼 테두리. 입력·클릭·제출 없음 | `extension/*` (manifest v3, activeTab, childcare.go.kr) |
| 모바일 | 🔶 S1 스파이크 화면, 실기기 미검증 | `mobile/` |
| 9개 실행 도구 계약 | ❌ 미구현 | — |
| 신청 작업 저장·API | ❌ 없음 | — |
| 공식 접수 확인·복구 | ❌ 없음 | — |
| B2G | ⏸ 코드 있음, `B2G_PROJECT_ID` 없음 → 꺼짐(앱 DB 대체 없음). 프로젝트 한도 상향 대기 | `lib/server/b2g.ts` |
| 가족 상세 정보(아이 이름·생년월일·주소·연락처) | ❌ **저장하지 않음** — 프로필은 아이 개월 수·관심 동네뿐 | `lib/profile.ts` |

## 3. 명세 충돌과 정리

| 충돌 | 결정 |
|---|---|
| 상태 이름(기존 9개 ↔ 목표 8단계) | 목표 8단계 + 종료·예외 5개로 **재정의** (`docs/agent/STATE_MACHINE.md`). 저장 데이터가 없어 이전 작업 불필요 |
| `submit_application` 서버 제출 ↔ 부모 직접 제출 | 계약 이름은 유지하되 **의미를 "제출 준비 완료 확인 + 부모 제출 관찰"** 로. 승인 토큰은 검토 digest 확인용, 대리 제출 권한 없음 |
| 서버 Playwright 필수 ↔ Client-first | PC 확장 우선. Worker 는 P5 조건부 |
| 하루 20 '턴' 단위 | 질문(turn)·HTTP 요청·모델 호출을 따로 센다 (§4) |
| C0 전면 원장 ↔ 최소 안전장치 | P1 은 단일 예산 문서 + 원자적 예약/정산 + 사용량 기록 + 중복 방지 + 킬스위치 |
| B2G `dropReason` 한 줄 ↔ 이탈 원인 구분 | `dropCategory`(VOLUNTARY / INELIGIBLE / SYSTEM_ERROR / HANDOFF_UNSUPPORTED) 추가 |
| 비용 문서의 번들 30샤드 | 이미 `services_index` 로 해결 → 재구현 안 함 |

## 4. P1 최소 비용 안전장치 — 계획

**모델 호출 경로 (전부 gateway 로)**: `lib/server/agent.ts:514`(상담), `lib/server/agentLog.ts:328`(구 요약), `lib/server/knowledge.ts:92·147`(임베딩 색인·질의). 그 밖에 `@google/genai` 직접 호출 없음.

| 변경 파일 | 내용 |
|---|---|
| `lib/server/aiGateway.ts` (신규) | 모든 유료 호출의 단일 입구: 킬스위치 → 사용자 한도(질문 20/일, 모델 호출 80/일) → 전역 일·월 예산 **원자적 예약** → (트랜잭션 밖) 호출 → usageMetadata 로 **정산** → 기록. 과금 미확정(시간 초과·응답 유실)은 예약 유지·자동 재호출 없음 |
| `lib/server/pricing.ts` (신규) | 모델별 단가 표(버전). 예약은 **보수 단가**(Flash $1.50/$7.50, 임베딩 $0.15 /1M, 환율 1,500원) |
| `lib/server/store.ts` | `transact()` 추가 (Firestore 트랜잭션·메모리 구현). 트랜잭션 안에서 외부 호출 금지 |
| `lib/server/gemini.ts` | `generate()`·`embed()` 를 gateway 뒤로 (직접 호출 차단 테스트) |
| `server/api/agent/route.ts` | `turnId`(질문)·`requestId`(HTTP) 받기, 같은 requestId 중복 실행 409. 기존 10분 60·하루 400 요청 제한은 남기되(남용 방지) 실제 통제는 gateway |
| `components/AgentChat.tsx` | 질문마다 turnId, 요청마다 requestId. 한도 도달 안내 문구 |
| `agentLog.ts`·`knowledge.ts` | 배치는 전역 예산만(사용자 귀속 없음) |
| 컬렉션 | `ai_budget/{YYYY-MM}`·`ai_budget/{YYYY-MM-DD}`(단일 문서, 병목 시 분산), `ai_usage/{id}`(호출 기록: 기능·모델·토큰·금액·단가 버전, 개인정보 없음, 90일 TTL), `ai_requests/{uid_requestId}`(중복 방지, TTL) |

**예산 계산**: 월 운영 목표 30,000원 중 AI 상한 **13,000원**(비용 문서 배분: 평가 2,000원 포함·기본 0원 사용, 접수 확인 몫 1,000원 유보). 일 상한 = ⌊(월 잔여 신규 가용) / (월 남은 날)⌋, 월 상한은 따로 검사. 일·월은 KST.
참고(가정·미실측): 상담 1회 호출 실제 비용 ≈ 입력 5,000·출력 400 토큰 → 약 8원(1,500원 환율) → 월 13,000원은 **모델 호출 약 1,600회(질문 약 550개)** 규모. 예약은 최대치 기준이라 동시에 몰리면 일시적으로 더 일찍 막힌다(정산 후 풀림).

**한도 초과 시**: 신규 유료 호출만 막는다. 진행 중 작업의 상태 조회·접수 확인 안내·공식 인계는 모델 없이 계속.

**테스트**: 동시 요청 예산 초과 금지, 같은 requestId 두 번, 토큰 상한 초과 거절, 일·월 경계(KST), 과금 미확정 예약 유지, 킬스위치, 20턴·80호출 각각, 기존 상담 회귀(도구 루프 8스텝이 질문 1턴으로 집계).

## 5. P2~P6

| 단계 | 산출물 | 비용 발생 | 승인 필요 |
|---|---|---|---|
| P2 Agent 코어 | 상태 재정의(§STATE_MACHINE), `agent_tasks`(소유자·상태·stateVersion·대상·수준·검토 digest, 개인정보 원문 없음), 작업 API(생성·조회·재개·검토·중단), 9개 계약(서버 검증 4단계), 지도·혜택 → AI 상담 핸드오프("〈대상〉에 대해 대화하기"), AI 상담 탭에 계획·현재 단계·검토·중단 표시(기존 디자인 유지), B2G `dropCategory` | 합성 테스트만 | 화면 변경 범위 |
| P3-1 아이사랑 L4 | ① 확장 '구조 보내기'(입력칸 이름·종류만) ② 합성 테스트 페이지 ③ **가족 상세 정보 볼트 저장 + 동의**(아이 이름·생년월일·주소·연락처) ④ 허용 칸 사전 작성 ⑤ 인증 화면 감지 ⑥ 검토 digest ⑦ 제출 클릭 **감지** ⑧ 신청현황 접수 확인 | 없음(로컬) | **로그인 구조 수집(부모)·개인정보 동의 문구·약관 검토** |
| P3-2 | 복지로·정부24 확장, Android 실기기 | 없음 | 실기기 |
| P4 하이브리드 | 히스토리 요약+최근 2턴, 첨부 1회 요약(정제 후), 단계별 도구 2~4개, 규칙 엔진 2단계, Flash-Lite 라우팅(평가 통과 kind 만), 구 요약 주 1회 | **평가 비용**(2,000원 이내) | 평가 예산 |
| P5 | (필요 시) Worker, B2G 프로젝트 연결 | 인프라 | 각각 |
| P6 | 최소권한 SA(SEC-01), App Check, 보존·삭제 검증, 비용 대조 | 소액 | 배포 |

## 6. 막힌 것·사용자 결정

1. **아이사랑 로그인 화면 구조**: 부모 계정 로그인이 필요. 확장의 '구조 보내기'(값 없이 입력칸 이름·종류만)를 P3-1 초에 만들고, 사용자가 신청 화면에서 한 번 눌러 주면 합성 페이지를 만든다. 실제 사이트에 테스트 제출은 하지 않는다.
2. **가족 상세 정보 저장**: 사전 작성(L3)에 아이 이름·생년월일·주소·연락처가 필요하다. 지금은 저장하지 않는다 → 볼트(KMS) 암호화 저장, 별도 동의, 언제든 삭제. 개인정보 처리방침 개정 필요.
3. **약관·법 검토**: 아이사랑·복지로·정부24 자동 입력 허용 여부, 개인정보 처리 근거.
4. **평가 예산(P4)**, **Spend Cap**(Vertex AI) 설정 여부.
5. **B2G 프로젝트 한도 상향** 결과 대기.
