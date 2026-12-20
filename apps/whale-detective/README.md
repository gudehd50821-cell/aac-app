# 🕵️ 고래 탐정: 아니야! 상자 v1.1 (갤럭시용 안드로이드 APK)

형동님이 보내 주신 단일 HTML 게임 **고래 탐정: 아니야! 상자**를 스마트폰에 설치하는 안드로이드 앱으로 만든 프로젝트입니다.

- 패키지명: `com.hyanggi.whaledetective`
- 앱 이름: `고래 탐정: 아니야! 상자`
- versionCode `2` / versionName `"1.1"` (v1.0 앱 위에 덮어쓰기 업데이트)
- minSdk `26` (Android 8.0) / targetSdk `34` (Android 14)
- 완전 오프라인: `assets/index.html` 한 파일과 런처 아이콘만 들어 있습니다. 인터넷 권한 없음.
- 화면: 세로 고정, 상태바 `#EAF6FF`, 내비게이션 바 `#FFFDF7`

## v1.1 변경점 (v1.0 → v1.1)

- **아빠 확인 버튼 인라인화**: 화면 오른쪽 아래 숨은 `아빠 확인` 도크(`#dadActionBtn`)를 없애고, 모드 1은 3x3 보드와 보기 카드 사이 패널(`#dadInlinePanel`·`#gateBanner`·`#dadWrongBtn`), 모드 2는 상자 아래 버튼(`#dadMysteryBtn`)으로 크게 표시합니다. 잠긴 보기 카드에는 🔒 표시가 붙습니다.
- **상단 힌트 버튼(❓) 추가**: 누르면 현재 문제의 정답 문구를 읽어 주고 틀린 칸/상자를 흔들어 줍니다.
- **모드 1 카테고리 개편**: 숫자 1~9 / 사물 / 사람 / 색깔 4가지. 기존 '고래·상어·탈것'이 '사물(9종)'과 '사람(9종)'으로 나뉘었고, 색깔에 '하양'이 추가되어 '갈색'이 빠졌습니다.
- **모드 2 카테고리 개편**: 전체 / 곤충·바다 / 식재료 / 사물 / 사람 5가지. 상자 안의 '다음 상자' 버튼을 없애고 아빠 확인 버튼이 열기·다음 상자를 겸합니다. '대파'가 '파'로 바뀌었고 사물·사람 9종이 상자 풀에 추가되었습니다.
- **안내 문구 정리**: "아니야!", "이게 뭐예요?" 발화를 유도하는 토스트·TTS 문구가 상황별로 다듬어졌습니다(예: `어? 이거 {정답} 맞지? 히히! 틀렸으면 '아니야!'라고 말해줘!`).
- **화면 최적화**: `100dvh`/`88dvh`, 여백·글자 크기 조정, 틀린 칸에 빨간 점선 테두리와 흔들림 애니메이션(`wrongWiggle`).
- 저장 키(`whale_detective_settings`, `whale_detective_custom_items`)는 v1.0과 동일해 이전 설정·커스텀 아이템이 그대로 이어집니다.

## 설치 방법 (갤럭시)

1. `고래탐정_아니야상자_v1.1.apk` 파일을 구글 드라이브에서 받습니다.
2. 파일을 눌러 설치하면 v1.0 앱 위에 그대로 업데이트됩니다. 처음 설치할 때는 "출처를 알 수 없는 앱 설치"를 한 번 허용합니다.
3. 홈 화면에 생긴 고래·돋보기 아이콘 **고래 탐정: 아니야! 상자**를 누르면 실행됩니다.

## 오프라인 WebView 보완 내용

- **한국어 음성 안내(TTS)**: WebView에는 `speechSynthesis`가 없는 경우가 많아, 기기 내장 한국어 TTS를 `AndroidTTS` 자바스크립트 브리지(`MainActivity.TtsBridge`)로 연결했습니다. 페이지의 `speak()`는 `AndroidTTS.speak(text, rate)` → `speechSynthesis` → 소리 없음 순으로 내려갑니다. TTS 엔진이 아직 초기화 중이면 첫 문장을 기억해 두었다가 준비되면 읽습니다.
- **효과음(Web Audio)**: 첫 터치(`pointerdown`/`touchstart`/`click`/`keydown`) 때 `AudioContext`를 미리 만들고 `resume()`해 WebView 자동재생 잠금 뒤에도 통통·딩동댕·도장 쿵 소리가 나오게 했습니다.
- **저장**: 설정(2인 턴 모드·발화 확인 잠금·TTS·속도·효과음)과 커스텀 상자 아이템은 `localStorage`(`whale_detective_settings`, `whale_detective_custom_items`)에 저장됩니다. 저장소가 막힌 환경에서도 오류 없이 메모리로 동작합니다.
- **뒤로가기 버튼**: 설정·축하 모달이 열려 있으면 닫고(`window.whaledetectiveback()` → `'closed'`), 아니면 앱을 종료합니다.
- **WebView 설정**: `javaScriptEnabled=true`, `domStorageEnabled=true`, `allowFileAccess=true`, `mediaPlaybackRequiresUserGesture=false`, `file:///android_asset/index.html` 로드, 외부 URL 이동 차단, 콘솔 로그 수집.
- **런처 아이콘**: 하늘색(`#E0F2FE`) 바탕에 파란 고래와 주황 돋보기(어댑티브 아이콘 + 레거시 PNG, mdpi~xxxhdpi).
- Android 11+ TTS 패키지 가시성용 `<queries>` 선언(`android.intent.action.TTS_SERVICE`).

## 직접 빌드하기

JDK 17 + Android SDK(`platforms;android-34`, `build-tools;34.0.0`) + Gradle 8.7 + AGP 8.5.2 환경에서:

```bash
JAVA_HOME=/path/to/jdk17 \
ANDROID_HOME=/path/to/android-sdk \
GRADLE_BIN=/path/to/gradle-8.7/bin/gradle \
bash build.sh
# 결과: app/build/outputs/apk/debug/app-debug.apk
```

`build.sh`는 환경 변수를 확인하고 debug APK를 빌드한 뒤 `aapt`·`apksigner verify`·`zipalign -c 4` 검증 결과를 출력합니다.
이 작업 환경처럼 JVM `user.home`이 비정상(`?`)인 경우에는 `ANDROID_USER_HOME=<...>/.android`를 지정하고 Gradle JVM 인자에 `-Duser.home=/workspace`를 넣어야 debug keystore 경로가 잡힙니다.

## 구조

```
app/src/main/
  AndroidManifest.xml
  java/com/hyanggi/whaledetective/MainActivity.java
  assets/index.html                  ← 보내 주신 v1.1 HTML에서 코드 펜스만 벗기고 TTS 브리지·첫 터치 오디오·뒤로가기 훅을 추가
  res/drawable-xxxhdpi/ic_launcher_foreground.png
  res/mipmap-anydpi-v26/ic_launcher*.xml
  res/mipmap-*/ic_launcher*.png
  res/values/{strings,colors,styles}.xml
tools/test_whale_android.js          ← jsdom 검증 스크립트 (PASS 103 / FAIL 0)
build.sh                             ← debug APK 빌드·검증 스크립트
```
