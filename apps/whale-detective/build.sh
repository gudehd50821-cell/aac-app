#!/usr/bin/env bash
# 고래 탐정: 아니야! 상자 — debug APK 빌드 + 서명/정렬 검증 스크립트
#
# 필요 환경:
#   JAVA_HOME      JDK 17
#   ANDROID_HOME   Android SDK (platforms;android-34, build-tools;34.0.0)
#   GRADLE_BIN     Gradle 8.7 실행 파일 (기본: PATH의 gradle)
#   ANDROID_USER_HOME  (선택) JVM user.home이 비정상인 환경에서는 debug.keystore가 있는 .android 경로 지정
set -euo pipefail
cd "$(dirname "$0")"

: "${JAVA_HOME:?JAVA_HOME (JDK 17) 을 지정하세요}"
: "${ANDROID_HOME:?ANDROID_HOME (Android SDK) 을 지정하세요}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export PATH="$JAVA_HOME/bin:$PATH"
GRADLE_BIN="${GRADLE_BIN:-gradle}"
BUILD_TOOLS="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/34.0.0}"

echo "[1/4] Gradle assembleDebug"
"$GRADLE_BIN" assembleDebug "$@"

APK="app/build/outputs/apk/debug/app-debug.apk"
[ -f "$APK" ] || { echo "APK not found: $APK" >&2; exit 1; }

echo "[2/4] aapt badging"
"$BUILD_TOOLS/aapt" dump badging "$APK" | grep -E "^(package:|sdkVersion|targetSdkVersion|application-label:|launchable-activity:)" || true

echo "[3/4] apksigner verify"
"$BUILD_TOOLS/apksigner" verify --verbose "$APK" | head -5

echo "[4/4] zipalign -c 4"
"$BUILD_TOOLS/zipalign" -c 4 "$APK" && echo "zipalign OK"

echo "SHA-256: $(sha256sum "$APK" | cut -d' ' -f1)"
echo "Size: $(stat -c%s "$APK") bytes"
echo "Done: $APK"
