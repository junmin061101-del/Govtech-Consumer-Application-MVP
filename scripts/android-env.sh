# source scripts/android-env.sh — 로컬 Android 개발 환경 변수 (scripts/android-dev-setup.sh 가 만든 경로)
ROOT=${CAREOS_ANDROID_ROOT:-/tmp/careos-android}
export JAVA_HOME="$ROOT/jdk" ANDROID_HOME="$ROOT/sdk" ANDROID_SDK_ROOT="$ROOT/sdk" ANDROID_AVD_HOME="$ROOT/avd" GRADLE_USER_HOME="$ROOT/gradle"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
