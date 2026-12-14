package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Simple mode": token as query parameter `t` or as field `t` of the body, no custom header. */
class SimpleModeAuthTest {
    private val unauthorized = "{\"ok\":false,\"error\":\"unauthorized\"}"

    private fun getQ(path: String, t: String?, extra: Map<String, String> = emptyMap()) =
        ApiRequest("GET", path, if (t == null) extra else extra + ("t" to t))

    private fun postB(body: String?, query: Map<String, String> = emptyMap()) =
        ApiRequest("POST", "/v1/command", query, mapOf("content-type" to "text/plain"), body)

    @Test
    fun stateWithQueryTokenOnly() {
        val h = handlerFor(FakeBackend())
        val r = h.handle(getQ("/v1/state", TOKEN))
        assertEquals(200, r.status)
        assertEquals(FakeBackend().state().toJson(), r.body)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        assertFalse("token must not be echoed", r.body.contains(TOKEN) || r.headers.values.any { it.contains(TOKEN) })
    }

    @Test
    fun queryTokenCombinesWithSince() {
        val h = handlerFor(FakeBackend(BridgeState(rev = 7, state = PlayState.PAUSED)))
        assertEquals(304, h.handle(getQ("/v1/state", TOKEN, mapOf("since" to "7"))).status)
        assertEquals(200, h.handle(getQ("/v1/state", TOKEN, mapOf("since" to "6"))).status)
    }

    @Test
    fun wrongOrMissingQueryTokenIs401() {
        val h = handlerFor(FakeBackend())
        for (t in listOf(null, "", "wrong", TOKEN.uppercase(), TOKEN + "0", TOKEN.dropLast(1))) {
            val r = h.handle(getQ("/v1/state", t))
            assertEquals("t=$t", 401, r.status)
            assertEquals(unauthorized, r.body)
            assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        }
        assertEquals(401, h.handle(getQ("/v1/nothing", "wrong")).status)
        assertEquals(404, h.handle(getQ("/v1/nothing", TOKEN)).status)
    }

    @Test
    fun textPlainBodyTokenRunsCommand() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        val r = h.handle(postB("{\"cmd\":\"next\",\"t\":\"$TOKEN\"}"))
        assertEquals(200, r.status)
        assertEquals("{\"ok\":true}", r.body)
        assertEquals(listOf(Command.NEXT), backend.commands)
        assertFalse(r.body.contains(TOKEN))
    }

    @Test
    fun bodyTokenWorksRegardlessOfKeyOrderAndWhitespace() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        assertEquals(200, h.handle(postB("{\"t\":\"$TOKEN\",\"cmd\":\"play\"}")).status)
        assertEquals(200, h.handle(postB(" {\n \"cmd\" : \"pause\" , \"t\" : \"$TOKEN\" } ")).status)
        assertEquals(listOf(Command.PLAY, Command.PAUSE), backend.commands)
    }

    @Test
    fun wrongOrMissingBodyTokenIs401AndNothingRuns() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        val bodies =
            listOf(
                "{\"cmd\":\"play\"}",
                "{\"cmd\":\"play\",\"t\":\"wrong\"}",
                "{\"cmd\":\"play\",\"t\":\"\"}",
                "{\"cmd\":\"play\",\"t\":null}",
                "{\"cmd\":\"play\",\"t\":1}",
                "{\"cmd\":\"play\",\"t\":[\"$TOKEN\"]}",
                "{\"cmd\":\"play\",\"t\":\"${TOKEN.uppercase()}\"}",
                "{\"cmd\":\"play\",\"t\":\"$TOKEN\"} trailing",
                "{\"cmd\":\"play\" \"t\":\"$TOKEN\"}",
                "t=$TOKEN",
                "",
                null,
            )
        for (b in bodies) {
            val r = h.handle(postB(b))
            assertEquals("body=$b", 401, r.status)
            assertEquals(unauthorized, r.body)
            assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        }
        assertTrue("no command may run without a valid token", backend.commands.isEmpty())
    }

    @Test
    fun bodyTokenIsNotReadOnGet() {
        val h = handlerFor(FakeBackend())
        val r = h.handle(ApiRequest("GET", "/v1/state", body = "{\"t\":\"$TOKEN\"}"))
        assertEquals(401, r.status)
    }

    @Test
    fun headerAuthStillWorksAndBodyTokenIsIgnoredThen() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        assertEquals(200, h.handle(post("/v1/command", "{\"cmd\":\"toggle\"}")).status)
        assertEquals(200, h.handle(post("/v1/command", "{\"cmd\":\"toggle\",\"t\":\"junk\"}")).status)
        assertEquals(listOf(Command.TOGGLE, Command.TOGGLE), backend.commands)
    }

    @Test
    fun authenticatedBadCommandStillGets400() {
        val h = handlerFor(FakeBackend())
        val r = h.handle(postB("{\"cmd\":\"explode\",\"t\":\"$TOKEN\"}"))
        assertEquals(400, r.status)
        assertEquals("{\"ok\":false,\"error\":\"unknown-cmd\"}", r.body)
    }

    @Test
    fun bodyLimitUnchanged() {
        val h = handlerFor(FakeBackend())
        // header auth: oversized body is 413 as before
        assertEquals(413, h.handle(post("/v1/command", "x".repeat(ApiHandler.MAX_BODY_CHARS + 1))).status)
        // body auth: a token hidden in an oversized body is not honoured (401, nothing runs)
        val pad = " ".repeat(ApiHandler.MAX_BODY_CHARS)
        assertEquals(401, h.handle(postB("{\"cmd\":\"play\",\"t\":\"$TOKEN\"}$pad")).status)
        // exactly at the limit still works
        val body = "{\"cmd\":\"play\",\"t\":\"$TOKEN\"}"
        val atLimit = body + " ".repeat(ApiHandler.MAX_BODY_CHARS - body.length)
        assertEquals(ApiHandler.MAX_BODY_CHARS, atLimit.length)
        assertEquals(200, h.handle(postB(atLimit)).status)
    }

    @Test
    fun queryTokenAlsoAcceptedOnPost() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        val r = h.handle(postB("{\"cmd\":\"prev\"}", mapOf("t" to TOKEN)))
        assertEquals(200, r.status)
        assertEquals(listOf(Command.PREV), backend.commands)
    }

    @Test
    fun healthAndOptionsStillNeedNoToken() {
        val h = handlerFor(FakeBackend())
        assertEquals(200, h.handle(getQ("/v1/health", null)).status)
        assertEquals(204, h.handle(ApiRequest("OPTIONS", "/v1/command")).status)
    }

    @Test
    fun tokenRotationInvalidatesQueryAndBodyTokens() {
        var current = TOKEN
        val h = ApiHandler({ current }, FakeBackend())
        assertEquals(200, h.handle(getQ("/v1/state", TOKEN)).status)
        current = "f".repeat(32)
        assertEquals(401, h.handle(getQ("/v1/state", TOKEN)).status)
        assertEquals(401, h.handle(postB("{\"cmd\":\"play\",\"t\":\"$TOKEN\"}")).status)
        assertEquals(200, h.handle(postB("{\"cmd\":\"play\",\"t\":\"$current\"}")).status)
    }
}
