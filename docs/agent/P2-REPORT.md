# P2 보고 — Agent 코어 (2026-12-09)

상태: **구현·테스트 완료, 운영 미배포** (배포는 별도 승인). 커밋 `e94a810`·`b74e816`·`2a2ddc0`·`875d963` + 이 커밋.

## 구현

| 항목 | 내용 | 파일 |
|---|---|---|
| 상태 머신 | 8단계 + COMPLETED·UNKNOWN·RECOVERING·REVIEW_EXPIRED·HANDED_OFF·CANCELLED. 시스템 제출 클릭·인증 칸 입력 금지, 검토 digest 는 화면 일치 확인용, 클릭 미감지만으로 미제출 판단 금지, 제출 이후 '그만두기' 없음, 30행동 상한 | `agent/stateMachine/index.ts` |
| B2G 분류 | outcome + dropCategory(사용자 중단·자격 불충족·시스템 오류·미지원 인계·제출 결과 불명), 사유-분류 일치 검사. 적재는 별도 프로젝트 전까지 OFF | `b2g/analyticsLogger/index.ts`, `lib/server/b2g.ts` |
| 작업 저장·API | `agent_tasks` 소유자·stateVersion 트랜잭션, 서버 전용 사건(확인 결과)과 부모·확장 사건 분리, 감사(사건 이름만), 검토 5분 서버 고정, 접수번호 가림, 탈퇴 시 삭제 | `lib/server/tasks.ts`, `server/api/agent/tasks/**` |
| 기관 Feature Flag | Remote Config `site_levels`(JSON), 기본 모두 L2, 어댑터 검증 전 L3·L4 불가 | `lib/server/sites.ts` |
| 실행 계약 9개 | 스키마(strict) → 소유자 → 상태 → 감사. `submit_application` = 제출 준비 완료 확인만, `prepare_application` = 개인정보 입력 꺼짐 | `lib/server/agentContracts.ts` |
| 상담 연결 | 도구 추가: 받을 수 있는 혜택·공식 조건·신청 준비·신청 상태. 제출·승인·사전 작성 도구는 모델에 노출하지 않음. "인증·최종 제출은 부모, 접수 확인 전 접수 완료라 하지 않음" 원칙 | `lib/server/agent.ts` |
| 핸드오프 | 지도(시설 상세 'AI와 함께 신청하기')·혜택 → `/agent?targetType…&name…` → "〈대상〉에 대해 대화하기" 카드·질문 예시. 부모가 말할 때까지 모델 호출 없음 | `components/AgentChat.tsx`, `components/ResultPanel.tsx`, `lib/benefits.ts` |
| 내 신청 패널 | AI 상담 탭에 진행 중 작업: 현재 단계·부모 할 일·공식 링크·신청현황 확인(UNKNOWN→RECOVERING)·그만두기. 모델 미사용 | `components/TaskPanel.tsx` |
| 개인정보 | 상세 정보 설계만, 기능 꺼짐 | `docs/agent/PERSONAL_INFO_DESIGN.md` |

## 테스트
전체 **271개 통과** (P2 신규: 상태 머신 13, 작업 API 12, 계약 8, 핸드오프 1, B2G 분류 1 등). 타입 검사·빌드 통과.

## 지금 실제로 되는 것 (정직한 범위)
- 모든 기관이 **L2(공식 사이트 인계)**. 상담에서 "신청 준비 시작"을 하면 작업이 만들어지고, 공식 링크·준비 서류 안내 후 `HANDED_OFF` 로 끝난다.
- 사전 작성(L3)·제출 감지·접수 확인(L4)의 **서버 쪽 계약과 상태 전이는 완성**됐지만, 이를 실제로 보내 줄 **확장 프로그램 어댑터(P3-1)** 와 **상세 정보 입력(꺼짐)** 이 아직 없다. 합성 테스트 성공만으로 실제 연동 완료라 하지 않는다.

## 남은 위험
1. 상담 도구가 4개 늘어 고정 프롬프트 토큰이 늘었다(질문당 비용 소폭 증가) → P4 단계별 도구 노출로 줄인다.
2. `agent_contract_audit` TTL 정책(90일)은 배포 때 걸어야 한다.
3. 상태 확인을 클라이언트 관찰 사건에 의존한다(공식 API 없음) → 접수 증거는 출처(result_page·status_page·parent)를 남기고 가려 저장, 완료와 수혜 결정은 구분.

## 다음: P3-1 아이사랑 PC 확장 프로그램 L4
1. 확장 0.2: 작업 연결(작업 ID·stateVersion), 인증 화면 감지(WAIT_USER), 검토 digest(값 없이 정규화 해시), 제출 버튼 테두리·클릭 **감지**, 결과·신청현황 화면 관찰 → 사건 전송
2. 구조 수집 모드(값·개인정보·인증·세션·숨김 필드·민감 URL 제외)
3. 아이사랑 합성 HTML(공개 페이지·절차 조사 기반) E2E
4. 실제 로그인 화면 검증은 권한 있는 성인 테스터 + 약관 검토 후, 사이트 플래그로 단계적 활성화
