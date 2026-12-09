# P3-1 보고 — 아이사랑 PC 확장 프로그램 0.2 (L4 골격, 합성 기준)

작성 2026-12-09. **합성 화면 기준 동작만 확인했다. 실제 아이사랑 연동 완료가 아니다.**

## 만든 것
| 파일 | 내용 |
|---|---|
| `extension/adapters/isarang.js` | 화면 판별 문구·제출 버튼 글자·접수번호 규칙 (데이터만). `verified: false` |
| `extension/observe.js` | 화면 판별(로그인·인증·신청서·결과·신청현황·오류), 제출 버튼 찾기, 검토 요약(칸 이름·채움 여부만), digest 입력, 접수번호·신청현황 상태 읽기, 구조 수집 |
| `extension/flow.js` | 관찰 → 보낼 사건 결정 (순수 함수) |
| `extension/task.js` | 아이사랑 화면 안내 창, 제출 버튼 테두리·클릭 **감지**, 변경 감지 |
| `extension/background.js` | 작업 연결·중계·대기열(CareOS 탭 닫힘 대비), 작업별 salt 로 HMAC digest, 구조 수집(Alt+Shift+S) |
| `extension/careos.js` · `lib/extBridge.ts` | CareOS 화면이 부모 로그인으로 서버에 사건 전송 (확장 프로그램은 토큰 없음) |
| `components/TaskPanel.tsx` | '아이사랑에서 함께 진행', 제출 단계 '결과를 모르겠어요'·'제출 안 했어요' |
| `lib/server/tasks.ts` · 사건 API | `via: "extension"` → 감사 기록 actor=extension, 보낼 수 있는 사건 14종으로 제한 (취소·재시작 불가) |
| `tests/fixtures/isarang/*.html` | 합성 화면 7개 (가짜 값) |
| `tests/careos2/extensionIsarang.test.ts` | 판별·비노출·E2E 3경로·연결 규칙 12개 |

## 지키는 것
- 시스템은 클릭·입력·제출을 하지 않는다. 제출 클릭은 capture 단계 수동 관찰로 '감지'만.
- 입력값은 CareOS 로 보내지 않는다. digest = HMAC-SHA256(작업별 salt, 칸 목록), salt 는 background 세션 저장소에만.
- 숨김 칸·비밀번호·인증 칸은 요약·digest·구조 수집 모두에서 제외. 주소는 경로 + 공개 메뉴 번호만.
- 제출 단계에서 세션이 끊기거나 확인이 안 되면 UNKNOWN (미제출로 단정하지 않음). 접수 증거 없이 COMPLETED 로 가지 않는다.
- 접수번호는 서버에서 가운데를 가려 저장. 신청현황은 대상 시설 줄의 상태 글자만 읽는다.

## 운영 상태
- `ADAPTER_READY.isarang = false` 그대로 → 운영의 아이사랑 작업은 L2(공식 사이트 인계)로 끝나고 확장 프로그램 흐름은 열리지 않는다.
- 여는 조건: 권한 있는 성인 테스터 + 약관 검토 → 구조 수집으로 실제 화면 구조 확인 → 어댑터 규칙 수정·`verified: true` → `ADAPTER_READY` → Remote Config `site_levels` 로 단계적 활성화.

## 남은 위험
1. 화면 판별 문구는 추정값이다. 실제 화면과 다르면 인증·결과 감지가 안 되고 UNKNOWN/수동 확인으로 떨어진다(안전한 쪽).
2. 아이사랑이 팝업·새 창으로 본인인증을 띄우면 그 창은 관찰 대상이 아니다 → 인증 완료는 신청서 화면 복귀(로그아웃 링크)로 판단.
3. 실제 Chrome 에서 확장 프로그램을 띄운 브라우저 E2E 는 아직 없다(happy-dom 합성 E2E 만).

## 다음
- P3-2: 실제 Chrome 확장 프로그램 E2E(Playwright, 합성 페이지 로컬 서버) · 신청현황 복구 흐름 다듬기
- 실제 화면 검증 일정은 테스터·약관 검토 후
