package kz.karman.app;

import android.content.Context;
import android.content.SharedPreferences;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

/**
 * Резервная копия в Google Диск пользователя.
 * Доступ drive.file: приложение видит только файлы, которые само создало.
 * Один файл перезаписывается каждую неделю (Диск сам хранит прошлые версии около 30 дней).
 */
final class Drive {
    static final String FILE_NAME = "Карман — резервная копия.json";
    private static final List<Scope> SCOPES = Arrays.asList(
            new Scope("https://www.googleapis.com/auth/drive.file"),
            new Scope("https://www.googleapis.com/auth/userinfo.email"));

    /** Нужен повторный вход: Google просит подтвердить доступ. */
    static final class NeedSignIn extends Exception {
        NeedSignIn() { super("Нужно снова войти в Google — нажми «Подключить Google Диск»"); }
    }

    private Drive() { }

    static AuthorizationRequest request() {
        return AuthorizationRequest.builder().setRequestedScopes(SCOPES).build();
    }

    private static SharedPreferences p(Context c) { return Store.p(c); }

    static boolean connected(Context c) { return p(c).getBoolean("drive_on", false); }

    // ---------- снимок данных (его пишет веб-часть, пока приложение открыто) ----------
    static File snapshot(Context c) { return new File(c.getFilesDir(), "snapshot.json"); }

    static boolean saveSnapshot(Context c, String json) {
        if (json == null || json.length() < 20) return false;
        File tmp = new File(c.getFilesDir(), "snapshot.tmp");
        try (OutputStream out = new FileOutputStream(tmp)) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
        return tmp.renameTo(snapshot(c));
    }

    static String status(Context c) {
        try {
            SharedPreferences s = p(c);
            JSONObject o = new JSONObject();
            o.put("connected", s.getBoolean("drive_on", false));
            o.put("email", s.getString("drive_email", ""));
            o.put("lastOk", s.getLong("drive_ok", 0));
            o.put("lastTry", s.getLong("drive_try", 0));
            o.put("lastError", s.getString("drive_err", ""));
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    static void disconnect(Context c) {
        p(c).edit().remove("drive_on").remove("drive_email").remove("drive_file")
                .remove("drive_ok").remove("drive_try").remove("drive_err").apply();
        BackupJob.cancel(c);
    }

    // ---------- доступ (только из фонового потока) ----------
    /** Токен без окна входа. Если Google просит подтверждение — NeedSignIn. */
    static String tokenSilently(Context c) throws Exception {
        AuthorizationResult r = Tasks.await(Identity.getAuthorizationClient(c).authorize(request()), 60, TimeUnit.SECONDS);
        if (r.hasResolution()) throw new NeedSignIn();
        String t = r.getAccessToken();
        if (t == null || t.isEmpty()) throw new Exception("Google не выдал доступ к Диску");
        return t;
    }

    /** Еженедельная копия из фоновой задачи. */
    static void backupInBackground(Context c) {
        if (!connected(c)) return;
        p(c).edit().putLong("drive_try", System.currentTimeMillis()).apply();
        try {
            upload(c, tokenSilently(c));
            ok(c);
        } catch (Exception e) {
            fail(c, human(e));
            if (e instanceof NeedSignIn) {
                Notifier.show(c, 7002, "reports", "Копия в Google Диск не сохранилась",
                        "Нужно снова войти в Google. Открой «Карман» → Настройки → Google Диск.", "#settings");
            }
        }
    }

    static void ok(Context c) {
        p(c).edit().putLong("drive_ok", System.currentTimeMillis()).remove("drive_err").apply();
    }

    static void fail(Context c, String msg) {
        p(c).edit().putLong("drive_try", System.currentTimeMillis()).putString("drive_err", msg).apply();
    }

    static void markConnected(Context c, String email) {
        p(c).edit().putBoolean("drive_on", true).putString("drive_email", email == null ? "" : email).apply();
    }

    /** Понятный текст ошибки. */
    static String human(Throwable e) {
        Throwable t = e;
        if (t instanceof ExecutionException && t.getCause() != null) t = t.getCause();
        if (t instanceof NeedSignIn) return t.getMessage();
        if (t instanceof ApiException) {
            int code = ((ApiException) t).getStatusCode();
            if (code == 10) return "Google Cloud не настроен: проверь Android-клиент OAuth (пакет kz.karman.app и SHA-1 ключа)";
            if (code == 7) return "Нет интернета";
            if (code == 16 || code == 12501) return "Вход в Google отменён";
            return "Google: ошибка " + code;
        }
        if (t instanceof java.net.UnknownHostException || t instanceof java.net.SocketTimeoutException) return "Нет интернета";
        String m = t.getMessage();
        return m == null || m.isEmpty() ? t.getClass().getSimpleName() : m;
    }

    // ---------- Google Drive REST ----------
    static String email(String token) {
        try {
            Resp r = http("GET", "https://www.googleapis.com/oauth2/v3/userinfo", token, null, null, null);
            return r.code == 200 ? new JSONObject(r.text()).optString("email", "") : "";
        } catch (Exception e) {
            return "";
        }
    }

    /** Загрузить снимок: перезаписать наш файл, а если его нет — создать. */
    static void upload(Context c, String token) throws Exception {
        File f = snapshot(c);
        if (!f.exists()) throw new Exception("Нет данных для копии — открой приложение хотя бы раз");
        byte[] data = readAll(new FileInputStream(f));
        String id = p(c).getString("drive_file", null);
        if (id == null) id = find(token);
        if (id != null) {
            // HttpURLConnection не умеет PATCH — Google понимает заголовок X-HTTP-Method-Override
            Resp r = http("POST", "https://www.googleapis.com/upload/drive/v3/files/" + id + "?uploadType=media",
                    token, "application/json", data, "PATCH");
            if (r.code == 404) id = null;
            else if (r.code / 100 != 2) throw new Exception(apiError(r));
        }
        if (id == null) id = create(token, data);
        p(c).edit().putString("drive_file", id).apply();
    }

    /** Скачать копию с Диска в файл restore.json (веб-часть заберёт его сама). */
    static void download(Context c, String token) throws Exception {
        String id = find(token);
        if (id == null) id = p(c).getString("drive_file", null);
        if (id == null) throw new Exception("На Google Диске нет копии «Кармана»");
        Resp r = http("GET", "https://www.googleapis.com/drive/v3/files/" + id + "?alt=media", token, null, null, null);
        if (r.code == 404) throw new Exception("На Google Диске нет копии «Кармана»");
        if (r.code / 100 != 2) throw new Exception(apiError(r));
        try (OutputStream out = new FileOutputStream(new File(c.getFilesDir(), "restore.json"))) {
            out.write(r.body);
        }
        p(c).edit().putString("drive_file", id).apply();
    }

    static String takeRestore(Context c) {
        File f = new File(c.getFilesDir(), "restore.json");
        if (!f.exists()) return "";
        try {
            String s = new String(readAll(new FileInputStream(f)), StandardCharsets.UTF_8);
            //noinspection ResultOfMethodCallIgnored
            f.delete();
            return s;
        } catch (Exception e) {
            return "";
        }
    }

    private static String find(String token) throws Exception {
        String q = "name = '" + FILE_NAME.replace("'", "\\'") + "' and trashed = false";
        Resp r = http("GET", "https://www.googleapis.com/drive/v3/files?spaces=drive&orderBy=modifiedTime%20desc&fields=files(id)&q="
                + URLEncoder.encode(q, "UTF-8"), token, null, null, null);
        if (r.code / 100 != 2) throw new Exception(apiError(r));
        JSONArray files = new JSONObject(r.text()).optJSONArray("files");
        return files != null && files.length() > 0 ? files.getJSONObject(0).getString("id") : null;
    }

    private static String create(String token, byte[] data) throws Exception {
        String b = "karman" + System.currentTimeMillis();
        JSONObject meta = new JSONObject();
        meta.put("name", FILE_NAME);
        meta.put("mimeType", "application/json");
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta + "\r\n--" + b
                + "\r\nContent-Type: application/json\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(data);
        body.write(("\r\n--" + b + "--").getBytes(StandardCharsets.UTF_8));
        Resp r = http("POST", "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
                token, "multipart/related; boundary=" + b, body.toByteArray(), null);
        if (r.code / 100 != 2) throw new Exception(apiError(r));
        return new JSONObject(r.text()).getString("id");
    }

    private static String apiError(Resp r) {
        if (r.code == 401) return "Доступ к Google Диску истёк — подключи заново";
        if (r.code == 403) return "Google Диск запретил доступ (проверь, что Drive API включён в Google Cloud)";
        try {
            String m = new JSONObject(r.text()).getJSONObject("error").optString("message", "");
            if (!m.isEmpty()) return "Google Диск: " + m;
        } catch (Exception ignored) { }
        return "Google Диск: ошибка " + r.code;
    }

    static final class Resp {
        int code;
        byte[] body = new byte[0];
        String text() { return new String(body, StandardCharsets.UTF_8); }
    }

    private static Resp http(String method, String url, String token, String ctype, byte[] body, String override) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(20000);
        h.setReadTimeout(60000);
        h.setRequestMethod(method);
        h.setRequestProperty("Authorization", "Bearer " + token);
        if (override != null) h.setRequestProperty("X-HTTP-Method-Override", override);
        if (body != null) {
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", ctype);
            h.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = h.getOutputStream()) { out.write(body); }
        }
        Resp r = new Resp();
        r.code = h.getResponseCode();
        InputStream in = r.code >= 400 ? h.getErrorStream() : h.getInputStream();
        if (in != null) r.body = readAll(in);
        h.disconnect();
        return r;
    }

    private static byte[] readAll(InputStream in) throws Exception {
        try (InputStream i = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = i.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        }
    }
}
