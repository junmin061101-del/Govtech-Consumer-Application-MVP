#!/usr/bin/env bash
# CareOS 2.0 인프라 (한 번만). 프로젝트 생성·IAM·KMS 는 되돌리기 어려우므로 사람이 확인하며 직접 실행한다.
#
#   1) 점검만 (읽기 전용):                    bash scripts/infra/careos-2.sh check
#   2) 계획만 출력 (읽기 전용):               BILLING_ACCOUNT=… bash scripts/infra/careos-2.sh plan
#   3) 실제 생성 (계획을 보여 주고 yes 입력):  BILLING_ACCOUNT=… bash scripts/infra/careos-2.sh apply
#   선택: B2G_PROJECT_ID(기본 careos-b2g-dev-1103174), BUDGET_KRW(월 예산, 기본 30000)
#
# 끝나면 functions/.env.careos-dev-1103174 의 CAREOS_KMS_KEY · B2G_PROJECT_ID 주석을 풀고 함수를 다시 배포한다.
# 필요: gcloud (gcloud auth login), firebase CLI (firebase login, 같은 계정), bash (macOS·Linux·WSL)
set -euo pipefail

MODE=${1:-check}
APP=careos-dev-1103174
B2G=${B2G_PROJECT_ID:-careos-b2g-dev-1103174}
BUDGET_KRW=${BUDGET_KRW:-30000}
BUDGET_NAME="CareOS 월 예산"
REGION=asia-northeast3
KEYRING=careos-vault
KEY=dek-kek
KEY_NAME="projects/$APP/locations/$REGION/keyRings/$KEYRING/cryptoKeys/$KEY"

# 전역 firebase 가 없으면 저장소의 firebase-tools(npx)를 쓴다
if ! command -v firebase >/dev/null 2>&1; then
  firebase() { npx --no-install firebase "$@"; }
fi

say() { printf '\n== %s\n' "$*"; }
ok() { printf '   [OK] %s\n' "$*"; }
warn() { printf '   [!!] %s\n' "$*"; }

# 함수가 실제로 쓰는 실행 서비스 계정 (기본값 추측 대신 배포된 함수에서 읽는다)
fn_sa() {
  local sa
  sa=$(gcloud functions describe api --region "$REGION" --project "$APP" --format='value(serviceConfig.serviceAccountEmail)' 2>/dev/null || true)
  if [[ -z "$sa" ]]; then
    sa="$(gcloud projects describe "$APP" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"
  fi
  echo "$sa"
}

# GNU date(리눅스·WSL)와 BSD date(macOS) 둘 다
in_90_days() { date -u -d '+90 days' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v+90d +%Y-%m-%dT%H:%M:%SZ; }

check() {
  say "도구·계정"
  gcloud --version | head -1
  local fbv
  fbv=$(firebase --version 2>/dev/null) && ok "firebase $fbv" || warn "firebase CLI 없음 (저장소 루트에서 npm install)"
  local acct
  acct=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
  [[ -n "$acct" ]] && ok "gcloud 로그인: $acct" || { warn "gcloud auth login 필요"; return 1; }
  ok "기본 프로젝트: $(gcloud config get-value project 2>/dev/null)"

  say "앱 프로젝트 $APP"
  gcloud projects describe "$APP" --format='value(lifecycleState,projectNumber)' | sed 's/^/   상태·번호: /'
  gcloud billing projects describe "$APP" --format='value(billingEnabled,billingAccountName)' | sed 's/^/   결제: /'
  echo "   내 역할: $(gcloud projects get-iam-policy "$APP" --flatten='bindings[].members' --filter="bindings.members:user:$acct" --format='value(bindings.role)' | tr '\n' ' ')"
  local sa
  sa=$(fn_sa)
  ok "함수 실행 서비스 계정: $sa"
  if gcloud services list --enabled --project "$APP" --filter='config.name=cloudkms.googleapis.com' --format='value(config.name)' | grep -q cloudkms; then
    ok "Cloud KMS API 사용 중"
    gcloud kms keys describe "$KEY" --keyring "$KEYRING" --location "$REGION" --project "$APP" --format='value(name,rotationPeriod)' 2>/dev/null \
      && warn "KMS 키가 이미 있음 (apply 는 건너뜀)" || ok "KMS 키 없음 → apply 때 생성"
  else
    ok "Cloud KMS API 꺼져 있음 → apply 때 켬"
  fi

  say "결제 계정"
  gcloud billing accounts list --filter=open=true --format='table(name,displayName)'
  if [[ -n "${BILLING_ACCOUNT:-}" ]]; then
    echo "   $BILLING_ACCOUNT 에 연결된 프로젝트 수: $(gcloud billing projects list --billing-account "$BILLING_ACCOUNT" --format='value(projectId)' | wc -l | tr -d ' ') (계정당 연결 한도가 있음, 보통 5개 안팎)"
  fi

  say "B2G 프로젝트 ID '$B2G'"
  if gcloud projects describe "$B2G" --format='value(lifecycleState)' >/dev/null 2>&1; then
    warn "이미 내 계정으로 접근 가능한 프로젝트가 있음 → apply 는 생성을 건너뛰고 설정만 함"
  else
    ok "내 프로젝트에는 없음 (프로젝트 ID 는 전 세계 고유라 남이 쓰고 있으면 생성이 실패 → B2G_PROJECT_ID=다른이름 으로 다시)"
  fi
  echo
  echo "점검 끝. 아무것도 만들지 않았습니다."
}

plan() {
  : "${BILLING_ACCOUNT:?BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX 를 지정하세요 (gcloud billing accounts list)}"
  local sa
  sa=$(fn_sa)
  cat <<PLAN

다음을 만듭니다 (되돌리기 어려움 표시 ⚠):
  [앱 $APP]
   - Cloud KMS API 켜기
   - ⚠ 키링 $KEYRING ($REGION)  — 키링·키는 삭제할 수 없음(키 버전만 폐기 예약 가능)
   - ⚠ 키 $KEY (소프트웨어 보호, 90일 자동 회전)
   - 키 한 개에만 권한: $sa → roles/cloudkms.cryptoKeyEncrypterDecrypter
  [새 프로젝트 $B2G]
   - 프로젝트 생성 + 결제 계정 $BILLING_ACCOUNT 연결 + Firebase 추가
   - Firestore (default) $REGION  — ⚠ 위치는 나중에 못 바꿈
   - b2g_events.expireAt TTL, 보안 규칙 '전부 거부'
   - $sa → $B2G 의 roles/datastore.user
  [결제 계정 $BILLING_ACCOUNT]
   - Cloud Billing Budget API 켜기 (앱 프로젝트)
   - 예산 '$BUDGET_NAME' 월 ${BUDGET_KRW}원 (결제 계정 전체) · 실제 50/90/100% + 예측 100% 에 결제 관리자 메일
     (예산은 알림만 하고 사용을 멈추지 않는다)
PLAN
}

apply() {
  plan
  local sa
  sa=$(fn_sa)
  read -r -p "진행할까요? (yes 입력) " answer
  [[ "$answer" == "yes" ]] || { echo "취소했습니다."; exit 1; }

  say "1) Cloud KMS"
  gcloud services enable cloudkms.googleapis.com --project "$APP"
  gcloud kms keyrings describe "$KEYRING" --location "$REGION" --project "$APP" >/dev/null 2>&1 \
    || gcloud kms keyrings create "$KEYRING" --location "$REGION" --project "$APP"
  gcloud kms keys describe "$KEY" --keyring "$KEYRING" --location "$REGION" --project "$APP" >/dev/null 2>&1 \
    || gcloud kms keys create "$KEY" --keyring "$KEYRING" --location "$REGION" --project "$APP" \
      --purpose encryption --protection-level software \
      --rotation-period 90d --next-rotation-time "$(in_90_days)"
  gcloud kms keys add-iam-policy-binding "$KEY" --keyring "$KEYRING" --location "$REGION" --project "$APP" \
    --member "serviceAccount:$sa" --role roles/cloudkms.cryptoKeyEncrypterDecrypter >/dev/null
  ok "$KEY_NAME"

  say "2) B2G 프로젝트 $B2G"
  gcloud projects describe "$B2G" >/dev/null 2>&1 || gcloud projects create "$B2G" --name "CareOS B2G dev"
  gcloud billing projects link "$B2G" --billing-account "$BILLING_ACCOUNT" >/dev/null
  firebase projects:list 2>/dev/null | grep -q "$B2G" || firebase projects:addfirebase "$B2G"
  gcloud services enable firestore.googleapis.com --project "$B2G"
  gcloud firestore databases describe --database='(default)' --project "$B2G" >/dev/null 2>&1 \
    || gcloud firestore databases create --location "$REGION" --project "$B2G"
  gcloud firestore fields ttls update expireAt --collection-group b2g_events --enable-ttl --project "$B2G" --async

  # 보안 규칙: 클라이언트 전면 거부 (서버 Admin SDK 만 접근)
  local tmp
  tmp=$(mktemp -d)
  printf '%s\n' "rules_version = '2';" \
    "service cloud.firestore { match /databases/{db}/documents { match /{d=**} { allow read, write: if false; } } }" > "$tmp/firestore.rules"
  printf '{"firestore":{"rules":"firestore.rules"}}\n' > "$tmp/firebase.json"
  (cd "$tmp" && firebase deploy --only firestore:rules --project "$B2G" --non-interactive)
  rm -rf "$tmp"

  # 앱 함수 → B2G Firestore 읽기·쓰기만. 반대 방향(B2G → 앱 DB) 권한은 만들지 않는다
  gcloud projects add-iam-policy-binding "$B2G" --member "serviceAccount:$sa" --role roles/datastore.user --condition=None >/dev/null
  ok "$sa → $B2G roles/datastore.user"

  say "3) 결제 예산 알림"
  gcloud services enable billingbudgets.googleapis.com --project "$APP"
  if gcloud billing budgets list --billing-account "$BILLING_ACCOUNT" --format='value(displayName)' | grep -qx "$BUDGET_NAME"; then
    ok "예산 '$BUDGET_NAME' 이미 있음"
  else
    gcloud billing budgets create --billing-account "$BILLING_ACCOUNT" --display-name "$BUDGET_NAME" \
      --budget-amount "${BUDGET_KRW}KRW" --calendar-period month \
      --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0 \
      --threshold-rule percent=1.0,basis=forecasted-spend >/dev/null
    ok "예산 '$BUDGET_NAME' 월 ${BUDGET_KRW}원"
  fi

  say "완료. functions/.env.$APP 에 다음 두 줄(주석 해제) 후 함수 재배포:"
  echo "   CAREOS_KMS_KEY=$KEY_NAME"
  echo "   B2G_PROJECT_ID=$B2G"
  echo "(선택) 구청 대시보드: gcloud projects add-iam-policy-binding $B2G --member serviceAccount:<대시보드 SA> --role roles/datastore.viewer --condition=None"
}

case "$MODE" in
  check) check ;;
  plan) check && plan && echo && echo "계획만 출력했습니다. 아무것도 만들지 않았습니다." ;;
  apply) check && apply ;;
  *) echo "사용: $0 check|plan|apply"; exit 2 ;;
esac
