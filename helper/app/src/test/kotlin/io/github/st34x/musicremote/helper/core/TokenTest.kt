package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.SecureRandom

/** Test doubles and helpers shared by the protocol tests. */
class FakeBackend(var current: BridgeState = BridgeState(rev = 7, state = PlayState.PAUSED)) : BridgeBackend {
    val commands = mutableListOf<Command>()
    val seeks = mutableListOf<Long>()
    var hasSession = true
    var seekOutcome = SeekOutcome.OK
    var artImage: ArtImage? = null

    override fun state(): BridgeState = current

    override fun art(): ArtImage? = artImage

    override fun command(cmd: Command): Boolean {
        commands += cmd
        return hasSession
    }

    override fun seekBy(byMs: Long): SeekOutcome {
        seeks += byMs
        return seekOutcome
    }
}

const val TOKEN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

fun handlerFor(backend: BridgeBackend, token: String = TOKEN) = ApiHandler({ token }, backend)

fun get(path: String, token: String? = TOKEN, query: Map<String, String> = emptyMap()) =
    ApiRequest("GET", path, query, if (token == null) emptyMap() else mapOf("x-bridge-token" to token))

fun post(path: String, body: String?, token: String? = TOKEN) =
    ApiRequest("POST", path, emptyMap(), if (token == null) emptyMap() else mapOf("x-bridge-token" to token), body)

class TokenTest {
    @Test
    fun generatedTokenIs128BitHex() {
        val t = Token.generate(SecureRandom())
        assertEquals(32, t.length)
        assertTrue(Token.isWellFormed(t))
        assertNotEquals(t, Token.generate())
    }

    @Test
    fun wellFormedRejectsBadShapes() {
        assertFalse(Token.isWellFormed(null))
        assertFalse(Token.isWellFormed(""))
        assertFalse(Token.isWellFormed(TOKEN.substring(1)))
        assertFalse(Token.isWellFormed(TOKEN.uppercase()))
        assertFalse(Token.isWellFormed("z".repeat(32)))
    }

    @Test
    fun constantTimeEqualsCorrectIncorrectMissing() {
        assertTrue(Token.constantTimeEquals(TOKEN, TOKEN))
        assertFalse(Token.constantTimeEquals(TOKEN, TOKEN.dropLast(1) + "0"))
        assertFalse(Token.constantTimeEquals("0" + TOKEN.drop(1).dropLast(0), "1" + TOKEN.drop(1)))
        assertFalse(Token.constantTimeEquals(TOKEN, TOKEN + "0"))
        assertFalse(Token.constantTimeEquals(TOKEN, TOKEN.dropLast(1)))
        assertFalse(Token.constantTimeEquals(TOKEN, ""))
        assertFalse(Token.constantTimeEquals(TOKEN, null))
        assertFalse(Token.constantTimeEquals(null, TOKEN))
        assertFalse(Token.constantTimeEquals(null, null))
        assertTrue(Token.constantTimeEquals("", ""))
        // a trailing NUL must not make a shorter string equal
        assertFalse(Token.constantTimeEquals("a", "a\u0000"))
    }

    @Test
    fun stateAndCommandNeedCorrectToken() {
        val backend = FakeBackend()
        val h = handlerFor(backend)
        for (req in listOf(get("/v1/state", token = null), get("/v1/state", token = "wrong"),
            get("/v1/state", token = TOKEN.uppercase()), post("/v1/command", "{\"cmd\":\"play\"}", token = null),
            post("/v1/command", "{\"cmd\":\"play\"}", token = "nope"))) {
            val r = h.handle(req)
            assertEquals(req.path, 401, r.status)
            assertEquals("{\"ok\":false,\"error\":\"unauthorized\"}", r.body)
            assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        }
        assertTrue("no command may run without a valid token", backend.commands.isEmpty())
        assertEquals(200, h.handle(get("/v1/state")).status)
        assertEquals(200, h.handle(post("/v1/command", "{\"cmd\":\"play\"}")).status)
        assertEquals(listOf(Command.PLAY), backend.commands)
    }

    @Test
    fun tokenHeaderNameIsCaseInsensitive() {
        val h = handlerFor(FakeBackend())
        val r = h.handle(ApiRequest("GET", "/v1/state", headers = mapOf("X-Bridge-Token" to TOKEN)))
        assertEquals(200, r.status)
    }

    @Test
    fun unknownPathNeedsTokenToo() {
        val h = handlerFor(FakeBackend())
        assertEquals(401, h.handle(get("/v1/nothing", token = null)).status)
        assertEquals(404, h.handle(get("/v1/nothing")).status)
    }

    @Test
    fun healthNeedsNoToken() {
        val h = handlerFor(FakeBackend())
        val r = h.handle(get("/v1/health", token = null))
        assertEquals(200, r.status)
        assertEquals("{\"ok\":true,\"v\":1}", r.body)
    }

    @Test
    fun tokenIsReadAtRequestTimeSoRegenerationTakesEffect() {
        var current = TOKEN
        val h = ApiHandler({ current }, FakeBackend())
        assertEquals(200, h.handle(get("/v1/state")).status)
        current = "f".repeat(32)
        assertEquals(401, h.handle(get("/v1/state")).status)
        assertEquals(200, h.handle(get("/v1/state", token = current)).status)
    }
}
