package io.github.st34x.musicremote.helper.core

/** How a command reached the player; [label] is what the activity log shows after "via". */
enum class CommandPath(val label: String) {
    /** AudioManager.dispatchMediaKeyEvent: the system media-key routing a Bluetooth headset button goes through. */
    SYSTEM_MEDIA_KEY("media-key"),

    /** MediaController.dispatchMediaButtonEvent: the same key event, handed straight to the followed session. */
    SESSION_MEDIA_BUTTON("media-button"),

    /** MediaController.TransportControls (play(), pause(), skipToNext(), ...). */
    TRANSPORT("transport"),

    /** MediaController.adjustVolume. */
    VOLUME("volume"),
}

/** The ways to hand a play / pause key to the player, as [MediaKeys.dispatch] uses them. */
interface MediaKeySink {
    /** Whether the system would route a hardware media key to the session this command is meant for. */
    fun systemRoutesToFollowed(): Boolean

    /** Sends ACTION_DOWN + ACTION_UP of [keyCode] through the system media-key routing; false if it could not. */
    fun systemKey(keyCode: Int): Boolean

    /** Sends ACTION_DOWN + ACTION_UP of [keyCode] to the followed session; false if the session refused the DOWN. */
    fun sessionKey(keyCode: Int): Boolean

    /** The TransportControls call for [cmd] (only PLAY or PAUSE reach it). */
    fun transport(cmd: Command)
}

/**
 * Play and pause go out as media key presses, like a headset button: a Bluetooth play/pause button arrives as
 * an AVRCP pass-through PLAY or PAUSE, which Android turns into KEYCODE_MEDIA_PLAY / KEYCODE_MEDIA_PAUSE and
 * sends with AudioManager.dispatchMediaKeyEvent. Players resume their audio output on that path; a bare
 * TransportControls.play() after a pause of a few seconds was seen to resume the clock without sound.
 *
 * TOGGLE is resolved before it gets here ([Command.resolve]): the explicit key is sent, never
 * KEYCODE_MEDIA_PLAY_PAUSE, because MediaSession treats PLAY_PAUSE as a possible double tap (it waits for
 * the double-tap timeout, and two quick ones skip to the next track), and because the log then says what
 * was asked for.
 */
object MediaKeys {
    /** android.view.KeyEvent.KEYCODE_MEDIA_PLAY (copied so the mapping can be tested on the JVM). */
    const val KEYCODE_MEDIA_PLAY = 126

    /** android.view.KeyEvent.KEYCODE_MEDIA_PAUSE. */
    const val KEYCODE_MEDIA_PAUSE = 127

    /** Key code for a resolved command; null for commands that keep their own path (next/prev, volume). */
    fun keyCode(cmd: Command): Int? =
        when (cmd) {
            Command.PLAY -> KEYCODE_MEDIA_PLAY
            Command.PAUSE -> KEYCODE_MEDIA_PAUSE
            Command.TOGGLE -> error("resolve TOGGLE first")
            Command.NEXT, Command.PREV, Command.VOLUP, Command.VOLDOWN -> null
        }

    /**
     * Sends PLAY or PAUSE through the first path that takes it: the system media-key routing when it points at
     * the followed session (exactly the headset-button call), else the key straight to the session, else
     * TransportControls. Returns the path used.
     */
    fun dispatch(cmd: Command, sink: MediaKeySink): CommandPath {
        val code = requireNotNull(keyCode(cmd)) { "no media key for $cmd" }
        if (sink.systemRoutesToFollowed() && sink.systemKey(code)) return CommandPath.SYSTEM_MEDIA_KEY
        if (sink.sessionKey(code)) return CommandPath.SESSION_MEDIA_BUTTON
        sink.transport(cmd)
        return CommandPath.TRANSPORT
    }
}
