#!/usr/bin/env bash
# CareOS 2.0 인프라 (한 번만). 프로젝트 생성·IAM·KMS 는 되돌리기 어려우므로 사람이 확인하며 직접 실행한다.
#   사용: gcloud auth login && firebase login 후  bash scripts/infra/careos-2.sh
# 끝나면 functions/.env.careos-dev-1103174 의 CAREOS_KMS_KEY · B2G_PROJECT_ID 주석을 풀고 함수를 다시 배포한다.
set -euo pipefail

APP=careos-dev-1103174
B2G=${B2G_PROJECT_ID:-careos-b2g-dev}
REGION=asia-northeast3
BILLING=${BILLING_ACCOUNT:?"BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX 를 지정하세요 (gcloud billing accounts list)"}

APP_NUM=$(gcloud projects describe "$APP" --format='value(projectNumber)')
# 2세대 함수(api·dailySync·servicesSync) = 기본 컴퓨트 SA, 1세대(onUserDeleted) = App Engine SA
FN_SA="serviceAccount:${APP_NUM}-compute@developer.gserviceaccount.com"

echo "== 1) Cloud KMS: 볼트 KEK (앱 프로젝트, $REGION, 90일 자동 회전)"
gcloud services enable cloudkms.googleapis.com --project "$APP"
gcloud kms keyrings create careos-vault --location "$REGION" --project "$APP" || true
gcloud kms keys create dek-kek --keyring careos-vault --location "$REGION" --project "$APP" \
  --purpose encryption --protection-level software \
  --rotation-period 90d --next-rotation-time "$(date -u -d '+90 days' +%Y-%m-%dT%H:%M:%SZ)" || true
# 권한은 그 키 하나에만 (프로젝트 전체 아님)
gcloud kms keys add-iam-policy-binding dek-kek --keyring careos-vault --location "$REGION" --project "$APP" \
  --member "$FN_SA" --role roles/cloudkms.cryptoKeyEncrypterDecrypter
echo "   CAREOS_KMS_KEY=projects/$APP/locations/$REGION/keyRings/careos-vault/cryptoKeys/dek-kek"

echo "== 2) B2G 전용 프로젝트 (물리 분리)"
gcloud projects create "$B2G" --name "CareOS B2G (dev)" || true
gcloud billing projects link "$B2G" --billing-account "$BILLING"
firebase projects:addfirebase "$B2G" || true
gcloud services enable firestore.googleapis.com --project "$B2G"
gcloud firestore databases create --location "$REGION" --project "$B2G" || true
# 개별 이벤트 90일 TTL (expireAt) — 코드의 purgeOld 와 이중 안전장치
gcloud firestore fields ttls update expireAt --collection-group b2g_events --enable-ttl --project "$B2G" --async
# 클라이언트 접근 전면 차단 (서버 Admin SDK 만)
cat > /tmp/b2g.rules <<'RULES'
rules_version = '2';
service cloud.firestore { match /databases/{db}/documents { match /{d=**} { allow read, write: if false; } } }
RULES
firebase deploy --only firestore:rules --project "$B2G" --config <(echo '{"firestore":{"rules":"/tmp/b2g.rules"}}') || \
  echo "   (규칙 배포는 B2G 폴더에서 firebase.json 으로 따로 해도 됩니다: 전부 거부)"
# 앱 함수 → B2G Firestore 쓰기만. 반대 방향(B2G → 앱 DB) 권한은 만들지 않는다
gcloud projects add-iam-policy-binding "$B2G" --member "$FN_SA" --role roles/datastore.user --condition None

echo "== 3) (선택) 구청 대시보드 서비스 계정에 B2G 읽기 권한: 집계(b2g_aggregates)만 읽도록 서버에서 제한"
echo "   gcloud projects add-iam-policy-binding $B2G --member serviceAccount:<대시보드 SA> --role roles/datastore.viewer --condition None"

echo "완료. functions/.env.$APP 에 다음을 넣고 'npx firebase deploy --only functions --project dev':"
echo "   CAREOS_KMS_KEY=projects/$APP/locations/$REGION/keyRings/careos-vault/cryptoKeys/dek-kek"
echo "   B2G_PROJECT_ID=$B2G"
