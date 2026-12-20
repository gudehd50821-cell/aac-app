package com.hyanggi.whaledetective;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.Locale;

/**
 * 고래 탐정: 아니야! 상자 — 오프라인 WebView 앱.
 *
 * - assets/index.html (사용자가 보내온 단일 HTML '고래 탐정: 아니야! 상자')을 연다.
 * - 설정·커스텀 아이템은 WebView localStorage(DOM Storage)에 저장된다.
 * - WebView에는 speechSynthesis가 없는 경우가 많아, 기기 내장 한국어 TTS를
 *   JavaScript 브리지(AndroidTTS)로 연결한다. 페이지는 이 브리지가 있으면
 *   speechSynthesis 대신 이걸 먼저 쓰고, 브리지가 없거나 실패하면 speechSynthesis로 내려간다.
 */
public class MainActivity extends Activity {
    private static final String TAG = "WhaleDetective";
    private static final String START_URL = "file:///android_asset/index.html";
    private static final String SKY_BG = "#EAF6FF";

    private WebView webView;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile boolean ttsDead = false;
    private String pendingText = null;
    private String pendingId = null;
    private double pendingRate = 1.0;
    private int utteranceSeq = 0;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setupWindow();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor(SKY_BG));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.addJavascriptInterface(new TtsBridge(), "AndroidTTS");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // 오프라인 앱 — 내장 자산 밖으로 나가는 이동은 막는다.
                String url = request.getUrl() == null ? "" : request.getUrl().toString();
                return !url.startsWith("file:///android_asset/");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                Log.i(TAG, "page finished: " + url);
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d(TAG, "console: " + m.message() + " (" + m.lineNumber() + ")");
                return true;
            }
        });

        initTts();
        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    private void setupWindow() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor(SKY_BG));
        window.setNavigationBarColor(Color.parseColor("#FFFDF7"));
        int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        window.getDecorView().setSystemUiVisibility(flags);
    }

    /* ---------------- 기기 내장 한국어 TTS ---------------- */

    private void initTts() {
        try {
            tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(int status) {
                    if (status == TextToSpeech.SUCCESS && tts != null) {
                        int r = tts.setLanguage(Locale.KOREA);
                        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                            r = tts.setLanguage(Locale.KOREAN);
                        }
                        if (r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED) {
                            ttsReady = true;
                            ttsDead = false;
                            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                                @Override
                                public void onStart(String utteranceId) {
                                    emitTtsEvent(utteranceId, "start");
                                }

                                @Override
                                public void onDone(String utteranceId) {
                                    emitTtsEvent(utteranceId, "done");
                                }

                                @Override
                                public void onError(String utteranceId) {
                                    emitTtsEvent(utteranceId, "error");
                                }
                            });
                            String t = pendingText, id = pendingId;
                            double rate = pendingRate;
                            pendingText = null;
                            pendingId = null;
                            if (t != null && id != null) {
                                speakNow(t, rate, id);
                            }
                        } else {
                            ttsDead = true;
                            flushPendingError();
                        }
                    } else {
                        ttsDead = true;
                        flushPendingError();
                    }
                }
            });
        } catch (Exception e) {
            ttsDead = true;
            tts = null;
            Log.w(TAG, "TTS init failed", e);
        }
    }

    private void flushPendingError() {
        String id = pendingId;
        pendingText = null;
        pendingId = null;
        if (id != null) {
            emitTtsEvent(id, "error");
        }
    }

    private boolean speakNow(String text, double rate, String id) {
        try {
            tts.setSpeechRate(rate > 0 ? (float) rate : 1.0f);
            tts.setPitch(1.1f);
            int r = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
            return r == TextToSpeech.SUCCESS;
        } catch (Exception e) {
            Log.w(TAG, "TTS speak failed", e);
            return false;
        }
    }

    private void emitTtsEvent(String id, final String event) {
        if (id == null) {
            return;
        }
        final String js = "window.__nativeTtsEvent&&window.__nativeTtsEvent('" + id.replace("'", "") + "','" + event + "');";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            }
        });
    }

    private class TtsBridge {
        /**
         * 페이지의 speak()가 window.AndroidTTS.speak(text, rate)로 호출한다.
         * 엔진이 준비 중이면 마지막 문장을 기억해 두었다가 준비되면 읽는다.
         */
        @JavascriptInterface
        public boolean speak(String text, double rate) {
            if (text == null) {
                return false;
            }
            if (ttsDead || tts == null) {
                return false;
            }
            String id = "whale-" + (++utteranceSeq);
            if (!ttsReady) {
                pendingText = text;
                pendingId = id;
                pendingRate = rate;
                return true;
            }
            return speakNow(text, rate, id);
        }

        @JavascriptInterface
        public void stop() {
            pendingText = null;
            pendingId = null;
            try {
                if (tts != null) {
                    tts.stop();
                }
            } catch (Exception ignored) {
            }
        }
    }

    /* ---------------- 뒤로가기 · 생명주기 ---------------- */

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{if(window.whaledetectiveback)return window.whaledetectiveback();}catch(e){}return 'exit';})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        // 설정/축하 모달이 열려 있으면 페이지만 닫고, 아니면 앱을 끝낸다.
                        if (value != null && value.contains("closed")) {
                            return;
                        }
                        finish();
                    }
                });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        try {
            if (tts != null) {
                tts.stop();
                tts.shutdown();
            }
        } catch (Exception ignored) {
        }
        if (webView != null) {
            try {
                webView.destroy();
            } catch (Exception ignored) {
            }
            webView = null;
        }
        super.onDestroy();
    }
}
