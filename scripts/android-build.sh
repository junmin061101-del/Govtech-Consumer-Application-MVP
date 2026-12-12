#!/usr/bin/env bash
# CareOS 앱 Android 개발 빌드 (APK, 에뮬레이터용 x86_64). 먼저 scripts/android-dev-setup.sh.
# 2코어·7GB 개발 컨테이너 기준: 메모리 부족으로 Gradle 이 죽지 않게 병렬·메모리를 낮춘다 (필요하면 스왑을 켠다).
#   sudo fallocate -l 4G /tmp/careos-swap && sudo chmod 600 /tmp/careos-swap && sudo mkswap /tmp/careos-swap && sudo swapon /tmp/careos-swap
set -euo pipefail
cd "$(dirname "$0")/.." && source scripts/android-env.sh
cd mobile
rm -rf android
CI=1 npx expo prebuild --platform android --no-install
printf '\n' >> android/gradle.properties   # 생성된 파일 끝에 줄바꿈이 없다 (없으면 다음 줄이 앞 값에 붙는다)
cat >> android/gradle.properties <<'P'
org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=640m
org.gradle.workers.max=1
kotlin.daemon.jvmargs=-Xmx1024m
org.gradle.parallel=false
reactNativeArchitectures=x86_64
P
cd android && ./gradlew assembleDebug --no-daemon --console=plain
echo "APK: mobile/android/app/build/outputs/apk/debug/app-debug.apk"
