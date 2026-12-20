# 향기 채소밭 — 릴리스 난독화 시 JavaScript 브리지 보존
-keepclassmembers class com.hyanggi.veggiegarden.MainActivity$TtsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
