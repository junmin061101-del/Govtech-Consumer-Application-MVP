#!/usr/bin/env bash
# 휴대폰에 설치하는 CareOS 앱 (Android APK, 혼자 실행됨 — PC·Metro 필요 없음). 먼저 scripts/android-dev-setup.sh.
#   bash scripts/android-phone-build.sh          → 운영 서비스(careos-dev-1103174)에 붙는 앱: dist/careos-<버전>.apk
#   bash scripts/android-phone-build.sh local    → 같은 네이티브 코드를 에뮬레이터·합성 사이트로 시험하는 앱: dist/careos-local.apk
#   KEEP_NATIVE=1 …                              → 앞서 만든 네이티브 결과를 그대로 쓰고 화면(JS)만 다시 묶는다 (몇 분).
#                                                  app.json·패치·네이티브 모듈을 바꿨으면 쓰지 않는다 (prebuild 가 폴더를 새로 만들어야 반영된다)
# 서명은 개발용 키다 (시험 설치용). 스토어에 올릴 때는 출시 키로 따로 서명한다.
set -euo pipefail
MODE=${1:-phone}
cd "$(dirname "$0")/.." && source scripts/android-env.sh
val() { grep "^$1=" .env.production.local | head -1 | cut -d= -f2- | tr -d '\r"'; }
if [ "$MODE" = phone ]; then
  export EXPO_PUBLIC_USE_EMULATORS=false
  for k in API_KEY AUTH_DOMAIN PROJECT_ID APP_ID; do export "EXPO_PUBLIC_FIREBASE_$k=$(val "NEXT_PUBLIC_FIREBASE_$k")"; done
  [ -n "$EXPO_PUBLIC_FIREBASE_API_KEY" ] || { echo ".env.production.local 에 NEXT_PUBLIC_FIREBASE_* 가 없어요"; exit 1; }
else
  # 에뮬레이터의 서버(가상 AI 상담 프록시 scripts/agent-fake-proxy.mjs :5002 → Functions 에뮬레이터)
  export EXPO_PUBLIC_USE_EMULATORS=true
  export EXPO_PUBLIC_API_BASE=${EXPO_PUBLIC_API_BASE:-http://10.0.2.2:5002/demo-careos/asia-northeast3/api}
fi
cd mobile
# 푸시(FCM)용 Firebase Android 설정 (kr.careos.app, 2026-12-23 등록). 못 받아도 빌드는 된다 (푸시만 꺼짐)
[ -s google-services.json ] || npx firebase apps:sdkconfig ANDROID 1:1017614215629:android:fe2a2033548e1af2fdfc84 --project careos-dev-1103174 --out google-services.json --non-interactive >/dev/null 2>&1 || echo "주의: google-services.json 을 받지 못해 푸시 없이 빌드해요"
if [ "${KEEP_NATIVE:-0}" != 1 ] || [ ! -d android ]; then
  rm -rf android
  CI=1 npx expo prebuild --platform android --no-install
  printf '\n' >> android/gradle.properties   # 생성된 파일 끝에 줄바꿈이 없다
  cat >> android/gradle.properties <<'P'
org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=640m
org.gradle.workers.max=2
kotlin.daemon.jvmargs=-Xmx1024m
org.gradle.parallel=false
reactNativeArchitectures=arm64-v8a,x86_64
P
fi
# 암호화되지 않은 http 는 시험용(local)에서만 허용한다 (에뮬레이터 → 내 PC). 휴대폰용은 https 만
M=android/app/src/main/AndroidManifest.xml
sed -i 's/ android:usesCleartextTraffic="true"//' "$M"
[ "$MODE" = phone ] || sed -i 's/<application /<application android:usesCleartextTraffic="true" /' "$M"
# 서버 주소 등은 묶을 때 들어가므로 화면 묶음은 늘 새로 만든다 (Gradle 은 환경변수가 바뀐 것을 모른다)
rm -rf android/app/build/generated/assets android/app/build/intermediates/assets "${TMPDIR:-/tmp}"/metro-*
(cd android && ./gradlew :app:createBundleReleaseJsAndAssets --rerun assembleRelease --no-daemon --console=plain)
mkdir -p ../dist
V=$(node -p "require('./app.json').expo.version")
OUT=../dist/careos-$([ "$MODE" = phone ] && echo "$V" || echo local).apk
cp android/app/build/outputs/apk/release/app-release.apk "$OUT"
# 만든 앱 검사: 플러그인끼리 설정이 겹쳐 권한이 빠지거나(음성 입력), 백업·시험용 http 가 켜진 채 나가지 않게
AAPT=$(ls -d "$ANDROID_HOME"/build-tools/*/aapt2 | tail -1)
PERMS=$("$AAPT" dump permissions "$OUT")
MANIFEST=$("$AAPT" dump xmltree --file AndroidManifest.xml "$OUT")
fail() { echo "앱 검사 실패: $1 ($OUT)"; exit 1; }
for p in RECORD_AUDIO ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do grep -q "permission.$p'" <<<"$PERMS" || fail "$p 권한이 없어요"; done
! grep -q "SYSTEM_ALERT_WINDOW" <<<"$PERMS" || fail "다른 앱 위에 표시 권한이 들어갔어요"
grep -q "allowBackup.*=false" <<<"$MANIFEST" || fail "상담 기록·로그인 정보가 클라우드에 백업돼요 (allowBackup)"
# 서버 주소·Firebase 값이 실제로 들어갔는지 (안 들어가면 이름이 그대로 남고, 앱은 개발용 주소에 붙는다). 값은 찍지 않는다
JS=$(mktemp) && unzip -p "$OUT" assets/index.android.bundle > "$JS"
! grep -aqF "EXPO_PUBLIC_USE_EMULATORS" "$JS" || fail "서버 설정이 앱에 들어가지 않았어요 (mobile/src/lib/config.ts)"
grep -aqF "${EXPO_PUBLIC_FIREBASE_API_KEY:-${EXPO_PUBLIC_API_BASE:-}}" "$JS" || fail "서버 주소·Firebase 값이 앱에 없어요"
rm -f "$JS"
[ "$MODE" != phone ] || ! grep -q "usesCleartextTraffic.*=true" <<<"$MANIFEST" || fail "암호화되지 않은 http 가 허용돼 있어요"
echo "APK: dist/$(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
