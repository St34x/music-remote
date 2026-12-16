package io.github.st34x.musicremote.helper.core

/**
 * Turns the stream of observed (session, play state) pairs into one log line per change, e.g.
 * "state YT Music: playing -> paused (audio out: off)". A pause with no command line just before it
 * in the [ActivityLog] did not come from this app.
 */
class StateChangeTracker {
    private var lastSession: String? = null
    private var lastState: String? = null

    /** True right after an [observe] that logged paused/stopped -> playing of the same session. */
    var resumed: Boolean = false
        private set

    /** [audioOut]: whether any app is playing music right now (null = unknown). */
    fun observe(session: String, state: String, audioOut: Boolean?): String? {
        if (session == lastSession && state == lastState) {
            resumed = false
            return null
        }
        val from = if (session == lastSession) lastState else null
        lastSession = session
        lastState = state
        resumed = state == PlayState.PLAYING && (from == PlayState.PAUSED || from == PlayState.STOPPED)
        val change = if (from == null) state else "$from -> $state"
        return "state $session: $change${audio(audioOut)}"
    }

    /**
     * Second look [afterMs] after a resume: a silent resume shows "audio out: off" here while the player says
     * playing. Null when [session] is no longer the one followed or no longer playing.
     */
    fun recheck(session: String, afterMs: Long, audioOut: Boolean?): String? {
        if (session != lastSession || lastState != PlayState.PLAYING) return null
        return "state $session: still playing after ${afterMs / 1000.0} s${audio(audioOut)}"
    }

    private fun audio(audioOut: Boolean?): String =
        when (audioOut) {
            true -> " (audio out: on)"
            false -> " (audio out: off)"
            null -> ""
        }
}
