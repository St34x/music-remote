package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** volup/voldown and the relative seek on POST /v1/command (docs/protocol.md). */
class VolumeSeekCommandTest {
    private fun seek(body: String, backend: FakeBackend = FakeBackend()) =
        handlerFor(backend).handle(post("/v1/command", body)) to backend

    @Test
    fun volumeCommandsReachTheBackend() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        assertEquals("{\"ok\":true}", h.handle(post("/v1/command", "{\"cmd\":\"volup\"}")).body)
        assertEquals("{\"ok\":true}", h.handle(post("/v1/command", "{\"cmd\":\"voldown\",\"t\":\"x\"}")).body)
        assertEquals(listOf(Command.VOLUP, Command.VOLDOWN), backend.commands)
    }

    @Test
    fun volumeWithoutSessionIsNoSession() {
        val backend = FakeBackend().also { it.hasSession = false }
        val r = handlerFor(backend).handle(post("/v1/command", "{\"cmd\":\"volup\"}"))
        assertEquals(200, r.status)
        assertEquals("{\"ok\":false,\"error\":\"no-session\"}", r.body)
    }

    @Test
    fun seekPassesSignedRoundedMilliseconds() {
        val (r1, b) = seek("{\"cmd\":\"seek\",\"by\":-10000}")
        assertEquals(200, r1.status)
        assertEquals("{\"ok\":true}", r1.body)
        val h = handlerFor(b)
        h.handle(post("/v1/command", "{\"by\":20000.6,\"cmd\":\"seek\"}"))
        assertEquals(listOf(-10000L, 20001L), b.seeks)
        assertEquals(emptyList<Command>(), b.commands)
    }

    @Test
    fun seekNeedsAFiniteNumber() {
        for (bad in listOf("{\"cmd\":\"seek\"}", "{\"cmd\":\"seek\",\"by\":\"10\"}", "{\"cmd\":\"seek\",\"by\":null}",
            "{\"cmd\":\"seek\",\"by\":true}", "{\"cmd\":\"seek\",\"by\":1e999}")) {
            val (r, b) = seek(bad)
            assertEquals(bad, 400, r.status)
            assertEquals("{\"ok\":false,\"error\":\"bad-arg\"}", r.body)
            assertEquals(emptyList<Long>(), b.seeks)
        }
    }

    @Test
    fun seekOutcomesMapToAnswers() {
        val noSession = FakeBackend().also { it.seekOutcome = SeekOutcome.NO_SESSION }
        assertEquals("{\"ok\":false,\"error\":\"no-session\"}", seek("{\"cmd\":\"seek\",\"by\":5}", noSession).first.body)
        val cannot = FakeBackend().also { it.seekOutcome = SeekOutcome.CANNOT_SEEK }
        val (r, _) = seek("{\"cmd\":\"seek\",\"by\":5}", cannot)
        assertEquals(200, r.status)
        assertEquals("{\"ok\":false,\"error\":\"cannot-seek\"}", r.body)
    }

    @Test
    fun seekStillNeedsTheToken() {
        val b = FakeBackend()
        val r = handlerFor(b).handle(post("/v1/command", "{\"cmd\":\"seek\",\"by\":5}", token = null))
        assertEquals(401, r.status)
        assertEquals(emptyList<Long>(), b.seeks)
    }

    @Test
    fun seekAndVolumeAreLoggedWithTheirSource() {
        val log = ActivityLog(20, { 0L }, java.time.ZoneOffset.UTC)
        val b = FakeBackend().also { it.seekOutcome = SeekOutcome.CANNOT_SEEK }
        val h = ApiHandler({ TOKEN }, b, log)
        h.handle(post("/v1/command", "{\"cmd\":\"seek\",\"by\":-10000,\"src\":\"menu seekback\"}"))
        h.handle(post("/v1/command", "{\"cmd\":\"seek\",\"src\":\"menu seekfwd\"}"))
        h.handle(post("/v1/command", "{\"cmd\":\"volup\",\"src\":\"menu volup\"}"))
        assertEquals(
            listOf(
                "volup from menu volup -> volup",
                "command refused: seek bad-arg (menu seekfwd)",
                "seek -10000 ms from menu seekback -> cannot-seek",
            ),
            log.lines().map { it.substringAfter(' ') },
        )
    }
}

class SeekMemoryTest {
    @Test
    fun targetClampsToTheTrack() {
        assertEquals(15000L, SeekMemory.target(5000, 10000, 200000))
        assertEquals(0L, SeekMemory.target(5000, -10000, 200000))
        assertEquals(200000L, SeekMemory.target(195000, 10000, 200000))
        assertEquals(905000L, SeekMemory.target(895000, 10000, 0))
        assertEquals(Long.MAX_VALUE, SeekMemory.target(Long.MAX_VALUE, Long.MAX_VALUE, 0))
        assertEquals(0L, SeekMemory.target(0, Long.MIN_VALUE, 0))
    }

    @Test
    fun aQuickSecondSeekCountsFromTheFirstTarget() {
        val m = SeekMemory(4000)
        m.remember("p", 30000, nowMs = 1000)
        // the player still reports the old position 20000; 1 s later at speed 1 we are at 31000
        assertEquals(31000L, m.base("p", liveMs = 20000, nowMs = 2000, speed = 1f))
        assertEquals(30000L, m.base("p", liveMs = 20000, nowMs = 2000, speed = 0f))
    }

    @Test
    fun memoryExpiresAndIsPerPackage() {
        val m = SeekMemory(4000)
        m.remember("p", 30000, nowMs = 1000)
        assertEquals(20000L, m.base("p", liveMs = 20000, nowMs = 5001, speed = 1f))
        assertEquals(20000L, m.base("q", liveMs = 20000, nowMs = 1500, speed = 1f))
        assertEquals(20000L, m.base("p", liveMs = 20000, nowMs = 500, speed = 1f))
        m.forget()
        assertEquals(20000L, m.base("p", liveMs = 20000, nowMs = 1500, speed = 1f))
    }
}
