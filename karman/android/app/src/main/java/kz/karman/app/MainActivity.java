package kz.karman.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.CancellationSignal;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.speech.RecognizerIntent;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** Главный экран: веб-интерфейс «Кармана» внутри WebView + мост к Android. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final int REQ_FILE = 1, REQ_VOICE = 2, REQ_PERM = 3, REQ_DRIVE = 4;

    static volatile MainActivity current;

    WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private volatile String driveAction;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        current = this;
        Notifier.channels(this);

        web = new WebView(this);
        web.setBackgroundColor(0xFF0D1117);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setTextZoom(100);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openExternal(u.toString());
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                return showChooser(callback, params);
            }
        });

        web.addJavascriptInterface(new NativeBridge(this), "KarmanNative");
        Shared.capture(this, getIntent());
        web.loadUrl(START + safeRoute(getIntent()));

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_PERM);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (Shared.capture(this, intent)) js("window.__karmanNative && window.__karmanNative.onShared()");
        String route = safeRoute(intent);
        if (!route.isEmpty()) js("location.hash = " + JSONObject.quote(route));
    }

    @Override
    protected void onResume() {
        super.onResume();
        current = this;
        js("window.__karmanNative && window.__karmanNative.onResume()");
    }

    @Override
    protected void onPause() {
        super.onPause();
        js("window.__karmanNative && window.__karmanNative.onPause()");
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /** Маршрут из уведомления или виджета, только безопасные символы. */
    static String safeRoute(Intent intent) {
        if (intent == null) return "";
        String r = intent.getStringExtra("route");
        if (r == null || !r.matches("#[a-z0-9-]{1,40}")) return "";
        return r;
    }

    void js(final String code) {
        if (web == null) return;
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    /** Вызывается сервисом уведомлений, когда приложение открыто. */
    static void deliverPush() {
        MainActivity a = current;
        if (a != null) a.js("window.__karmanNative && window.__karmanNative.onPush()");
    }

    void openExternal(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception ignored) { }
    }

    // ---------- Выбор файла и камера ----------
    private boolean showChooser(ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = callback;
        cameraUri = null;

        boolean images = false;
        String[] types = params.getAcceptTypes();
        if (types != null) for (String t : types) if (t != null && t.startsWith("image")) images = true;

        Intent pick;
        try { pick = params.createIntent(); } catch (Exception e) { pick = new Intent(Intent.ACTION_GET_CONTENT).setType("*/*"); }
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        Intent chooser = Intent.createChooser(pick, images ? "Фото чека" : "Выбери файл");

        if (images) {
            try {
                File dir = new File(getCacheDir(), "camera");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File f = new File(dir, "receipt_" + System.currentTimeMillis() + ".jpg");
                cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
            } catch (Exception e) { cameraUri = null; }
        }
        try {
            startActivityForResult(chooser, REQ_FILE);
            return true;
        } catch (ActivityNotFoundException e) {
            fileCallback = null;
            return false;
        }
    }

    // ---------- QR-код чека ----------
    /** Сканер Google Play (без разрешения на камеру). Результат уходит в JS: onQr(текст, ошибка). */
    void scanQr() {
        try {
            GmsBarcodeScannerOptions opts = new GmsBarcodeScannerOptions.Builder()
                    .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                    .enableAutoZoom()
                    .build();
            GmsBarcodeScanning.getClient(this, opts).startScan()
                    .addOnSuccessListener(b -> js("window.__karmanNative && window.__karmanNative.onQr(" + JSONObject.quote(b.getRawValue() == null ? "" : b.getRawValue()) + ", null)"))
                    .addOnCanceledListener(() -> js("window.__karmanNative && window.__karmanNative.onQr(null, 'cancel')"))
                    .addOnFailureListener(e -> js("window.__karmanNative && window.__karmanNative.onQr(null, " + JSONObject.quote(String.valueOf(e.getMessage())) + ")"));
        } catch (Throwable t) {
            js("window.__karmanNative && window.__karmanNative.onQr(null, " + JSONObject.quote(t.toString()) + ")");
        }
    }

    // ---------- Текст страницы чека с сайта ОФД ----------
    private static final Pattern RECEIPT_TEXT = Pattern.compile("итог|сумма|₸|тенге|kzt|фискальн", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private WebView pageWeb;
    private final Handler handler = new Handler(Looper.getMainLooper());

    /** Открывает страницу в невидимом окне, ждёт, пока она дорисуется, и отдаёт её текст в JS: onPageText(текст). */
    void loadPageText(final String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) { deliverPage(null, ""); return; }
        if (pageWeb != null) deliverPage(pageWeb, "");
        final WebView w = new WebView(this);
        pageWeb = w;
        w.getSettings().setJavaScriptEnabled(true);
        w.getSettings().setDomStorageEnabled(true);
        w.setAlpha(0f);
        w.setFocusable(false);
        addContentView(w, new ViewGroup.LayoutParams(2, 2));
        final int[] tries = {0};
        final Runnable[] poll = new Runnable[1];
        poll[0] = () -> {
            if (pageWeb != w) return;
            w.evaluateJavascript("(function(){return document.body ? document.body.innerText : ''})()", v -> {
                String text = "";
                try { if (v != null && !"null".equals(v)) text = new JSONArray("[" + v + "]").getString(0); } catch (Exception ignored) { }
                boolean ok = text.length() > 120 && RECEIPT_TEXT.matcher(text).find();
                if (ok || ++tries[0] >= 8) deliverPage(w, text);
                else handler.postDelayed(poll[0], 1500);
            });
        };
        w.setWebViewClient(new WebViewClient() {
            boolean started = false;
            @Override
            public void onPageFinished(WebView view, String u) {
                if (started) return;
                started = true;
                handler.postDelayed(poll[0], 1500);
            }
        });
        handler.postDelayed(() -> { if (pageWeb == w) deliverPage(w, ""); }, 22000);
        w.loadUrl(url);
    }

    private void deliverPage(WebView w, String text) {
        if (w != null) {
            if (pageWeb != w) return;
            pageWeb = null;
            try {
                if (w.getParent() instanceof ViewGroup) ((ViewGroup) w.getParent()).removeView(w);
                w.destroy();
            } catch (Exception ignored) { }
        }
        js("window.__karmanNative && window.__karmanNative.onPageText(" + JSONObject.quote(text == null ? "" : text) + ")");
    }

    // ---------- Голосовой ввод ----------
    void startVoice() {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU");
        i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Например: такси две тысячи наличными");
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        try {
            startActivityForResult(i, REQ_VOICE);
        } catch (ActivityNotFoundException e) {
            js("window.__karmanNative && window.__karmanNative.onVoice(null)");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK) {
                if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                    result = new Uri[]{data.getClipData().getItemAt(0).getUri()};
                } else if (data != null && data.getData() != null) {
                    result = new Uri[]{data.getData()};
                } else if (cameraUri != null) {
                    result = new Uri[]{cameraUri};
                }
            }
            if (fileCallback != null) fileCallback.onReceiveValue(result);
            fileCallback = null;
        } else if (requestCode == REQ_VOICE) {
            String text = null;
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<String> r = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (r != null && !r.isEmpty()) text = r.get(0);
            }
            js("window.__karmanNative && window.__karmanNative.onVoice(" + (text == null ? "null" : JSONObject.quote(text)) + ")");
        } else if (requestCode == REQ_DRIVE) {
            final String action = driveAction == null ? "connect" : driveAction;
            driveAction = null;
            if (resultCode != RESULT_OK) { sendDrive(action, false, "Вход в Google отменён", false); return; }
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data);
                final String token = r.getAccessToken();
                new Thread(() -> driveRun(action, token, false)).start();
            } catch (Exception e) {
                sendDrive(action, false, Drive.human(e), false);
            }
        }
    }

    // ---------- Google Диск ----------
    /** action: connect | backup | restore. silent — без окон и сообщений (автокопия при запуске). */
    void driveStart(final String action, final boolean silent) {
        new Thread(() -> {
            if ("backup".equals(action)) Store.p(this).edit().putLong("drive_try", System.currentTimeMillis()).apply();
            try {
                final AuthorizationResult r = Tasks.await(Identity.getAuthorizationClient(this).authorize(Drive.request()), 60, TimeUnit.SECONDS);
                if (r.hasResolution()) {
                    if (silent) {
                        Drive.fail(this, new Drive.NeedSignIn().getMessage());
                        sendDrive(action, false, null, true);
                        return;
                    }
                    driveAction = action;
                    runOnUiThread(() -> {
                        try {
                            startIntentSenderForResult(r.getPendingIntent().getIntentSender(), REQ_DRIVE, null, 0, 0, 0);
                        } catch (Exception e) {
                            sendDrive(action, false, "Не удалось открыть вход Google: " + e.getMessage(), false);
                        }
                    });
                    return;
                }
                driveRun(action, r.getAccessToken(), silent);
            } catch (Exception e) {
                String msg = Drive.human(e);
                if (!"restore".equals(action)) Drive.fail(this, msg);
                sendDrive(action, false, msg, silent);
            }
        }).start();
    }

    /** Фоновый поток: сам обмен с Google Диском. */
    private void driveRun(String action, String token, boolean silent) {
        try {
            if (token == null || token.isEmpty()) throw new Exception("Google не выдал доступ к Диску");
            if ("restore".equals(action)) {
                Drive.download(this, token);
            } else {
                if ("connect".equals(action)) Drive.markConnected(this, Drive.email(token));
                Drive.upload(this, token);
                Drive.ok(this);
                BackupJob.schedule(this);
            }
            sendDrive(action, true, null, silent);
        } catch (Exception e) {
            String msg = Drive.human(e);
            if (!"restore".equals(action)) Drive.fail(this, msg);
            sendDrive(action, false, msg, silent);
        }
    }

    private void sendDrive(String action, boolean ok, String error, boolean silent) {
        try {
            JSONObject o = new JSONObject(Drive.status(this));
            o.put("action", action);
            o.put("ok", ok);
            o.put("silent", silent);
            if (error != null) o.put("error", error);
            js("window.__karmanNative && window.__karmanNative.onDrive && window.__karmanNative.onDrive(" + JSONObject.quote(o.toString()) + ")");
        } catch (Exception ignored) { }
    }

    // ---------- Отпечаток пальца ----------
    boolean bioAvailable() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                BiometricManager bm = getSystemService(BiometricManager.class);
                return bm != null && bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS;
            }
            if (Build.VERSION.SDK_INT == 29) {
                BiometricManager bm = getSystemService(BiometricManager.class);
                //noinspection deprecation
                return bm != null && bm.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
            }
        } catch (Exception ignored) { }
        return false;
    }

    void bioAuth() {
        if (Build.VERSION.SDK_INT < 29) { bio(false, "На этом телефоне вход по отпечатку не поддерживается"); return; }
        try {
            BiometricPrompt.Builder b = new BiometricPrompt.Builder(this)
                    .setTitle("Карман")
                    .setSubtitle("Вход по отпечатку пальца")
                    .setNegativeButton("PIN-код", getMainExecutor(), (d, w) -> bio(false, null));
            if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK);
            b.build().authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    bio(true, null);
                }

                @Override
                public void onAuthenticationError(int code, CharSequence msg) {
                    boolean quiet = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                            || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                            || code == 13; // нажата кнопка «PIN-код» (константа скрыта в Android API)
                    bio(false, quiet || msg == null ? null : msg.toString());
                }
            });
        } catch (Exception e) {
            bio(false, "Не удалось запустить вход по отпечатку");
        }
    }

    private void bio(boolean ok, String msg) {
        js("window.__karmanNative && window.__karmanNative.onBio && window.__karmanNative.onBio(" + ok + "," + (msg == null ? "null" : JSONObject.quote(msg)) + ")");
    }
}
