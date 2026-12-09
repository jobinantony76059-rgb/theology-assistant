package org.theologyassistant.study;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Base64;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Runs about every 15 minutes, even when the app is closed.
 * It asks the chat relay for new messages, unlocks them with the chat code (same method as the app),
 * and shows an alert for messages from the other person. Once a day it also reminds about tasks due soon.
 */
public class ChatCheckWorker extends Worker {

    public ChatCheckWorker(@NonNull Context ctx, @NonNull WorkerParameters params) {
        super(ctx, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(TheoNativePlugin.PREFS, Context.MODE_PRIVATE);
        try {
            JSONObject watch = new JSONObject(prefs.getString("watch", "{}"));
            String device = watch.optString("device", "");
            JSONArray rooms = watch.optJSONArray("rooms");
            SharedPreferences.Editor ed = prefs.edit();
            if (rooms != null) {
                for (int i = 0; i < rooms.length(); i++) {
                    JSONObject r = rooms.getJSONObject(i);
                    try {
                        checkRoom(ctx, prefs, ed, r, device, i);
                    } catch (Exception ignored) {
                        // no internet or relay busy: try again next time
                    }
                }
            }
            remindTasks(ctx, prefs, ed, watch.optJSONArray("tasks"));
            remindFeast(ctx, prefs, ed, watch.optJSONArray("feasts"));
            ed.apply();
        } catch (Exception ignored) {
            // bad saved data: nothing to do
        }
        return Result.success();
    }

    private void checkRoom(Context ctx, SharedPreferences prefs, SharedPreferences.Editor ed, JSONObject r, String device, int n) throws Exception {
        String code = r.getString("code");
        String topic = r.getString("topic");
        String label = r.optString("label", "Private chat");
        String since = prefs.getString("seen_" + code, r.optString("lastId", ""));
        if (since.isEmpty()) since = "1h";
        URL url = new URL("https://ntfy.sh/" + topic + "/json?poll=1&since=" + URLEncoder.encode(since, "UTF-8"));
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        if (c.getResponseCode() != 200) return;
        byte[] key = hkdf(code.getBytes(StandardCharsets.UTF_8), "theo-ai chat v1".getBytes(StandardCharsets.UTF_8), "message key".getBytes(StandardCharsets.UTF_8));
        BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
        String line;
        String lastId = null;
        int count = 0;
        String lastText = null;
        String who = label;
        while ((line = in.readLine()) != null) {
            if (line.trim().isEmpty()) continue;
            JSONObject e = new JSONObject(line);
            if (!"message".equals(e.optString("event"))) continue;
            lastId = e.optString("id", lastId);
            JSONObject m = unlock(key, e.optString("message", ""));
            if (m == null || device.equals(m.optString("from"))) continue;
            String kind = m.optString("kind", "msg");
            String text;
            switch (kind) {
                case "hello": text = "joined the chat"; break;
                case "task": text = "New task: " + m.optJSONObject("task").optString("title", ""); break;
                case "task-update": continue;
                case "task-delete": continue;
                case "react": continue;
                case "signal": continue;
                case "file": text = describeFile(m); break;
                case "voice": text = "🎤 Voice message"; break;
                default: text = m.optString("text", "");
            }
            who = m.optString("name", label);
            lastText = text;
            count++;
        }
        in.close();
        if (lastId != null) ed.putString("seen_" + code, lastId);
        if (count > 0) {
            String title = count == 1 ? who : who + " (" + count + " new)";
            TheoNativePlugin.show(ctx, TheoNativePlugin.CH_CHAT, 1000 + n, title, lastText);
        }
    }

    private static String describeFile(JSONObject m) {
        JSONObject f = m.optJSONObject("file");
        String mime = f == null ? "" : f.optString("mime", "");
        String cap = m.optString("text", "");
        String what = mime.startsWith("image/") ? "📷 Photo" : mime.startsWith("video/") ? "🎬 Video" : "📎 " + (f == null ? "File" : f.optString("name", "File"));
        return cap.isEmpty() ? what : what + ": " + cap;
    }

    /** Once a day: tasks due today or tomorrow that are not done. */
    private void remindTasks(Context ctx, SharedPreferences prefs, SharedPreferences.Editor ed, JSONArray tasks) throws Exception {
        if (tasks == null || tasks.length() == 0) return;
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        String today = f.format(new Date());
        if (today.equals(prefs.getString("reminded", ""))) return;
        if (Calendar.getInstance().get(Calendar.HOUR_OF_DAY) < 7) return; // not at night
        Calendar cal = Calendar.getInstance();
        cal.add(Calendar.DAY_OF_YEAR, 1);
        String tomorrow = f.format(cal.getTime());
        StringBuilder sb = new StringBuilder();
        int n = 0;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.getJSONObject(i);
            String due = t.optString("due", "");
            if (due.equals(today) || due.equals(tomorrow)) {
                if (sb.length() > 0) sb.append("\n");
                sb.append(due.equals(today) ? "Today: " : "Tomorrow: ").append(t.optString("title"));
                n++;
            }
        }
        ed.putString("reminded", today);
        if (n > 0) TheoNativePlugin.show(ctx, TheoNativePlugin.CH_CHAT, 999, n == 1 ? "Task due soon" : n + " tasks due soon", sb.toString());
    }

    /** Once a day (after 6 am): today's feast, solemnity or fast from the Church calendar the app worked out. */
    private void remindFeast(Context ctx, SharedPreferences prefs, SharedPreferences.Editor ed, JSONArray feasts) throws Exception {
        if (feasts == null || feasts.length() == 0) return;
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (today.equals(prefs.getString("feastday", ""))) return;
        if (Calendar.getInstance().get(Calendar.HOUR_OF_DAY) < 6) return;
        ed.putString("feastday", today);
        for (int i = 0; i < feasts.length(); i++) {
            JSONObject f = feasts.getJSONObject(i);
            if (today.equals(f.optString("date"))) {
                TheoNativePlugin.show(ctx, TheoNativePlugin.CH_CHAT, 998, "Today in the Church", f.optString("text"));
                return;
            }
        }
    }

    // ---- Same locking as the app (src/chat/chat.ts): HKDF-SHA256 key, AES-GCM, "T1." + base64(iv + data) ----
    static byte[] hkdf(byte[] ikm, byte[] salt, byte[] info) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(salt, "HmacSHA256"));
        byte[] prk = mac.doFinal(ikm);
        mac.init(new SecretKeySpec(prk, "HmacSHA256"));
        mac.update(info);
        mac.update((byte) 1);
        byte[] okm = mac.doFinal();
        byte[] out = new byte[32];
        System.arraycopy(okm, 0, out, 0, 32);
        return out;
    }

    static JSONObject unlock(byte[] key, String body) {
        if (body == null || !body.startsWith("T1.")) return null;
        try {
            byte[] all = Base64.getDecoder().decode(body.substring(3));
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, all, 0, 12));
            byte[] pt = c.doFinal(all, 12, all.length - 12);
            return new JSONObject(new String(pt, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }
}
