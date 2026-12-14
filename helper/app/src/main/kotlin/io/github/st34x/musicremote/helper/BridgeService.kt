package io.github.st34x.musicremote.helper

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import android.os.IBinder
import android.util.Log
import io.github.st34x.musicremote.helper.core.ActivityLog
import io.github.st34x.musicremote.helper.core.ApiHandler

/**
 * Foreground service that owns the loopback [HttpServer] and the [MediaRepo].
 *
 * The start path follows the community app Media Bridge (MIT, see NOTICE), which is known to work on the
 * operator's phone: channel, then startForeground with the special-use type and an untyped fallback, then
 * bind the server, START_STICKY, ACTION_START / ACTION_STOP intents. The on/off switch lives in [Prefs] and
 * [BootReceiver] restarts the service after a reboot or an app update only when the switch is on.
 *
 * Nothing fails silently: every failure ends up in [error] (and in [Prefs.lastError] so it survives a
 * process death) and the main screen shows it.
 */
class BridgeService : Service() {
    private var server: HttpServer? = null
    private var repo: MediaRepo? = null
    private var audioWatch: AudioWatch? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopEverything()
            return START_NOT_STICKY
        }
        val manual = intent?.getBooleanExtra(EXTRA_MANUAL, false) ?: false
        return try {
            warning = null
            createChannel()
            startForegroundCompat()
            if (server == null) startServer()
            START_STICKY
        } catch (e: Throwable) {
            Log.e(TAG, "start failed", e)
            fail(applicationContext, e)
            // A failed manual start leaves the switch off; boot/sticky restarts keep it so the next open retries.
            if (manual) Prefs.setEnabled(applicationContext, false)
            stopEverything()
            START_NOT_STICKY
        }
    }

    override fun onDestroy() {
        stopEverything()
        super.onDestroy()
    }

    private fun startServer() {
        val tokens = TokenStore(this)
        tokens.get() // make sure a token exists before the first request
        val mediaRepo = MediaRepo(this)
        val srv = HttpServer(Config.PORT, ApiHandler({ tokens.get() }, mediaRepo, ActivityLog.shared))
        try {
            srv.start(NANO_TIMEOUT_MS, true)
        } catch (e: Exception) {
            throw IllegalStateException("cannot bind ${Config.BIND_HOST}:${Config.PORT}: ${describe(e)}", e)
        }
        server = srv
        repo = mediaRepo
        media = mediaRepo
        running = true
        error = null
        ActivityLog.shared.add("server started")
        Prefs.setLastError(applicationContext, null)
        // The server is up; a media problem must not take it down (state then reads no-access / none).
        try {
            mediaRepo.start()
        } catch (e: Throwable) {
            Log.e(TAG, "media repo failed to start", e)
            warning = "media access: ${describe(e)}"
        }
        // Read-only audio routing log (diagnosis of "time runs, no sound"); never blocks the server.
        try {
            audioWatch = AudioWatch(this, ActivityLog.audio).also { it.start() }
        } catch (e: Throwable) {
            Log.w(TAG, "audio watch failed to start", e)
        }
    }

    private fun stopEverything() {
        if (server != null) ActivityLog.shared.add("server stopped")
        try {
            server?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "server stop", e)
        }
        server = null
        media = null
        try {
            repo?.stop()
        } catch (e: Exception) {
            Log.w(TAG, "repo stop", e)
        }
        repo = null
        audioWatch?.stop()
        audioWatch = null
        running = false
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (e: Exception) {
            Log.w(TAG, "stopForeground", e)
        }
        stopSelf()
    }

    private fun createChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        val channel =
            NotificationChannel(CHANNEL_ID, getString(R.string.notif_channel_name), NotificationManager.IMPORTANCE_LOW)
        channel.description = "Serving media state on ${Config.BIND_HOST}:${Config.PORT}"
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), flags)
        val stop =
            PendingIntent.getService(this, 1, Intent(this, BridgeService::class.java).setAction(ACTION_STOP), flags)
        return Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(getString(R.string.notif_text, Config.PORT))
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(
                Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat), "Stop", stop).build(),
            )
            .build()
    }

    /** Typed (special use) on Android 14+, untyped as a fallback; a total failure is reported, not hidden. */
    private fun startForegroundCompat() {
        val n = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(NOTIFICATION_ID, n)
            }
        } catch (e: Exception) {
            Log.e(TAG, "startForeground failed; retrying without a type", e)
            try {
                startForeground(NOTIFICATION_ID, n)
            } catch (e2: Exception) {
                Log.e(TAG, "startForeground retry failed", e2)
                warning = "startForeground failed: ${describe(e2)}"
            }
        }
    }

    companion object {
        const val ACTION_START = "io.github.st34x.musicremote.helper.START"
        const val ACTION_STOP = "io.github.st34x.musicremote.helper.STOP"
        const val EXTRA_MANUAL = "manual"

        private const val TAG = "BridgeService"
        private const val CHANNEL_ID = "bridge"
        private const val NOTIFICATION_ID = 1
        private const val NANO_TIMEOUT_MS = 5000

        /** True while the HTTP server is listening (read by the UI). */
        @Volatile
        var running = false
            private set

        /** Last start failure as "ExceptionClass: message", null when none. */
        @Volatile
        var error: String? = null
            private set

        /** Non-fatal problem (server is up, something else is not), null when none. */
        @Volatile
        var warning: String? = null
            private set

        /**
         * The started repo while the server runs (null otherwise): the main screen reads the album art that this
         * repo already holds in memory instead of loading it a second time.
         */
        @Volatile
        var media: MediaRepo? = null
            private set

        fun describe(e: Throwable): String {
            val msg = e.message
            return if (msg.isNullOrBlank()) e.javaClass.simpleName else "${e.javaClass.simpleName}: $msg"
        }

        /** Records a failure in memory and in [Prefs]; never throws. */
        fun fail(context: Context, e: Throwable) {
            val text = describe(e)
            error = text
            running = false
            try {
                Prefs.setLastError(context, text)
            } catch (ignored: Exception) {
                // prefs unavailable: the in-memory error is still shown
            }
        }

        /**
         * Starts the service for the current [Prefs] switch state. Never throws: an exception from
         * startForegroundService (background-start restriction, missing permission) is reported through [fail].
         */
        fun start(context: Context, manual: Boolean = false): Boolean =
            try {
                error = null
                context.startForegroundService(
                    Intent(context, BridgeService::class.java).setAction(ACTION_START).putExtra(EXTRA_MANUAL, manual),
                )
                true
            } catch (e: Throwable) {
                Log.e(TAG, "startForegroundService failed", e)
                fail(context, e)
                if (manual) Prefs.setEnabled(context, false)
                false
            }

        fun stop(context: Context) {
            error = null
            Prefs.setLastError(context, null)
            try {
                context.startService(Intent(context, BridgeService::class.java).setAction(ACTION_STOP))
            } catch (e: Throwable) {
                Log.w(TAG, "stop request failed", e)
                running = false
            }
        }
    }
}
