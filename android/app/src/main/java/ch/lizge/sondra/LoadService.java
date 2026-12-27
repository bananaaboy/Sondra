package ch.lizge.sondra;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps Sondra running while something is being downloaded (1.3.16).
 *
 * Android freezes an app soon after it leaves the screen; a film of twenty
 * minutes then stood still at the first message that was answered. A
 * foreground service of type `dataSync`, as „Quellen“ has one for chapters,
 * with a wake lock for the screen going dark. It lives exactly as long as a
 * download does ({@link #begin}, {@link #end}).
 */
public final class LoadService extends Service {
    private static final String CHANNEL = "sondra_laden";
    private static final int NOTIFICATION_ID = 4720;

    private static int open;
    /** Asked for; `up` once it called startForeground — only then may it be stopped (Android ends the app otherwise). */
    private static boolean asked;
    private static boolean up;
    private static PowerManager.WakeLock awake;

    /** One more download runs. */
    static synchronized void begin(Context context) {
        open++;
        if (asked) return;
        asked = true;
        Context app = context.getApplicationContext();
        try {
            ContextCompat.startForegroundService(app, new Intent(app, LoadService.class));
        } catch (RuntimeException e) {
            // Not allowed from the background: the download goes on as far as Android lets it.
            asked = false;
            Log.w(MainActivity.TAG, "Dienst zum Laden nicht gestartet: " + e.getClass().getSimpleName());
        }
    }

    /** One download fewer; with the last one the service goes. */
    static synchronized void end(Context context) {
        open = Math.max(0, open - 1);
        if (open == 0 && up) quit(context.getApplicationContext());
    }

    static synchronized boolean isUp() {
        return up;
    }

    private static synchronized void quit(Context context) {
        up = false;
        asked = false;
        letSleep();
        context.stopService(new Intent(context, LoadService.class));
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(),
                    Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0);
        } catch (RuntimeException e) {
            Log.w(MainActivity.TAG, "Vordergrund zum Laden nicht erlaubt: " + e.getClass().getSimpleName());
            synchronized (LoadService.class) {
                asked = false;
            }
            stopSelf();
            return START_NOT_STICKY;
        }
        synchronized (LoadService.class) {
            up = true;
            asked = true;
            keepAwake(this);
            // The last download may have ended before the service came up.
            if (open == 0) quit(getApplicationContext());
        }
        return START_NOT_STICKY;
    }

    /**
     * Android 15 gives this kind of service six hours a day and ends the app if it stays after being told so. The
     * download itself goes on, as far as Android lets it.
     */
    @Override
    public void onTimeout(int startId, int fgsType) {
        Log.w(MainActivity.TAG, "Dienst zum Laden: Zeit abgelaufen");
        quit(getApplicationContext());
        stopSelf();
    }

    @SuppressLint("WakelockTimeout")
    private static void keepAwake(Context context) {
        if (awake != null && awake.isHeld()) return;
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (power == null) return;
        awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Sondra:Laden");
        awake.setReferenceCounted(false);
        awake.acquire(6 * 60 * 60 * 1000L);
    }

    private static void letSleep() {
        try {
            if (awake != null && awake.isHeld()) awake.release();
        } catch (RuntimeException ignored) {
            // Ran out by itself meanwhile.
        }
        awake = null;
    }

    private Notification notification() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Laden im Hintergrund", NotificationManager.IMPORTANCE_MIN));
        }
        Intent front = getPackageManager().getLaunchIntentForPackage(getPackageName());
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("Sondra lädt herunter")
                .setContentText("Läuft weiter, auch wenn Sie das Handy weglegen.")
                .setOngoing(true)
                .setSilent(true)
                .setPriority(NotificationCompat.PRIORITY_MIN);
        if (front != null) {
            builder.setContentIntent(PendingIntent.getActivity(this, 3, front, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        return builder.build();
    }
}
