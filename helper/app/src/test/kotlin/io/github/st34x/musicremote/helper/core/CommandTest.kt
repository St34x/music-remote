package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CommandTest {
    @Test
    fun parsesEveryCommand() {
        for (c in Command.entries) {
            assertEquals(c, Command.parse("{\"cmd\":\"${c.wire}\"}"))
        }
        assertEquals(7, Command.entries.size)
    }

    @Test
    fun toleratesWhitespaceAndExtraKeys() {
        assertEquals(Command.TOGGLE, Command.parse(" {\n \"cmd\" : \"toggle\" , \"arg\": 5 } \n"))
        assertEquals(Command.NEXT, Command.parse("{\"x\":null,\"cmd\":\"next\",\"b\":true}"))
    }

    @Test
    fun rejectsUnknownAndMalformed() {
        assertNull(Command.parse(null))
        assertNull(Command.parse(""))
        assertNull(Command.parse("{}"))
        assertNull(Command.parse("{\"cmd\":\"stop\"}"))
        assertNull(Command.parse("{\"cmd\":\"PLAY\"}"))
        assertNull(Command.parse("{\"cmd\":\" play\"}"))
        assertNull(Command.parse("{\"cmd\":1}"))
        assertNull(Command.parse("{\"cmd\":null}"))
        assertNull(Command.parse("{\"cmd\":[\"play\"]}"))
        assertNull(Command.parse("{\"cmd\":\"play\"} trailing"))
        assertNull(Command.parse("{\"cmd\":\"play\""))
        assertNull(Command.parse("[\"play\"]"))
        assertNull(Command.parse("play"))
        assertNull(Command.parse("cmd=play"))
    }

    @Test
    fun handlerAnswersOkOr400() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        val ok = h.handle(post("/v1/command", "{\"cmd\":\"pause\"}"))
        assertEquals(200, ok.status)
        assertEquals("{\"ok\":true}", ok.body)

        for (bad in listOf("{\"cmd\":\"explode\"}", "nonsense", "", null)) {
            val r = h.handle(post("/v1/command", bad))
            assertEquals("body=$bad", 400, r.status)
            assertEquals("{\"ok\":false,\"error\":\"unknown-cmd\"}", r.body)
        }
        assertEquals(listOf(Command.PAUSE), backend.commands)
    }

    @Test
    fun noSessionIsReportedNotAnHttpError() {
        val backend = FakeBackend().also { it.hasSession = false }
        val r = handlerFor(backend).handle(post("/v1/command", "{\"cmd\":\"next\"}"))
        assertEquals(200, r.status)
        assertEquals("{\"ok\":false,\"error\":\"no-session\"}", r.body)
    }

    @Test
    fun wrongMethodAndOversizedBody() {
        val h = handlerFor(FakeBackend())
        assertEquals(405, h.handle(get("/v1/command")).status)
        assertEquals(405, h.handle(post("/v1/state", "{}")).status)
        assertEquals(413, h.handle(post("/v1/command", "x".repeat(ApiHandler.MAX_BODY_CHARS + 1))).status)
    }

    @Test
    fun flatJsonParserBasics() {
        assertEquals(mapOf<String, Any?>(), Json.parseFlatObject("{}"))
        val m = Json.parseFlatObject("{\"a\":\"q\\\"\\n\\u0041\",\"n\":-1.5e1,\"t\":true,\"f\":false,\"z\":null}")!!
        assertEquals("q\"\nA", m["a"])
        assertEquals(-15.0, m["n"])
        assertEquals(true, m["t"])
        assertEquals(false, m["f"])
        assertTrue(m.containsKey("z") && m["z"] == null)
        assertNull(Json.parseFlatObject("{\"a\":{}}"))
        assertNull(Json.parseFlatObject("{\"a\":\"\\x\"}"))
        assertNull(Json.parseFlatObject("{\"a\":\"\\u12\"}"))
        assertNull(Json.parseFlatObject("{\"a\":1,}"))
        assertNull(Json.parseFlatObject("{'a':1}"))
    }
}
