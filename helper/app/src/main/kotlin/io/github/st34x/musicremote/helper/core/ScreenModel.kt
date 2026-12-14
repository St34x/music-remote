package io.github.st34x.musicremote.helper.core

/**
 * What the main screen shows, as pure data (helper-v1 spec 2.2 and 2.3), so the state mapping is unit-tested
 * on the JVM. The Activity only turns these into views and string resources.
 */

/** Colour role of the server dot and subtitle (tokens mr_ok / mr_warn / mr_muted / mr_crit). */
enum class Tone { OK, WARN, MUTED, CRIT }

/** Server card states, in the order the old status line checked them. */
enum class ServerPhase(val dot: Tone, val subtitle: Tone) {
    RUNNING(Tone.OK, Tone.MUTED),
    RUNNING_WARN(Tone.WARN, Tone.WARN),
    STARTING(Tone.MUTED, Tone.MUTED),
    ERROR(Tone.CRIT, Tone.CRIT),
    NO_ANSWER(Tone.CRIT, Tone.CRIT),
    OFF(Tone.MUTED, Tone.MUTED),
}

/** Inputs of the server card; [error] is the service error or the persisted last error (ignored while running). */
data class ServerInputs(
    val running: Boolean,
    val enabled: Boolean,
    val warning: String?,
    val error: String?,
    /** Milliseconds since the last start request; null when no start was requested from this screen. */
    val sinceStartMs: Long?,
)

object ServerStatus {
    /** How long a requested start counts as "Starting…" before it becomes "No answer from the service". */
    const val START_WAIT_MS = 8000L

    fun phase(i: ServerInputs): ServerPhase =
        when {
            i.running && i.warning != null -> ServerPhase.RUNNING_WARN
            i.running -> ServerPhase.RUNNING
            i.error != null -> ServerPhase.ERROR
            i.enabled && i.sinceStartMs != null && i.sinceStartMs < START_WAIT_MS -> ServerPhase.STARTING
            i.enabled -> ServerPhase.NO_ANSWER
            else -> ServerPhase.OFF
        }
}

/** Now playing card states (spec 2.3). */
enum class NowKind { PLAYING, PAUSED, NOTHING, NO_ACCESS }

/** [app] is the player name for the meta row ("" hides it); [title] / [artist] only for PLAYING and PAUSED. */
data class NowPlaying(val kind: NowKind, val app: String = "", val title: String = "", val artist: String = "") {
    /** Art is shown only for a track; every other state shows the placeholder. */
    val showsArt: Boolean get() = kind == NowKind.PLAYING || kind == NowKind.PAUSED

    companion object {
        fun of(state: BridgeState, hasAccess: Boolean): NowPlaying =
            when {
                !hasAccess || state.state == PlayState.NO_ACCESS -> NowPlaying(NowKind.NO_ACCESS)
                state.state == PlayState.NONE || state.title.isEmpty() -> NowPlaying(NowKind.NOTHING)
                else ->
                    NowPlaying(
                        if (state.state == PlayState.PLAYING) NowKind.PLAYING else NowKind.PAUSED,
                        PlayerNames.of(state.pkg),
                        state.title,
                        state.artist,
                    )
            }
    }
}
