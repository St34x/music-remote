package io.github.st34x.musicremote.helper

import android.content.Context
import android.os.SystemClock
import io.github.st34x.musicremote.helper.core.ServerInputs
import io.github.st34x.musicremote.helper.core.ServerPhase

/** What the screens know about the server: the service's flags, the persisted error and the last start request. */
object ServerProbe {
    /** elapsedRealtime of the last start requested from a screen; 0 = none (then no "Starting…" phase). */
    @Volatile
    var startRequestedAt = 0L

    fun inputs(context: Context): ServerInputs {
        val running = BridgeService.running
        val since = if (startRequestedAt == 0L) null else SystemClock.elapsedRealtime() - startRequestedAt
        return ServerInputs(
            running = running,
            enabled = Prefs.enabled(context),
            warning = BridgeService.warning,
            error = if (running) null else BridgeService.error ?: Prefs.lastError(context),
            sinceStartMs = since,
        )
    }

    /** The error or warning text that belongs to [phase] (null for the other phases). */
    fun detail(phase: ServerPhase, i: ServerInputs): String? =
        when (phase) {
            ServerPhase.RUNNING_WARN -> i.warning
            ServerPhase.ERROR -> i.error
            else -> null
        }

    fun address(): String = "${Config.BIND_HOST}:${Config.PORT}"
}
