# CareOS 2.0 Agent 신청 작업 상태 정의 (P0 확정안, 2026-12-09)

원칙: **본인인증과 최종 제출 버튼은 항상 부모가 직접.** 시스템은 제출을 대신 누르지 않는다. 승인(검토) 기록은 "검토한 내용 = 지금 화면 내용"을 확인하는 용도이지 대리 제출 권한이 아니다.
기존 `agent/stateMachine` 의 9개 상태(IDLE…DROPPED)는 저장된 데이터가 없는 라이브러리라 이름을 이 문서 기준으로 바꾼다(P2).

## 1. 상태

| 상태 | 뜻 | 누가 움직이나 | 종료? |
|---|---|---|---|
| `PLAN` | 신청 대상·실행 계획 | Agent | |
| `CHECK` | 지원 조건·필요 서류·사이트 지원 수준(L1~L4) 확인 | Agent + 규칙 엔진 | |
| `EXECUTE` | 공식 사이트 탐색·신청서 사전 작성 (허용·검증된 범위) | Agent(확장 프로그램) | |
| `WAIT_USER` | 보호자 본인인증·민감정보 직접 입력 | **부모** | |
| `REVIEW` | 신청 내용 최종 검토 (화면 값 ↔ 검토 기록 대조) | Agent + 부모 | |
| `SUBMIT` | 부모가 공식 사이트에서 직접 제출. Agent 는 관찰만 | **부모** | |
| `VERIFY` | 공식 접수 결과 확인 (접수번호·신청현황) | Agent | |
| `COMPLETED` | 공식 접수 증거 확인 (수혜 확정과 다름) | — | ✅ |
| `UNKNOWN` | 제출됐는지 확인할 수 없음 (제출됐을 수 있음) | — | 대기(복구만 가능) |
| `RECOVERING` | 접수 여부 확인·안전한 복구 진행 중 | Agent(+부모) | |
| `REVIEW_EXPIRED` | 검토 기한이 지났고 **실제로 미제출이 확인됨** | — | ✅(재시작 가능) |
| `HANDED_OFF` | 미지원·비허용·인증 불가·복구 불가 → 공식 사이트에서 부모가 직접 진행하도록 인계 | 부모 | ✅ |
| `CANCELLED` | 부모가 작업을 그만둠 (이미 한 제출의 취소를 뜻하지 않음) | 부모 | ✅ |

## 2. 전이

```mermaid
stateDiagram-v2
  [*] --> PLAN
  PLAN --> CHECK
  CHECK --> EXECUTE: L3·L4 지원
  CHECK --> HANDED_OFF: L1·L2만 지원 / 자격 불충족 안내 후 부모가 직접 진행 선택
  EXECUTE --> WAIT_USER: 인증·민감 입력 화면 감지
  WAIT_USER --> EXECUTE: 인증 완료 확인(화면 재관찰)
  EXECUTE --> REVIEW: 사전 작성 끝
  REVIEW --> EXECUTE: 부모가 수정 요청
  REVIEW --> SUBMIT: 부모가 검토 완료 (검토 기록 = 화면 digest)
  SUBMIT --> REVIEW: 승인 뒤 화면 값이 바뀜 → 검토 기록 무효, 재검토 안내(제출은 막지 않음)
  SUBMIT --> VERIFY: 제출 결과 화면 관찰
  SUBMIT --> REVIEW_EXPIRED: 기한 지남 + 미제출 확인(신청현황에 없음)
  SUBMIT --> UNKNOWN: 확장 프로그램 끊김·오류·결과 화면 못 봄
  VERIFY --> COMPLETED: 접수번호/신청현황 확인
  VERIFY --> UNKNOWN: 증거 없음
  UNKNOWN --> RECOVERING: 부모가 확인 시작
  RECOVERING --> COMPLETED: 신청현황에서 접수 확인
  RECOVERING --> REVIEW_EXPIRED: 신청현황에서 미제출 확인
  RECOVERING --> HANDED_OFF: 확인 불가 → 공식 사이트·문의처 안내
  PLAN --> CANCELLED
  CHECK --> CANCELLED
  EXECUTE --> CANCELLED
  WAIT_USER --> CANCELLED
  REVIEW --> CANCELLED
  EXECUTE --> HANDED_OFF: 예상 밖 화면·세션 만료·30행동 초과
  WAIT_USER --> HANDED_OFF: 인증 실패·포기 아님(기술 문제)
  REVIEW_EXPIRED --> PLAN: 다시 시작
```

핵심 규칙
1. **제출 클릭을 못 봤다는 것만으로 미제출로 판단하지 않는다.** `REVIEW_EXPIRED` 는 신청현황 조회 등으로 **미제출이 확인될 때만**. 확인할 수 없으면 `UNKNOWN`.
2. `UNKNOWN` 에서는 **재제출 안내 금지**. 허용: 신청현황 확인 안내, 공식 문의처, 상태 보기, `RECOVERING` 시작.
3. `SUBMIT` 에서 부모가 승인 뒤 값을 바꾸면 검토 기록(digest)을 무효로 하고 재검토를 안내한다. **공식 사이트의 부모 직접 제출은 막지 않는다** (막을 수도, 막아서도 안 된다).
4. `CANCELLED` 는 작업을 그만둔 것이지 이미 한 신청의 취소가 아니다. `SUBMIT` 이후(`VERIFY`·`UNKNOWN`·`RECOVERING`)에서는 `CANCELLED` 로 가지 않는다 — 제출 여부 확인이 먼저.
5. 모든 전이는 서버가 소유자·현재 상태·stateVersion 을 확인한 뒤에만 (클라이언트·확장 프로그램이 보낸 상태를 그대로 믿지 않는다).
6. AI 사용량 한도·킬스위치가 걸려도 `VERIFY`·`UNKNOWN`·`RECOVERING` 의 조회·안내와 `HANDED_OFF` 는 계속 허용한다(모델 없이 동작).

## 3. 상태별 허용 행동

| 상태 | 허용 | 금지 |
|---|---|---|
| PLAN·CHECK | 조회 도구, 규칙 판정, 모델 호출(예산 안) | 사이트 입력 |
| EXECUTE | 검증된 어댑터의 이동·입력(허용 필드만), 화면 관찰(정제 텍스트), 30행동 | 인증·비밀번호·주민번호 칸, 제출 버튼 클릭 |
| WAIT_USER | 안내 표시, 화면 재관찰(인증 화면 내용은 읽지 않음) | 모든 입력, 인증 화면 내용 모델 전송 |
| REVIEW | 화면 값 요약·digest 생성, 수정 요청 | 제출 |
| SUBMIT | 제출 버튼 위치 표시(테두리), 클릭 **감지**·결과 화면 관찰 | 제출 클릭·자동 재시도 |
| VERIFY·RECOVERING | 신청현황 이동 안내·관찰, 접수번호 추출 | 재제출 안내 |
| UNKNOWN | 상태 보기, 신청현황 확인 안내, 문의처 | 재제출 안내, CANCELLED 전이 |
| 종료 상태 | 기록 보기, (REVIEW_EXPIRED·CANCELLED·HANDED_OFF) 새 작업 시작 | — |

## 4. B2G 이탈 사유 (수요 포기와 기술 문제를 섞지 않는다)

| 분류 `dropCategory` | 사유 `dropReason` (기존 값 + 추가) | 해석 |
|---|---|---|
| `VOLUNTARY` 자발적 이탈 | `USER_ABORT`, `AUTH_ABORT`(인증 단계에서 부모가 그만둠), `DOC_MISSING`(서류 준비 못 함) | 수요는 있었으나 이어가지 않음 |
| `INELIGIBLE` 자격 불충족 | `INCOME`, `HOUSEHOLD`, `RESIDENCY`, `CHILD_ORDER`, `AGE` | 정책 설계 신호 |
| `SYSTEM_ERROR` 시스템 오류 | `SITE_ERROR`, + `EXT_DISCONNECTED`, `SESSION_EXPIRED`, `AUTH_ERROR`, `UNEXPECTED_SCREEN`, `AI_LIMIT` | **수요 포기로 세지 않는다** |
| `HANDOFF_UNSUPPORTED` 미지원 인계 | + `SITE_UNSUPPORTED`, `PREFILL_NOT_ALLOWED` | 서비스 커버리지 신호 |
| (완료) | `NONE` | — |

- `UNKNOWN` 은 이탈이 아니다(결과 미상) → 별도 집계 `outcome=UNKNOWN`, 확인되면 갱신.
- 대시보드의 "돌봄 수요 포기"는 `VOLUNTARY` 만. `SYSTEM_ERROR` 는 운영 지표로 분리.
- 스키마 변경: `b2g/analyticsLogger` 의 `B2GEvent` 에 `dropCategory` 추가(zod `.strict()` 유지, 금지 키 검사 그대로).
