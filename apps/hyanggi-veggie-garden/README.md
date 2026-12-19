# 🥕 향기 채소밭 v2.0 (갤럭시용 안드로이드 APK)

피클 미니앱 **향기 채소밭**(`85d255ca-b466-4700-9821-4c15fceb82d2`)을 스마트폰에 설치하는 안드로이드 앱으로 만든 프로젝트입니다.

- 패키지명: `com.hyanggi.veggiegarden`
- 앱 이름: `향기 채소밭`
- versionCode `1` / versionName `"2.0"`
- minSdk `26` (Android 8.0) / targetSdk `34` (Android 14)
- 완전 오프라인: `assets/index.html` 한 파일과 내장 글꼴(Jua), 아이콘만 들어 있습니다. 인터넷 권한 없음.

## 설치 방법 (갤럭시)

1. `향기_채소밭_v2.0.apk` 파일을 갤럭시로 옮기거나 카카오톡·드라이브 등으로 받습니다.
2. 파일을 눌러 설치할 때 "출처를 알 수 없는 앱 설치"를 한 번 허용합니다.
3. 홈 화면에 생긴 당근 아이콘 **향기 채소밭**을 누르면 실행됩니다.

## 오프라인 WebView 보완 내용

- 피클 서버 호출(`api/tts`)은 안드로이드 앱(`file:///android_asset/...` 또는 `AndroidTTS` 브리지)에서 부르지 않습니다.
- 말하기 소리는 기기 내장 한국어 TTS(`AndroidTTS` 브리지 → `MainActivity.TtsBridge`)로 재생하고, 엔진이 없으면 `speechSynthesis`, 그것도 없으면 안내 토스트로 내려갑니다.
- 밭 상태·수확·미션·별 스티커는 `localStorage`(`veggie.harvested`, `veggie.mission`, `veggie.stars`, `veggie.mode`, `veggie.play`)에 저장하고, 같은 내용을 `veggie.state` 스냅샷으로 한 번 더 남겨 두어 개별 키가 사라져도 복원합니다. `localStorage`가 막힌 환경에서는 메모리 저장소로 오류 없이 대체합니다.
- 첫 터치(pointerdown/touchstart/click/keydown) 때 `AudioContext`를 미리 생성·resume하여 WebView 자동재생 잠금 뒤에도 효과음이 나게 했습니다.
- 뒤로가기 버튼: 채소를 키우는 화면(모달)이 열려 있으면 닫고(`window.hyanggiback()` → `'closed'`), 아니면 앱을 종료합니다.
- WebView 설정: `javaScriptEnabled=true`, `domStorageEnabled=true`, `allowFileAccess=true`, `mediaPlaybackRequiresUserGesture=false`, 상태바/내비게이션 바 연크림색(#FFF6E3), 세로 고정, 외부 URL 이동 차단.
- 런처 아이콘: 연크림 바탕에 당근과 새싹(어댑티브 아이콘 + 레거시 PNG).

## 직접 빌드하기

JDK 17 + Android SDK(platforms;android-34, build-tools;34.0.0) + Gradle 8.7 환경에서:

```bash
gradle assembleDebug
# 결과: app/build/outputs/apk/debug/app-debug.apk
```

## 구조

```
app/src/main/
  AndroidManifest.xml
  java/com/hyanggi/veggiegarden/MainActivity.java
  assets/index.html                  ← 오프라인용으로 보완한 미니앱 페이지
  assets/fonts/Jua-Regular.subset.woff
  res/drawable/ic_launcher_foreground.xml
  res/mipmap-anydpi-v26/ic_launcher*.xml
  res/mipmap-*/ic_launcher*.png
  res/values/{strings,colors,styles}.xml
```
