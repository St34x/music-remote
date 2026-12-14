package io.github.st34x.musicremote.helper.core

/**
 * Turns the stream of observed (session, play state) pairs into one log line per change, e.g.
 * "state YT Music: playing -> paused (audio out: off)". A pause with no command line just before it
 * in the [ActivityLog] did not come from this app.
 */
class StateChangeTracker {
    private var lastSession: String? = null
    private var lastState: String? = null

    /** [audioOut]: whether any app is playing music right now (null = unknown). */
    fun observe(session: String, state: String, audioOut: Boolean?): String? {
        if (session == lastSession && state == lastState) return null
        val from = if (session == lastSession) lastState else null
        lastSession = session
        lastState = state
        val audio = when (audioOut) {
            true -> " (audio out: on)"
            false -> " (audio out: off)"
            null -> ""
        }
        val change = if (from == null) state else "$from -> $state"
        return "state $session: $change$audio"
    }
}
