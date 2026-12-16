package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaKeysTest {
    /** Records every call; each path answers as configured. */
    private class FakeSink(
        val routesToFollowed: Boolean = true,
        val systemOk: Boolean = true,
        val sessionOk: Boolean = true,
    ) : MediaKeySink {
        val calls = mutableListOf<String>()

        override fun systemRoutesToFollowed(): Boolean = routesToFollowed.also { calls += "routes?" }

        override fun systemKey(keyCode: Int): Boolean = systemOk.also { calls += "system $keyCode" }

        override fun sessionKey(keyCode: Int): Boolean = sessionOk.also { calls += "session $keyCode" }

        override fun transport(cmd: Command) {
            calls += "transport ${cmd.wire}"
        }
    }

    @Test
    fun keyCodesMatchAndroidKeyEvent() {
        // android.view.KeyEvent.KEYCODE_MEDIA_PLAY / KEYCODE_MEDIA_PAUSE (what a headset PLAY / PAUSE becomes)
        assertEquals(126, MediaKeys.KEYCODE_MEDIA_PLAY)
        assertEquals(127, MediaKeys.KEYCODE_MEDIA_PAUSE)
    }

    @Test
    fun playAndPauseMapToTheirOwnKeyOthersKeepTheirPath() {
        assertEquals(MediaKeys.KEYCODE_MEDIA_PLAY, MediaKeys.keyCode(Command.PLAY))
        assertEquals(MediaKeys.KEYCODE_MEDIA_PAUSE, MediaKeys.keyCode(Command.PAUSE))
        for (c in listOf(Command.NEXT, Command.PREV, Command.VOLUP, Command.VOLDOWN)) assertNull(c.wire, MediaKeys.keyCode(c))
        assertTrue(runCatching { MediaKeys.keyCode(Command.TOGGLE) }.isFailure)
    }

    @Test
    fun toggleBecomesTheExplicitKeyNeverPlayPause() {
        assertEquals(MediaKeys.KEYCODE_MEDIA_PAUSE, MediaKeys.keyCode(Command.resolve(Command.TOGGLE, PlayState.PLAYING)))
        for (s in listOf(PlayState.PAUSED, PlayState.STOPPED, PlayState.NONE)) {
            assertEquals(s, MediaKeys.KEYCODE_MEDIA_PLAY, MediaKeys.keyCode(Command.resolve(Command.TOGGLE, s)))
        }
    }

    @Test
    fun systemMediaKeyWhenItRoutesToTheFollowedSession() {
        val sink = FakeSink()
        assertEquals(CommandPath.SYSTEM_MEDIA_KEY, MediaKeys.dispatch(Command.PLAY, sink))
        assertEquals(listOf("routes?", "system 126"), sink.calls)
        val pause = FakeSink()
        assertEquals(CommandPath.SYSTEM_MEDIA_KEY, MediaKeys.dispatch(Command.PAUSE, pause))
        assertEquals(listOf("routes?", "system 127"), pause.calls)
    }

    @Test
    fun sessionKeyWhenTheSystemWouldHitAnotherSession() {
        val sink = FakeSink(routesToFollowed = false)
        assertEquals(CommandPath.SESSION_MEDIA_BUTTON, MediaKeys.dispatch(Command.PLAY, sink))
        assertEquals(listOf("routes?", "session 126"), sink.calls)
    }

    @Test
    fun sessionKeyWhenTheSystemPathFails() {
        val sink = FakeSink(systemOk = false)
        assertEquals(CommandPath.SESSION_MEDIA_BUTTON, MediaKeys.dispatch(Command.PAUSE, sink))
        assertEquals(listOf("routes?", "system 127", "session 127"), sink.calls)
    }

    @Test
    fun transportOnlyWhenNoKeyPathTookIt() {
        val sink = FakeSink(routesToFollowed = false, sessionOk = false)
        assertEquals(CommandPath.TRANSPORT, MediaKeys.dispatch(Command.PLAY, sink))
        assertEquals(listOf("routes?", "session 126", "transport play"), sink.calls)
        val both = FakeSink(systemOk = false, sessionOk = false)
        assertEquals(CommandPath.TRANSPORT, MediaKeys.dispatch(Command.PAUSE, both))
        assertEquals(listOf("routes?", "system 127", "session 127", "transport pause"), both.calls)
    }

    @Test
    fun exactlyOnePathDeliversEachCommand() {
        for (routes in listOf(true, false)) for (sys in listOf(true, false)) for (ses in listOf(true, false)) {
            for (cmd in listOf(Command.PLAY, Command.PAUSE)) {
                val sink = FakeSink(routes, sys, ses)
                val path = MediaKeys.dispatch(cmd, sink)
                val delivered =
                    sink.calls.count {
                        (it.startsWith("system") && sys) || (it.startsWith("session") && ses) || it.startsWith("transport")
                    }
                assertEquals("$routes/$sys/$ses/$cmd", 1, delivered)
                assertFalse("no transport after a key was taken", path != CommandPath.TRANSPORT && sink.calls.any { it.startsWith("transport") })
            }
        }
    }

    @Test
    fun nextPrevAndVolumeAreNotDispatchedAsKeys() {
        for (c in listOf(Command.NEXT, Command.PREV, Command.VOLUP, Command.VOLDOWN)) {
            val sink = FakeSink()
            assertTrue(runCatching { MediaKeys.dispatch(c, sink) }.isFailure)
            assertTrue(sink.calls.isEmpty())
        }
    }

    @Test
    fun pathLabelsForTheLog() {
        assertEquals(
            listOf("media-key", "media-button", "transport", "volume"),
            CommandPath.entries.map { it.label },
        )
    }
}
