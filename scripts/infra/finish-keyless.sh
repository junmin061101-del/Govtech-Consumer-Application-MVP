#!/usr/bin/env bash
# 키 없는 배포 전환 마무리 + 보안 설정 (사람이 실행). 대시보드 PR #5 를 main 에 병합한 뒤에 돌린다.
#   bash scripts/infra/finish-keyless.sh
# 하는 일 (각 단계 전에 확인하고, 안전장치가 통과하지 않으면 멈춘다)
#   1) 대시보드 main 의 배포 설정이 키 없는 방식인지 + main 배포가 성공했는지 확인
#   2) GitHub Secret FIREBASE_SERVICE_ACCOUNT_CAREOS_DEV_1103174 삭제
#   3) 배포 계정(github-action-1370697873)의 사용자 관리 키 폐기
#   4) 안 쓰는 비밀값 ANTHROPIC_API_KEY · KAKAO_CLIENT_SECRET 비활성화 (되돌리기: gcloud secrets versions enable)
#   5) Firestore 삭제 보호 켜기 (되돌리기: --no-delete-protection)
set -euo pipefail

P=careos-dev-1103174
REPO=junmin061101-del/Govtech-Idea-MVP
SA=github-action-1370697873@$P.iam.gserviceaccount.com
GH="env -u GITHUB_TOKEN gh" # Codespace 기본 토큰 대신 본인 gh 로그인 사용

say() { printf '\n== %s\n' "$*"; }
confirm() { read -r -p "   $1 (yes 입력) " a; [[ "$a" == "yes" ]] || { echo "   건너뜀"; return 1; }; }

say "1) 대시보드 main 확인"
wf=$($GH api "repos/$REPO/contents/.github/workflows/data-refresh.yml?ref=main" -q .content | base64 -d)
if grep -q "FIREBASE_SERVICE_ACCOUNT" <<<"$wf" || ! grep -q "workload_identity_provider" <<<"$wf"; then
  echo "   [중단] main 의 data-refresh.yml 이 아직 키 파일을 씁니다. PR #5 를 먼저 병합하세요."; exit 1
fi
run=$($GH run list -R "$REPO" --workflow firebase-deploy --branch main --event push --limit 1 --json conclusion,headSha -q '.[0].conclusion')
echo "   main 최근 배포: ${run:-없음}"
[[ "$run" == "success" ]] || { echo "   [중단] main 배포가 성공한 뒤에 다시 실행하세요."; exit 1; }

say "2) GitHub Secret 삭제"
if $GH secret list -R "$REPO" | grep -q FIREBASE_SERVICE_ACCOUNT_CAREOS_DEV_1103174; then
  confirm "FIREBASE_SERVICE_ACCOUNT_CAREOS_DEV_1103174 를 지울까요?" && $GH secret delete FIREBASE_SERVICE_ACCOUNT_CAREOS_DEV_1103174 -R "$REPO"
else echo "   이미 없음"; fi

say "3) 배포 계정 키 폐기"
keys=$(gcloud iam service-accounts keys list --iam-account "$SA" --managed-by=user --format='value(name.basename())')
for k in $keys; do confirm "키 $k 를 폐기할까요? (되돌릴 수 없음)" && gcloud iam service-accounts keys delete "$k" --iam-account "$SA" --project "$P" --quiet; done
[[ -z "$keys" ]] && echo "   사용자 관리 키 없음"

say "4) 안 쓰는 비밀값 비활성화"
for s in ANTHROPIC_API_KEY KAKAO_CLIENT_SECRET; do
  for v in $(gcloud secrets versions list "$s" --project "$P" --filter='state:ENABLED' --format='value(name.basename())'); do
    confirm "$s 버전 $v 를 비활성화할까요?" && gcloud secrets versions disable "$v" --secret "$s" --project "$P" --quiet
  done
done

say "5) Firestore 삭제 보호"
confirm "(default) 데이터베이스 삭제 보호를 켤까요?" && gcloud firestore databases update --database='(default)' --delete-protection --project "$P" --quiet

say "결과"
echo "   Secret: $($GH secret list -R "$REPO" | awk '{print $1}' | tr '\n' ' ')"
echo "   배포 계정 사용자 키: $(gcloud iam service-accounts keys list --iam-account "$SA" --managed-by=user --format='value(name)' | wc -l)개"
echo "   삭제 보호: $(gcloud firestore databases describe --database='(default)' --project "$P" --format='value(deleteProtectionState)')"
