#!/usr/bin/env bash
# CareOS 모바일 앱 로컬 Android 개발 환경 (Codespaces·리눅스). 무료 공식 배포본만 받는다.
#   JDK 21(Adoptium) · Android 명령줄 도구 · platform-tools · platforms;android-37 · build-tools;37.0.0 · NDK 27.1 · CMake
#   · emulator · system image(API 36, Google APIs, x86_64) · AVD "careos"
# 큰 파일은 /tmp(별도 디스크)에 둔다. 컨테이너를 새로 만들면 이 스크립트를 다시 돌린다.
# 실행: bash scripts/android-dev-setup.sh   →  환경 변수: source scripts/android-env.sh
set -euo pipefail
ROOT=${CAREOS_ANDROID_ROOT:-/tmp/careos-android}
export JAVA_HOME="$ROOT/jdk" ANDROID_HOME="$ROOT/sdk" ANDROID_AVD_HOME="$ROOT/avd" GRADLE_USER_HOME="$ROOT/gradle"
mkdir -p "$ROOT" "$ANDROID_HOME" "$ANDROID_AVD_HOME" "$GRADLE_USER_HOME"

if [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "[1/5] JDK 21"
  curl -fsSL -o "$ROOT/jdk.tgz" "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse"
  mkdir -p "$JAVA_HOME" && tar -xzf "$ROOT/jdk.tgz" -C "$JAVA_HOME" --strip-components=1 && rm "$ROOT/jdk.tgz"
fi
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"

if [ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
  echo "[2/5] Android 명령줄 도구"
  curl -fsSL -o "$ROOT/cmd.zip" "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
  rm -rf "$ROOT/cmd" && unzip -q "$ROOT/cmd.zip" -d "$ROOT/cmd" && rm "$ROOT/cmd.zip"
  mkdir -p "$ANDROID_HOME/cmdline-tools" && rm -rf "$ANDROID_HOME/cmdline-tools/latest" && mv "$ROOT/cmd/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
fi

echo "[3/5] SDK 사용권 동의 (Android 개발 필수 절차)"
yes | sdkmanager --licenses >/dev/null || true

echo "[4/5] SDK 구성요소"
sdkmanager --install "platform-tools" "platforms;android-37.0" "build-tools;37.0.0" "ndk;27.1.12297006" "cmake;3.22.1" "emulator" "system-images;android-36;aosp_atd;x86_64" >/dev/null

echo "[5/5] 에뮬레이터 AVD"
if ! avdmanager list avd 2>/dev/null | grep -q "Name: careos$"; then
  echo no | avdmanager create avd -n careos -k "system-images;android-36;aosp_atd;x86_64" -d pixel_6 >/dev/null
  # 2코어·7GB 개발 컨테이너에 맞춘 설정 (Google 서비스 없는 가벼운 자동 시험용 이미지 ATD — google_apis 이미지는 CPU 부족으로 시스템이 죽었다)
  printf "hw.ramSize=2048\nvm.heapSize=256\nhw.keyboard=yes\nhw.gpu.enabled=yes\nhw.gpu.mode=swiftshader_indirect\n" >> "$ANDROID_AVD_HOME/careos.avd/config.ini"
fi
# 위치처럼 Google Play 서비스가 필요한 기능 확인용 (선택: CAREOS_GOOGLE_AVD=1). 실행은 CAREOS_AVD=careos-g bash scripts/android-run.sh
if [ "${CAREOS_GOOGLE_AVD:-0}" = "1" ] && ! avdmanager list avd 2>/dev/null | grep -q "Name: careos-g$"; then
  sdkmanager --install "system-images;android-36;google_atd;x86_64" >/dev/null
  echo no | avdmanager create avd -n careos-g -k "system-images;android-36;google_atd;x86_64" -d pixel_6 >/dev/null
  printf "hw.ramSize=2048\nvm.heapSize=256\nhw.keyboard=yes\nhw.gpu.enabled=yes\nhw.gpu.mode=swiftshader_indirect\n" >> "$ANDROID_AVD_HOME/careos-g.avd/config.ini"
fi
echo "완료: source scripts/android-env.sh 후 사용"
