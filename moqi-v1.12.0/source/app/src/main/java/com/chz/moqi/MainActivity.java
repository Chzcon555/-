package com.chz.moqi;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public class MainActivity extends Activity {
    public static final int REQ_PICK = 3001;
    public static final int REQ_NOTI = 3002;
    public static final int REQ_PICK_STYLE = 3003;
    public static final int REQ_VOICE = 3004;
    public static final int REQ_MIC = 3005;
    private WebView web;
    private Bridge bridge;
    public static MainActivity inst;
    private boolean pendingVoice = false;
    private SpeechRecognizer sr;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        inst = this;
        Notifier.ensureChannels(this);

        Window w = getWindow();
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.parseColor("#F7F5FC"));
        w.setNavigationBarColor(Color.parseColor("#F7F5FC"));
        if (Build.VERSION.SDK_INT >= 23) {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            w.getDecorView().setSystemUiVisibility(flags);
        }

        web = new WebView(this) {
            @Override
            public android.view.ActionMode startActionMode(android.view.ActionMode.Callback callback) {
                return null; // 关闭系统浮动菜单，改用应用内的颜色批注条
            }

            @Override
            public android.view.ActionMode startActionMode(android.view.ActionMode.Callback callback, int type) {
                return null;
            }
        };
        web.setBackgroundColor(Color.parseColor("#F7F5FC"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setLoadsImagesAutomatically(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(false);

        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)));
                    } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (Build.VERSION.SDK_INT >= 33) {
                    if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTI);
                    }
                }
            }
        });

        bridge = new Bridge(this, web);
        web.addJavascriptInterface(bridge, "Native");
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.__back ? window.__back() : 'exit'", value -> {
            String v = value == null ? "" : value.replace("\"", "");
            if ("exit".equals(v)) {
                moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_PICK && res == RESULT_OK && data != null && data.getData() != null) {
            bridge.readPicked(data.getData());
        }
        if (req == REQ_PICK_STYLE && res == RESULT_OK && data != null) {
            java.util.ArrayList<android.net.Uri> list = new java.util.ArrayList<>();
            android.content.ClipData cd = data.getClipData();
            if (cd != null) {
                for (int i = 0; i < cd.getItemCount(); i++) {
                    android.net.Uri u = cd.getItemAt(i).getUri();
                    if (u != null) list.add(u);
                }
            } else if (data.getData() != null) {
                list.add(data.getData());
            }
            if (!list.isEmpty()) bridge.readStyleUris(list);
            else Toast.makeText(this, "没有选中文件", Toast.LENGTH_SHORT).show();
        }
        if (req == REQ_VOICE) {
            /* 部分 ROM（小米/华为/荣耀）在用户说完后仍回 RESULT_CANCELED，但 EXTRA_RESULTS 里有字；
               也有回 RESULT_OK 但没字的。所以只认「有没有结果」，不看 resultCode。 */
            java.util.ArrayList<String> r = null;
            if (data != null) {
                try {
                    r = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                } catch (Exception ignored) {}
            }
            if (r != null && !r.isEmpty() && r.get(0) != null && r.get(0).trim().length() > 0) {
                js("window.__onVoice && window.__onVoice(" + org.json.JSONObject.quote(r.get(0)) + ")");
            } else if (data != null) {
                js("window.__onVoiceFail && window.__onVoiceFail('empty')");
            }
            // data == null 视为用户主动取消，不打扰
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] grants) {
        super.onRequestPermissionsResult(req, perms, grants);
        if (req == REQ_NOTI) {
            boolean ok = grants.length > 0 && grants[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            js("window.__onPerm && window.__onPerm(" + ok + ")");
            if (!ok) Toast.makeText(this, "没有通知权限，后台完成后不会提醒", Toast.LENGTH_LONG).show();
        }
        if (req == REQ_MIC) {
            boolean ok = grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED;
            boolean go = pendingVoice;
            pendingVoice = false;
            if (ok && go) launchRecognizer();
            else if (!ok) {
                toast("没有麦克风权限，去「系统设置 → 应用 → 墨栖 → 权限」里打开麦克风", true);
                js("window.__onVoiceFail && window.__onVoiceFail('denied')");
            }
        }
    }

    /* ---------- 语音输入 ---------- */
    private void toast(final String msg, final boolean longTime) {
        runOnUiThread(() -> Toast.makeText(this, msg, longTime ? Toast.LENGTH_LONG : Toast.LENGTH_SHORT).show());
    }

    /** Bridge.startVoice() 的落点：可能在 JavaBridge 线程，统一切回主线程 */
    public void startVoiceFlow() {
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 23
                    && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                pendingVoice = true;
                requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                return;
            }
            launchRecognizer();
        });
    }

    /** 先走系统识别界面（有 UI、可改字）；没有识别器就退回进程内识别 */
    private void launchRecognizer() {
        try {
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            fillVoiceExtras(i);
            if (i.resolveActivity(getPackageManager()) == null) {
                startInAppVoice();
                return;
            }
            startActivityForResult(i, REQ_VOICE);
        } catch (Exception e) {
            startInAppVoice();
        }
    }

    private void fillVoiceExtras(Intent i) {
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "zh-CN");
        i.putExtra(RecognizerIntent.EXTRA_PROMPT, "开始念，停顿几秒自动结束");
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
    }

    /** 兜底：不跳界面，直接用系统 RecognitionService 听，结果同样回 __onVoice */
    private void startInAppVoice() {
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            toast("没有麦克风权限，无法语音输入", true);
            js("window.__onVoiceFail && window.__onVoiceFail('denied')");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            toast("这台设备没有可用的语音识别服务，请用输入法上的麦克风键", true);
            js("window.__onVoiceFail && window.__onVoiceFail('unavailable')");
            return;
        }
        try {
            stopInAppVoice();
            sr = SpeechRecognizer.createSpeechRecognizer(this);
            sr.setRecognitionListener(new RecognitionListener() {
                public void onReadyForSpeech(Bundle p) { toast("请说话…", false); }
                public void onBeginningOfSpeech() {}
                public void onRmsChanged(float v) {}
                public void onBufferReceived(byte[] b) {}
                public void onEndOfSpeech() {}
                public void onPartialResults(Bundle b) {}
                public void onEvent(int t, Bundle b) {}

                public void onError(int code) {
                    stopInAppVoice();
                    String why;
                    switch (code) {
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: why = "denied"; break;
                        case SpeechRecognizer.ERROR_NO_MATCH: why = "empty"; break;
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: why = "empty"; break;
                        default: why = "error:" + code;
                    }
                    js("window.__onVoiceFail && window.__onVoiceFail(" + org.json.JSONObject.quote(why) + ")");
                }

                public void onResults(Bundle b) {
                    stopInAppVoice();
                    java.util.ArrayList<String> r = b == null ? null
                            : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (r != null && !r.isEmpty() && r.get(0) != null && r.get(0).trim().length() > 0) {
                        js("window.__onVoice && window.__onVoice(" + org.json.JSONObject.quote(r.get(0)) + ")");
                    } else {
                        js("window.__onVoiceFail && window.__onVoiceFail('empty')");
                    }
                }
            });
            Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            fillVoiceExtras(i);
            sr.startListening(i);
        } catch (Exception e) {
            stopInAppVoice();
            toast("语音识别启动失败：" + e.getMessage(), true);
            js("window.__onVoiceFail && window.__onVoiceFail('error:start')");
        }
    }

    private void stopInAppVoice() {
        if (sr != null) {
            try { sr.stopListening(); } catch (Exception ignored) {}
            try { sr.cancel(); } catch (Exception ignored) {}
            try { sr.destroy(); } catch (Exception ignored) {}
            sr = null;
        }
    }

    @Override
    protected void onDestroy() {
        stopInAppVoice();
        super.onDestroy();
    }

    public void js(final String code) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }

    public Activity activity() { return this; }
}
