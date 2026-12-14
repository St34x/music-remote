package io.github.st34x.musicremote.helper

import android.content.Context

/** User-changeable state kept across process death: the on/off switch and the last start error. */
object Prefs {
    private const val NAME = "helper_prefs"
    private const val KEY_ENABLED = "bridge_enabled"
    private const val KEY_LAST_ERROR = "last_error"

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    /** The switch. The service is only restarted after a reboot or an update while this is true. */
    fun enabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ENABLED, false)

    fun setEnabled(ctx: Context, value: Boolean) {
        prefs(ctx).edit().putBoolean(KEY_ENABLED, value).commit()
    }

    fun lastError(ctx: Context): String? = prefs(ctx).getString(KEY_LAST_ERROR, null)

    fun setLastError(ctx: Context, value: String?) {
        val e = prefs(ctx).edit()
        if (value == null) e.remove(KEY_LAST_ERROR) else e.putString(KEY_LAST_ERROR, value)
        e.commit()
    }
}
