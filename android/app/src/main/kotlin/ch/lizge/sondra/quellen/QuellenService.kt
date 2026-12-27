package ch.lizge.sondra.quellen

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps Sondra running while chapters come down (4.12.2026: „es lädt nicht richtig runter“).
 *
 * Without it, Android freezes an app soon after it leaves the screen (a cached
 * process gets no CPU, and from Android 12 on it is frozen outright): a queue of
 * chapters stopped as soon as the phone was put away, and the page reads came back
 * as timeouts. A foreground service of type `dataSync` — what Mihon's download job
 * is too — with a notification showing the chapter and its pages, and „Abbrechen“.
 * A partial wake lock keeps the CPU on with the screen off; both end with the queue.
 */
class QuellenService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            QuellenDownloads.cancel(null)
            return START_NOT_STICKY
        }
        try {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification(this),
                if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0,
            )
        } catch (e: Exception) {
            // Started from the background, or the system refused: the queue goes on as far as Android lets it.
            Log.w(TAG, "Vordergrund nicht erlaubt: ${e.message}")
            stopSelf()
            return START_NOT_STICKY
        }
        foreground = true
        hold(this)
        // The queue may have run out before the service came up; stopping it only now, after startForeground, never trips Android.
        if (open() == 0) finish(this)
        return START_NOT_STICKY
    }

    /**
     * Android 15 gives a service of this type six hours a day; one that stays after being told ends the whole app. The
     * queue goes on as far as Android lets it.
     */
    override fun onTimeout(startId: Int, fgsType: Int) {
        Log.w(TAG, "Dienst: Zeit abgelaufen")
        stopSelf()
    }

    override fun onDestroy() {
        release()
        running = false
        foreground = false
        super.onDestroy()
    }

    companion object {
        private const val TAG = "SondraQuellen"
        private const val CHANNEL = "quellen"
        private const val NOTIFICATION_ID = 4711
        private const val ACTION_CANCEL = "ch.lizge.sondra.quellen.ABBRECHEN"

        /** Asked for; `foreground` once it called startForeground — only then may it be stopped. */
        @Volatile private var running = false
        @Volatile private var foreground = false
        @Volatile private var lastNotified = 0L
        private var wakeLock: PowerManager.WakeLock? = null

        private fun open() = QuellenDownloads.jobs().count { it.state == "queued" || it.state == "running" }

        /** After every change of a job: start the service with the first chapter, keep the notification current, stop with the last. */
        fun changed(context: Context) {
            val app = context.applicationContext
            if (open() > 0) {
                if (!running) {
                    running = true
                    try {
                        ContextCompat.startForegroundService(app, Intent(app, QuellenService::class.java))
                    } catch (e: Exception) {
                        running = false
                        Log.w(TAG, "Dienst nicht gestartet: ${e.message}")
                    }
                    return
                }
                // A notification per page would be too many; twice a second is enough to see it move.
                val now = SystemClock.elapsedRealtime()
                if (now - lastNotified < 500) return
                lastNotified = now
                post(app)
            } else if (running && foreground) {
                finish(app)
            }
        }

        private fun finish(context: Context) {
            running = false
            foreground = false
            release()
            context.stopService(Intent(context, QuellenService::class.java))
            summary(context)
        }

        @SuppressLint("WakelockTimeout")
        @Synchronized
        private fun hold(context: Context) {
            if (wakeLock?.isHeld == true) return
            val power = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Sondra:Quellen").apply {
                setReferenceCounted(false)
                // Renewed with every start; a queue longer than three hours keeps going as far as Android lets it.
                acquire(3 * 60 * 60 * 1000L)
            }
        }

        @Synchronized
        private fun release() {
            runCatching { wakeLock?.takeIf { it.isHeld }?.release() }
            wakeLock = null
        }

        private fun channel(context: Context): NotificationManager? {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return null
            if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL) == null) {
                manager.createNotificationChannel(NotificationChannel(CHANNEL, "Kapitel laden", NotificationManager.IMPORTANCE_LOW))
            }
            return manager
        }

        private fun canPost(context: Context) =
            Build.VERSION.SDK_INT < 33 ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        private fun openApp(context: Context): PendingIntent {
            val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
                ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://sondra.lizge.ch/#lesen"))
            return PendingIntent.getActivity(context, 1, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        private fun notification(context: Context): android.app.Notification {
            channel(context)
            val jobs = QuellenDownloads.jobs()
            val waiting = jobs.count { it.state == "queued" || it.state == "running" }
            // Several chapters may load at once: the first named, the pages of all of them counted together.
            val running = jobs.filter { it.state == "running" }
            val first = running.firstOrNull()
            val cancel = PendingIntent.getService(
                context,
                2,
                Intent(context, QuellenService::class.java).setAction(ACTION_CANCEL),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val builder = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(if (waiting == 1) "Lädt ein Kapitel" else "Lädt $waiting Kapitel")
                .setContentText(
                    when {
                        first == null -> "Wartet …"
                        // 1.2.18: straight to Drive, and Drive cannot take it yet (signed out, page asleep).
                        running.all { it.detail == "drive-wait" } -> "Wartet auf Google Drive"
                        else -> "${first.mangaTitle} · ${first.chapter.name}" + if (running.size > 1) " und ${running.size - 1} weitere" else ""
                    },
                )
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setSilent(true)
                .setContentIntent(openApp(context))
                .addAction(0, "Abbrechen", cancel)
            val pages = running.sumOf { it.pages }
            if (pages > 0) builder.setProgress(pages, running.sumOf { it.page }, false)
            else builder.setProgress(0, 0, true)
            return builder.build()
        }

        @SuppressLint("MissingPermission")
        private fun post(context: Context) {
            if (!canPost(context)) return
            runCatching { channel(context)?.notify(NOTIFICATION_ID, notification(context)) }
        }

        private const val NEW_CHANNEL = "quellen-neu"
        private const val NEW_ID = 4712

        /**
         * „Neue Kapitel“ (5.12.2026): the page checks the kept titles by itself and says here what it found.
         * A channel of its own, louder than the quiet one of the downloads. False when Android does not let it post.
         */
        @SuppressLint("MissingPermission")
        fun newChapters(context: Context, title: String, text: String): Boolean {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
            if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(NEW_CHANNEL) == null) {
                manager.createNotificationChannel(NotificationChannel(NEW_CHANNEL, "Neue Kapitel", NotificationManager.IMPORTANCE_DEFAULT))
            }
            if (!canPost(context)) return false
            return runCatching {
                manager.notify(
                    NEW_ID,
                    NotificationCompat.Builder(context, NEW_CHANNEL)
                        .setSmallIcon(android.R.drawable.stat_notify_more)
                        .setContentTitle(title.take(120))
                        .setContentText(text.take(400))
                        .setStyle(NotificationCompat.BigTextStyle().bigText(text.take(400)))
                        .setAutoCancel(true)
                        .setContentIntent(openApp(context))
                        .build(),
                )
                true
            }.getOrDefault(false)
        }

        /** When the queue is through: how many came, and how many did not — those are worth a look. */
        @SuppressLint("MissingPermission")
        private fun summary(context: Context) {
            val manager = channel(context) ?: return
            manager.cancel(NOTIFICATION_ID)
            if (!canPost(context)) return
            val jobs = QuellenDownloads.jobs()
            val failed = jobs.count { it.state == "failed" && !it.reported }
            val done = jobs.count { it.state == "done" && !it.reported }
            jobs.forEach { it.reported = true }
            if (failed == 0 && done == 0) return
            val text = when {
                failed == 0 -> if (done == 1) "Ein Kapitel geladen." else "$done Kapitel geladen."
                done == 0 -> if (failed == 1) "Ein Kapitel nicht geladen." else "$failed Kapitel nicht geladen."
                else -> "$done geladen, $failed nicht geladen."
            }
            runCatching {
                manager.notify(
                    NOTIFICATION_ID + 1,
                    NotificationCompat.Builder(context, CHANNEL)
                        .setSmallIcon(if (failed > 0) android.R.drawable.stat_notify_error else android.R.drawable.stat_sys_download_done)
                        .setContentTitle("Kapitel")
                        .setContentText(text)
                        .setAutoCancel(true)
                        .setContentIntent(openApp(context))
                        .build(),
                )
            }
        }
    }
}
