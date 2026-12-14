package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Main screen state mapping (helper-v1 spec 2.2 server card, 2.3 now playing card). */
class ScreenModelTest {
    private fun inputs(
        running: Boolean = false,
        enabled: Boolean = true,
        warning: String? = null,
        error: String? = null,
        since: Long? = null,
    ) = ServerInputs(running, enabled, warning, error, since)

    @Test
    fun serverPhasesFollowTheOldCheckOrder() {
        assertEquals(ServerPhase.RUNNING, ServerStatus.phase(inputs(running = true)))
        assertEquals(ServerPhase.RUNNING_WARN, ServerStatus.phase(inputs(running = true, warning = "media access: x")))
        // a stale error never hides a running server
        assertEquals(ServerPhase.RUNNING, ServerStatus.phase(inputs(running = true, error = "old")))
        assertEquals(ServerPhase.ERROR, ServerStatus.phase(inputs(error = "Port 28901 is in use", since = 100)))
        assertEquals(ServerPhase.STARTING, ServerStatus.phase(inputs(since = 0)))
        assertEquals(ServerPhase.STARTING, ServerStatus.phase(inputs(since = ServerStatus.START_WAIT_MS - 1)))
        assertEquals(ServerPhase.NO_ANSWER, ServerStatus.phase(inputs(since = ServerStatus.START_WAIT_MS)))
        assertEquals(ServerPhase.NO_ANSWER, ServerStatus.phase(inputs(since = null)))
        assertEquals(ServerPhase.OFF, ServerStatus.phase(inputs(enabled = false)))
        assertEquals(ServerPhase.OFF, ServerStatus.phase(inputs(enabled = false, since = 10)))
    }

    @Test
    fun serverToneNeverOnlyColourAndMatchesTheSpecTable() {
        assertEquals(Tone.OK, ServerPhase.RUNNING.dot)
        assertEquals(Tone.MUTED, ServerPhase.RUNNING.subtitle)
        assertEquals(Tone.WARN, ServerPhase.RUNNING_WARN.dot)
        assertEquals(Tone.WARN, ServerPhase.RUNNING_WARN.subtitle)
        assertEquals(Tone.MUTED, ServerPhase.STARTING.dot)
        assertEquals(Tone.CRIT, ServerPhase.ERROR.dot)
        assertEquals(Tone.CRIT, ServerPhase.ERROR.subtitle)
        assertEquals(Tone.CRIT, ServerPhase.NO_ANSWER.dot)
        assertEquals(Tone.MUTED, ServerPhase.OFF.dot)
        assertEquals(Tone.MUTED, ServerPhase.OFF.subtitle)
    }

    private fun st(state: String, title: String = "Night Drive", artist: String = "Aurora Lane", pkg: String = "com.google.android.apps.youtube.music") =
        BridgeState(rev = 1, state = state, pkg = pkg, title = title, artist = artist, artId = "abc")

    @Test
    fun nowPlayingStates() {
        val playing = NowPlaying.of(st(PlayState.PLAYING), hasAccess = true)
        assertEquals(NowPlaying(NowKind.PLAYING, "YouTube Music", "Night Drive", "Aurora Lane"), playing)
        assertTrue(playing.showsArt)
        assertEquals(NowKind.PAUSED, NowPlaying.of(st(PlayState.PAUSED), true).kind)
        assertEquals(NowKind.PAUSED, NowPlaying.of(st(PlayState.STOPPED), true).kind)
        assertEquals("Spotify", NowPlaying.of(st(PlayState.PAUSED, pkg = "com.spotify.music"), true).app)
        assertEquals("", NowPlaying.of(st(PlayState.PLAYING, artist = ""), true).artist)
    }

    @Test
    fun nothingPlayingAndNoAccessShowThePlaceholder() {
        val none = NowPlaying.of(BridgeState(1, PlayState.NONE), true)
        assertEquals(NowPlaying(NowKind.NOTHING), none)
        assertFalse(none.showsArt)
        assertEquals(NowKind.NOTHING, NowPlaying.of(st(PlayState.PLAYING, title = ""), true).kind)
        assertEquals(NowKind.NO_ACCESS, NowPlaying.of(BridgeState(1, PlayState.NO_ACCESS), true).kind)
        // access missing wins over whatever the (read-only) repo returned
        val noAccess = NowPlaying.of(st(PlayState.PLAYING), hasAccess = false)
        assertEquals(NowPlaying(NowKind.NO_ACCESS), noAccess)
        assertFalse(noAccess.showsArt)
    }

    @Test
    fun pixelIconsGetWholeDevicePixelCells() {
        // 24 dp at 2.625 px/dp = 63 px -> cell 3 -> 48 px, centred (spec 7.2 example)
        assertEquals(listOf(7, 7, 48), PixelGrid.place(63, 63, 0, 0, 0, 0).toList())
        // 48 dp hit box with 12 dp padding at 3x: 144 px, padding 36 -> box 72 -> cell 4 -> 64 px
        assertEquals(listOf(40, 40, 64), PixelGrid.place(144, 144, 36, 36, 36, 36).toList())
        // 16 dp at 3x = 48 px -> cell 3, no offset
        assertEquals(listOf(0, 0, 48), PixelGrid.place(48, 48, 0, 0, 0, 0).toList())
        // never below one px per cell
        assertEquals(listOf(-2, -2, 16), PixelGrid.place(12, 12, 0, 0, 0, 0).toList())
        // non-square: the smaller side decides, centred in both directions
        assertEquals(listOf(26, 1, 48), PixelGrid.place(100, 50, 0, 0, 0, 0).toList())
    }
}
