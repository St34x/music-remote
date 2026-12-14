package io.github.st34x.musicremote.helper

/** Settings that are constants in the spike and may become preferences later. */
object Config {
    /** Loopback only; the server never binds another address. */
    const val BIND_HOST = "127.0.0.1"
    const val PORT = 28901

    /** The session this app follows when present (YouTube Music on Android). */
    const val PREFERRED_PLAYER_PACKAGE = "com.google.android.apps.youtube.music"
}
