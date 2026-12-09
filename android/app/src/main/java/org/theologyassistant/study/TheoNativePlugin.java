package org.theologyassistant.study;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.TimeUnit;

/**
 * Small bridge between the app and Android:
 *  - alerts (notifications) for new chat messages, tasks and finished AI answers,
 *  - a "keep working" service so an answer keeps being written when the app is in the background,
 *  - a check every 15 minutes for new private-chat messages, even when the app is closed.
 */
@CapacitorPlugin(
    name = "TheoNative",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class TheoNativePlugin extends Plugin {

    static final String CH_CHAT = "chat";
    static final String CH_AI = "ai";
    static final String CH_WORK = "work";
    static final String PREFS = "theo_watch";
    static final String WORK_NAME = "theo-chat-check";

    static void makeChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CH_CHAT, "Private chat and tasks", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(CH_AI, "Finished answers", NotificationManager.IMPORTANCE_DEFAULT));
        NotificationChannel work = new NotificationChannel(CH_WORK, "Writing an answer", NotificationManager.IMPORTANCE_LOW);
        work.setShowBadge(false);
        nm.createNotificationChannel(work);
    }

    static PendingIntent openApp(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean canNotify(Context ctx) {
        return Build.VERSION.SDK_INT < 33
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    static void show(Context ctx, String channel, int id, String title, String body) {
        if (!canNotify(ctx)) return;
        makeChannels(ctx);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_theo)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(openApp(ctx))
            .setPriority(CH_CHAT.equals(channel) ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT);
        try {
            NotificationManagerCompat.from(ctx).notify(id, b.build());
        } catch (SecurityException ignored) {
            // permission was turned off
        }
    }

    @Override
    public void load() {
        makeChannels(getContext());
    }

    @PluginMethod
    public void requestNotify(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject r = new JSObject();
            r.put("granted", true);
            call.resolve(r);
        } else {
            requestPermissionForAlias("notifications", call, "notifyPermsDone");
        }
    }

    @PermissionCallback
    private void notifyPermsDone(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(r);
    }

    @PluginMethod
    public void notify(PluginCall call) {
        String channel = "ai".equals(call.getString("kind")) ? CH_AI : CH_CHAT;
        show(getContext(), channel, call.getInt("id", (int) (System.currentTimeMillis() % 100000)), call.getString("title", "Theo AI"), call.getString("body", ""));
        call.resolve();
    }

    @PluginMethod
    public void startWork(PluginCall call) {
        Intent i = new Intent(getContext(), WorkService.class);
        i.putExtra("text", call.getString("text", "Writing your answer…"));
        try {
            ContextCompat.startForegroundService(getContext(), i);
        } catch (Exception ignored) {
            // Android may refuse when the app is already in the background; the answer still continues while it can.
        }
        call.resolve();
    }

    @PluginMethod
    public void stopWork(PluginCall call) {
        getContext().stopService(new Intent(getContext(), WorkService.class));
        call.resolve();
    }

    /** Save the list of chats (and tasks) to check in the background, and start or stop the 15-minute check. */
    @PluginMethod
    public void setWatch(PluginCall call) {
        String json = call.getString("json", "");
        boolean any = call.getBoolean("any", false);
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("watch", json).apply();
        WorkManager wm = WorkManager.getInstance(getContext());
        if (any) {
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(ChatCheckWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
            wm.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, req);
        } else {
            wm.cancelUniqueWork(WORK_NAME);
        }
        call.resolve();
    }

    /** The app is on screen again: messages it shows itself should not be announced again by the background check. */
    @PluginMethod
    public void markSeen(PluginCall call) {
        String code = call.getString("code");
        String id = call.getString("id");
        if (code != null && id != null) {
            getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("seen_" + code, id).apply();
        }
        call.resolve();
    }
}
