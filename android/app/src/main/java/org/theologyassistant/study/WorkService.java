package org.theologyassistant.study;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/** Keeps the app running while Theo AI writes an answer, so leaving the app does not stop it. */
public class WorkService extends Service {

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        TheoNativePlugin.makeChannels(this);
        String text = intent != null && intent.getStringExtra("text") != null ? intent.getStringExtra("text") : "Writing your answer…";
        Notification n = new NotificationCompat.Builder(this, TheoNativePlugin.CH_WORK)
            .setSmallIcon(R.drawable.ic_stat_theo)
            .setContentTitle("Theo AI")
            .setContentText(text)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(TheoNativePlugin.openApp(this))
            .build();
        try {
            ServiceCompat.startForeground(this, 4242, n,
                Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0);
        } catch (Exception e) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
