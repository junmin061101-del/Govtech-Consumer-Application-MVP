#!/usr/bin/env bash
# CareOS 2.0 인프라 검증 (careos-2.sh apply 뒤). 가상 데이터만 쓰고, 만든 테스트 문서는 바로 지운다.
#   bash scripts/infra/verify-careos-2.sh
# 액세스 토큰은 변수에만 두고 화면·파일에 남기지 않는다.
set -uo pipefail

APP=careos-dev-1103174
B2G=${B2G_PROJECT_ID:-careos-b2g-dev-1103174}
REGION=asia-northeast3
KEY_NAME="projects/$APP/locations/$REGION/keyRings/careos-vault/cryptoKeys/dek-kek"
APP_URL=https://careos-dev-1103174.web.app
PASS=0
FAIL=0
pass() { printf '   [PASS] %s\n' "$*"; PASS=$((PASS + 1)); }
fail() { printf '   [FAIL] %s\n' "$*"; FAIL=$((FAIL + 1)); }
say() { printf '\n== %s\n' "$*"; }
b64() { printf '%s' "$1" | base64 | tr -d '\n'; }

TOKEN=$(gcloud auth print-access-token)
SA=$(gcloud functions describe api --region "$REGION" --project "$APP" --format='value(serviceConfig.serviceAccountEmail)')
auth=(-H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json")

say "1) Cloud KMS"
gcloud kms keys describe dek-kek --keyring careos-vault --location "$REGION" --project "$APP" \
  --format='value(purpose,rotationPeriod,primary.state,versionTemplate.protectionLevel)' | sed 's/^/   키: /'
[[ $(gcloud kms keys describe dek-kek --keyring careos-vault --location "$REGION" --project "$APP" --format='value(rotationPeriod)') == "7776000s" ]] \
  && pass "90일 자동 회전" || fail "회전 주기가 90일이 아님"
gcloud kms keys get-iam-policy dek-kek --keyring careos-vault --location "$REGION" --project "$APP" \
  --flatten='bindings[].members' --filter="bindings.role=roles/cloudkms.cryptoKeyEncrypterDecrypter AND bindings.members=serviceAccount:$SA" \
  --format='value(bindings.role)' | grep -q . && pass "함수 SA 에 키 단위 암·복호화 권한" || fail "키 IAM 에 함수 SA 없음"

AAD=$(b64 "dek.verify:synthetic")
CT=$(curl -s "${auth[@]}" -X POST "https://cloudkms.googleapis.com/v1/$KEY_NAME:encrypt" \
  -d "{\"plaintext\":\"$(b64 '가상-DEK-0000000000000000000000')\",\"additionalAuthenticatedData\":\"$AAD\"}" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("ciphertext",""))')
[[ -n "$CT" ]] && pass "KMS encrypt (가상 데이터 + AAD)" || fail "KMS encrypt 실패"
PT=$(curl -s "${auth[@]}" -X POST "https://cloudkms.googleapis.com/v1/$KEY_NAME:decrypt" \
  -d "{\"ciphertext\":\"$CT\",\"additionalAuthenticatedData\":\"$AAD\"}" | python3 -c 'import sys,json,base64;print(base64.b64decode(json.load(sys.stdin).get("plaintext","")).decode())')
[[ "$PT" == "가상-DEK-0000000000000000000000" ]] && pass "KMS decrypt 왕복 일치" || fail "KMS decrypt 불일치"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "${auth[@]}" -X POST "https://cloudkms.googleapis.com/v1/$KEY_NAME:decrypt" \
  -d "{\"ciphertext\":\"$CT\",\"additionalAuthenticatedData\":\"$(b64 'dek.verify:other')\"}")
[[ "$CODE" == "400" ]] && pass "다른 AAD 로는 복호화 거부 ($CODE)" || fail "다른 AAD 복호화 응답 $CODE"

say "2) B2G 프로젝트 $B2G"
[[ $(gcloud billing projects describe "$B2G" --format='value(billingEnabled)') == "True" ]] && pass "결제 연결" || fail "결제 미연결"
LOC=$(gcloud firestore databases describe --database='(default)' --project "$B2G" --format='value(locationId)' 2>/dev/null)
[[ "$LOC" == "$REGION" ]] && pass "Firestore (default) $LOC" || fail "Firestore 위치 '$LOC'"
gcloud projects get-iam-policy "$B2G" --flatten='bindings[].members' \
  --filter="bindings.role=roles/datastore.user AND bindings.members=serviceAccount:$SA" --format='value(bindings.role)' | grep -q . \
  && pass "앱 함수 SA → B2G datastore.user" || fail "B2G IAM 에 함수 SA 없음"
# 반대 방향 차단: B2G 프로젝트의 어떤 계정도 앱 프로젝트 IAM 에 없어야 한다
B2G_NUM=$(gcloud projects describe "$B2G" --format='value(projectNumber)' 2>/dev/null)
if [[ -z "$B2G_NUM" ]]; then
  fail "B2G 프로젝트 없음 (반대 방향 권한 검사 건너뜀)"
elif gcloud projects get-iam-policy "$APP" --format=json | grep -qE "(^|[^0-9])$B2G_NUM-|@$B2G\."; then
  fail "앱 프로젝트 IAM 에 B2G 프로젝트 계정이 있음"
else
  pass "B2G → 앱 DB 권한 없음"
fi

TTL=$(gcloud firestore fields ttls list --project "$B2G" --format='value(name,ttlConfig.state)' 2>/dev/null | grep -i expireAt)
[[ "$TTL" == *ACTIVE* ]] && pass "TTL b2g_events.expireAt ACTIVE" || { [[ "$TTL" == *CREATING* ]] && pass "TTL 생성 중 (CREATING, 수 분~수십 분 뒤 ACTIVE)" || fail "TTL 정책 없음: $TTL"; }

RULESET=$(curl -s -H "Authorization: Bearer $TOKEN" "https://firebaserules.googleapis.com/v1/projects/$B2G/releases/cloud.firestore" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("rulesetName",""))')
curl -s -H "Authorization: Bearer $TOKEN" "https://firebaserules.googleapis.com/v1/$RULESET" | grep -q "if false" \
  && pass "보안 규칙 배포됨 (전부 거부)" || fail "보안 규칙 확인 실패"
DOCS="https://firestore.googleapis.com/v1/projects/$B2G/databases/(default)/documents"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$DOCS/b2g_events")
[[ "$CODE" == "403" ]] && pass "인증 없는 클라이언트 읽기 거부 ($CODE)" || fail "인증 없는 읽기 응답 $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$DOCS/b2g_events" -H 'Content-Type: application/json' -d '{"fields":{"x":{"stringValue":"y"}}}')
[[ "$CODE" == "403" ]] && pass "인증 없는 클라이언트 쓰기 거부 ($CODE)" || fail "인증 없는 쓰기 응답 $CODE"

# 서버 경로(IAM) 쓰기·읽기·삭제: 가상 이벤트 1건, TTL 필드 포함
NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
EXP=$(date -u -d '+90 days' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -v+90d +%Y-%m-%dT%H:%M:%SZ)
DOC=$(curl -s "${auth[@]}" -X POST "$DOCS/b2g_events" -d "{\"fields\":{
  \"regionCode\":{\"stringValue\":\"11590\"},\"serviceId\":{\"stringValue\":\"VERIFY-SYNTH\"},\"stage\":{\"stringValue\":\"ELIGIBILITY\"},
  \"dropReason\":{\"stringValue\":\"NONE\"},\"ageGroup\":{\"stringValue\":\"AGE_1\"},\"timestampBucket\":{\"stringValue\":\"${NOW:0:13}\"},
  \"receivedAt\":{\"stringValue\":\"$NOW\"},\"expireAt\":{\"timestampValue\":\"$EXP\"}}}" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("name",""))')
[[ -n "$DOC" ]] && pass "서버 권한으로 가상 이벤트 쓰기 (expireAt 포함)" || fail "가상 이벤트 쓰기 실패"
if [[ -n "$DOC" ]]; then
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "https://firestore.googleapis.com/v1/$DOC")
  [[ "$CODE" == "200" ]] && pass "가상 이벤트 읽기" || fail "읽기 응답 $CODE"
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "Authorization: Bearer $TOKEN" "https://firestore.googleapis.com/v1/$DOC")
  [[ "$CODE" == "200" ]] && pass "가상 이벤트 삭제(정리)" || fail "삭제 응답 $CODE"
fi

say "3) 결제 예산"
gcloud billing budgets list --billing-account "${BILLING_ACCOUNT:-017FBD-138083-D7820D}" --format='value(displayName,amount.specifiedAmount.units,amount.specifiedAmount.currencyCode)' \
  | grep -q "CareOS 월 예산" && pass "예산 'CareOS 월 예산' 있음" || fail "예산 없음"

say "4) 기존 서비스"
for path in / /community/ /me/ "/api/regions/locate?lat=37.5&lng=126.95"; do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' -L "$APP_URL$path")
  [[ "$CODE" == "200" ]] && pass "$path $CODE" || fail "$path $CODE"
done

unset TOKEN
printf '\n결과: PASS %d · FAIL %d\n' "$PASS" "$FAIL"
[[ $FAIL -eq 0 ]]
