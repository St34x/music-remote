package io.github.st34x.musicremote.helper

/** Settings that are constants in the spike and may become preferences later. */
object Config {
    /** Loopback only; the server never binds another address. */
    const val BIND_HOST = "127.0.0.1"
    const val PORT = 28901

    /** The session this app follows when present (YouTube Music on Android). */
    const val PREFERRED_PLAYER_PACKAGE = "com.google.android.apps.youtube.music"

    /** A relative seek within this time of the previous one counts from our own target (players report late). */
    const val SEEK_TRUST_MS = 4000L

    /** How often the audio watch samples volume / mute / routing for the activity log (they have no listener). */
    const val AUDIO_SAMPLE_MS = 1000L

    /** After a paused -> playing change the activity log looks at "audio out" once more after this long. */
    const val RESUME_AUDIO_RECHECK_MS = 2000L
}
