#!/usr/bin/env bash
# 로컬에서 앱 실행 확인: Firebase 에뮬레이터(로그인·DB·Functions) + Android 에뮬레이터 + Metro + (선택) 합성 사이트.
#   bash scripts/android-run.sh   →  앱이 개발용 로그인 화면으로 뜬다 (아이디 parent1)
#   CAREOS_AVD=careos-g …  → Google API 이미지 (위치 등 Google Play 서비스가 필요한 기능 확인용, AVD 만들기는 android-dev-setup.sh)
# 주의: Metro 를 CI=1 로 띄우면 파일 감시가 꺼져 고친 코드가 반영되지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.." && source scripts/android-env.sh
LOG=${CAREOS_RUN_LOG:-/tmp/careos-run}; mkdir -p "$LOG"
sudo chmod 666 /dev/kvm 2>/dev/null || true
curl -s -o /dev/null http://127.0.0.1:9099/ || (nohup npm run dev:emulators > "$LOG/firebase.log" 2>&1 &)
adb get-state >/dev/null 2>&1 || (nohup emulator -avd "${CAREOS_AVD:-careos}" -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 2048 -accel on > "$LOG/avd.log" 2>&1 &)
curl -s -o /dev/null http://127.0.0.1:4310/isarang/ || (nohup node scripts/synthetic-sites.mjs 4310 > "$LOG/synthetic.log" 2>&1 &)
echo "에뮬레이터 부팅 대기…"; until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 5; done
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:8081 tcp:8081
curl -s -o /dev/null http://127.0.0.1:8081/status || (cd mobile && env -u CI nohup npx expo start --dev-client --port 8081 < /dev/null > "$LOG/metro.log" 2>&1 &)
until curl -s -o /dev/null http://127.0.0.1:8081/status && curl -s -o /dev/null http://127.0.0.1:9099/; do sleep 5; done
adb shell am start -a android.intent.action.VIEW -d "careos://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081" kr.careos.app
echo "실행됨 · 로그: $LOG"
