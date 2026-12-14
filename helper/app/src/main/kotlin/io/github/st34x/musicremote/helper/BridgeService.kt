package io.github.st34x.musicremote.helper

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import io.github.st34x.musicremote.helper.core.ApiHandler

/** Foreground service that owns the [MediaRepo] and the loopback [HttpServer]. */
class BridgeService : Service() {
    private var server: HttpServer? = null
    private var repo: MediaRepo? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startInForeground()
        if (server == null) startServer()
        return START_STICKY
    }

    override fun onDestroy() {
        server?.stop()
        server = null
        repo?.stop()
        repo = null
        running = false
        super.onDestroy()
    }

    private fun startServer() {
        val mediaRepo = MediaRepo(this)
        val tokens = TokenStore(this)
        tokens.get() // make sure a token exists before the first request
        val srv = HttpServer(Config.PORT, ApiHandler({ tokens.get() }, mediaRepo))
        try {
            srv.start(NANO_TIMEOUT_MS, false)
        } catch (e: Exception) {
            error = e.message ?: e.javaClass.simpleName
            running = false
            stopSelf()
            return
        }
        mediaRepo.start()
        repo = mediaRepo
        server = srv
        error = null
        running = true
    }

    private fun startInForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, getString(R.string.notif_channel_name), NotificationManager.IMPORTANCE_LOW),
        )
        val open =
            PendingIntent.getActivity(
                this,
                0,
                Intent(this, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        val notification =
            Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(getString(R.string.notif_title))
                .setContentText(getString(R.string.notif_text, Config.PORT))
                .setContentIntent(open)
                .setOngoing(true)
                .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    companion object {
        private const val CHANNEL_ID = "bridge"
        private const val NOTIFICATION_ID = 1
        private const val NANO_TIMEOUT_MS = 5000

        /** True while the HTTP server is listening (read by the UI). */
        @Volatile
        var running = false
            private set

        /** Last start failure (for example the port is taken), null when none. */
        @Volatile
        var error: String? = null
            private set

        fun start(context: Context) {
            context.startForegroundService(Intent(context, BridgeService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, BridgeService::class.java))
        }
    }
}
