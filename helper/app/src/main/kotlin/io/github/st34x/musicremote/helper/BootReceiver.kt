package io.github.st34x.musicremote.helper

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Brings the bridge back after a reboot or an app update, but only when the switch in [Prefs] is on. Without it
 * the switch would say "on" with nothing listening on the port (pattern from Media Bridge, MIT, see NOTICE).
 * A failure is recorded in [Prefs.lastError] by [BridgeService.start]; this receiver never throws.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val relevant =
            intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        if (!relevant || !Prefs.enabled(context)) return
        BridgeService.start(context)
    }
}
