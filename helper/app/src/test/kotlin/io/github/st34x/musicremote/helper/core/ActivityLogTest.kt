package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneOffset

/** The on-screen activity log: what the helper received and what the player did (operator bug: sound stopped by itself). */
class ActivityLogTest {
    private var now = 0L
    private fun log(capacity: Int = 20) = ActivityLog(capacity, { now }, ZoneOffset.UTC)

    @Test
    fun newestFirstWithTimeAndCapped() {
        val l = log(capacity = 3)
        for (i in 1..5) {
            now = i * 1000L
            l.add("line $i")
        }
        assertEquals(listOf("00:00:05 line 5", "00:00:04 line 4", "00:00:03 line 3"), l.lines())
        assertEquals(20, ActivityLog.DEFAULT_CAPACITY)
    }

    @Test
    fun audioLinesHaveTheirOwnBuffer() {
        val commands = ActivityLog(20, { now }, ZoneOffset.UTC)
        val audio = ActivityLog(20, { now }, ZoneOffset.UTC)
        commands.add("toggle from swipe -> pause")
        for (i in 1..50) audio.add("players: churn $i")
        assertEquals(1, commands.lines().size)
        assertEquals(20, audio.lines().size)
        assertEquals("00:00:00 toggle from swipe -> pause", commands.lines()[0])
        assertEquals("00:00:00 players: churn 50", audio.lines()[0])
    }

    @Test
    fun cleanKeepsPrintableAsciiAndCuts() {
        assertEquals("click/ring sys:0", ActivityLog.clean(" click/ring sys:0\u0000 "))
        assertEquals("ab", ActivityLog.clean("a\n\u0007b\u00e9"))
        assertEquals("abcd~", ActivityLog.clean("abcdefgh", max = 5))
    }

    @Test
    fun toggleResolvesFromTheObservedState() {
        assertEquals(Command.PAUSE, Command.resolve(Command.TOGGLE, PlayState.PLAYING))
        for (s in listOf(PlayState.PAUSED, PlayState.STOPPED, PlayState.NONE)) {
            assertEquals(s, Command.PLAY, Command.resolve(Command.TOGGLE, s))
        }
        for (c in listOf(Command.PLAY, Command.PAUSE, Command.NEXT, Command.PREV)) {
            assertEquals(c, Command.resolve(c, PlayState.PLAYING))
            assertEquals(c, Command.resolve(c, PlayState.PAUSED))
        }
    }

    @Test
    fun stateTrackerLogsOnlyChanges() {
        val t = StateChangeTracker()
        assertEquals("state YT Music: playing (audio out: on)", t.observe("YT Music", PlayState.PLAYING, true))
        assertNull(t.observe("YT Music", PlayState.PLAYING, true))
        assertNull(t.observe("YT Music", PlayState.PLAYING, false))
        assertEquals("state YT Music: playing -> paused (audio out: off)", t.observe("YT Music", PlayState.PAUSED, false))
        assertEquals("state other.app: playing", t.observe("other.app", PlayState.PLAYING, null))
        assertEquals("state -: none", t.observe("-", PlayState.NONE, null))
    }

    @Test
    fun resumeIsFlaggedAndRecheckedOnlyWhileStillPlaying() {
        val t = StateChangeTracker()
        t.observe("YT Music", PlayState.PLAYING, true)
        assertFalse("first sight is no resume", t.resumed)
        t.observe("YT Music", PlayState.PAUSED, false)
        assertFalse(t.resumed)
        assertEquals("state YT Music: paused -> playing (audio out: off)", t.observe("YT Music", PlayState.PLAYING, false))
        assertTrue(t.resumed)
        assertEquals("state YT Music: still playing after 2.0 s (audio out: off)", t.recheck("YT Music", 2000, false))
        assertEquals("state YT Music: still playing after 2.0 s (audio out: on)", t.recheck("YT Music", 2000, true))
        assertNull(t.observe("YT Music", PlayState.PLAYING, true))
        assertFalse("an unchanged poll clears the flag", t.resumed)
        assertNull("other session", t.recheck("other.app", 2000, true))
        t.observe("YT Music", PlayState.PAUSED, false)
        assertNull("paused again before the recheck", t.recheck("YT Music", 2000, false))
        t.observe("YT Music", PlayState.STOPPED, false)
        t.observe("YT Music", PlayState.PLAYING, null)
        assertTrue("stopped -> playing is a resume too", t.resumed)
        t.observe("other.app", PlayState.PLAYING, true)
        assertFalse("a new session playing is no resume", t.resumed)
    }

    @Test
    fun everyCommandIsLoggedWithItsSourceAndResult() {
        val l = log()
        val backend =
            object : BridgeBackend {
                var session = true

                override fun state() = BridgeState(1, PlayState.PLAYING)

                override fun command(cmd: Command) = session

                override fun commandDetailed(cmd: Command) =
                    if (session) "${Command.resolve(cmd, PlayState.PLAYING).wire} -> YT Music (was playing)" else null

                override fun seekBy(byMs: Long) = SeekOutcome.OK
            }
        val h = ApiHandler({ TOKEN }, backend, l)
        h.handle(post("/v1/command", "{\"cmd\":\"toggle\",\"src\":\"click/ring sys:0\"}"))
        h.handle(post("/v1/command", "{\"cmd\":\"next\"}").copy(headers = mapOf("x-bridge-token" to TOKEN, "Origin" to "http://plugin")))
        h.handle(post("/v1/command", "{\"cmd\":\"prev\"}"))
        backend.session = false
        h.handle(post("/v1/command", "{\"cmd\":\"play\",\"src\":\"swipe\"}"))
        h.handle(post("/v1/command", "{\"cmd\":\"stop\"}"))
        h.handle(post("/v1/command", "{\"cmd\":\"pause\",\"t\":\"badtok1234\"}", token = null))
        h.handle(get("/v1/state"))
        val lines = l.lines().map { it.substringAfter(' ') }
        assertEquals(
            listOf(
                "command refused: wrong or missing token",
                "command refused: unknown-cmd (?)",
                "play from swipe -> no-session",
                "prev from ? -> prev -> YT Music (was playing)",
                "next from origin http://plugin -> next -> YT Music (was playing)",
                "toggle from click/ring sys:0 -> pause -> YT Music (was playing)",
            ),
            lines,
        )
        assertFalse("the token never reaches the log", l.lines().any { it.contains(TOKEN) || it.contains("badtok1234") })
    }

    @Test
    fun handlerWithoutLogStillWorksAndDefaultDetailFollowsCommand() {
        val backend = FakeBackend()
        assertEquals("next", backend.commandDetailed(Command.NEXT))
        backend.hasSession = false
        assertNull(backend.commandDetailed(Command.NEXT))
        assertTrue(handlerFor(FakeBackend()).handle(post("/v1/command", "{\"cmd\":\"play\"}")).body.contains("true"))
    }
}
