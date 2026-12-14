package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NotModifiedAndCorsTest {
    @Test
    fun unchangedRevGives304WithEmptyBody() {
        val backend = FakeBackend(BridgeState(rev = 7, state = PlayState.PLAYING))
        val r = handlerFor(backend).handle(get("/v1/state", query = mapOf("since" to "7")))
        assertEquals(304, r.status)
        assertEquals("", r.body)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
    }

    @Test
    fun changedOrMissingOrInvalidSinceGives200() {
        val backend = FakeBackend(BridgeState(rev = 7, state = PlayState.PLAYING))
        val h = handlerFor(backend)
        assertEquals(200, h.handle(get("/v1/state", query = mapOf("since" to "6"))).status)
        assertEquals(200, h.handle(get("/v1/state", query = mapOf("since" to "8"))).status) // e.g. helper restarted
        assertEquals(200, h.handle(get("/v1/state", query = mapOf("since" to "abc"))).status)
        assertEquals(200, h.handle(get("/v1/state", query = mapOf("since" to ""))).status)
        assertEquals(200, h.handle(get("/v1/state")).status)
    }

    @Test
    fun stateChangeAfterSinceGivesFreshBody() {
        val backend = FakeBackend(BridgeState(rev = 7, state = PlayState.PLAYING, title = "one"))
        val h = handlerFor(backend)
        assertEquals(304, h.handle(get("/v1/state", query = mapOf("since" to "7"))).status)
        backend.current = BridgeState(rev = 8, state = PlayState.PLAYING, title = "two")
        val r = h.handle(get("/v1/state", query = mapOf("since" to "7")))
        assertEquals(200, r.status)
        assertEquals(backend.current.toJson(), r.body)
    }

    @Test
    fun sinceWithoutTokenIsStill401() {
        val r = handlerFor(FakeBackend()).handle(get("/v1/state", token = null, query = mapOf("since" to "7")))
        assertEquals(401, r.status)
    }

    @Test
    fun optionsIs204WithoutTokenOnAnyPath() {
        val h = handlerFor(FakeBackend())
        for (p in listOf("/v1/state", "/v1/command", "/v1/health", "/whatever")) {
            val r = h.handle(ApiRequest("OPTIONS", p))
            assertEquals(p, 204, r.status)
            assertEquals("", r.body)
            assertEquals("*", r.headers["Access-Control-Allow-Origin"])
            assertEquals("X-Bridge-Token, Content-Type", r.headers["Access-Control-Allow-Headers"])
            assertEquals("GET, POST, OPTIONS", r.headers["Access-Control-Allow-Methods"])
        }
    }

    @Test
    fun everyKindOfResponseCarriesCorsHeaders() {
        val h = handlerFor(FakeBackend())
        val responses =
            listOf(
                h.handle(get("/v1/health", token = null)),
                h.handle(get("/v1/state")),
                h.handle(get("/v1/state", query = mapOf("since" to "7"))),
                h.handle(get("/v1/state", token = null)),
                h.handle(get("/nope")),
                h.handle(post("/v1/command", "garbage")),
                h.handle(post("/v1/command", "{\"cmd\":\"play\"}")),
                h.handle(post("/v1/state", "{}")),
                h.handle(ApiRequest("OPTIONS", "/v1/state")),
            )
        for (r in responses) {
            assertEquals("*", r.headers["Access-Control-Allow-Origin"])
            assertEquals("X-Bridge-Token, Content-Type", r.headers["Access-Control-Allow-Headers"])
            assertEquals("GET, POST, OPTIONS", r.headers["Access-Control-Allow-Methods"])
        }
    }

    @Test
    fun methodNotAllowedListsAllow() {
        val r = handlerFor(FakeBackend()).handle(post("/v1/state", "{}"))
        assertEquals(405, r.status)
        assertEquals("GET, OPTIONS", r.headers["Allow"])
        assertNull(handlerFor(FakeBackend()).handle(get("/v1/state")).headers["Allow"])
    }
}

class SessionPickerTest {
    private data class S(val pkg: String, val playing: Boolean)

    private val pref = "com.example.preferred"

    private fun pick(vararg items: S) = SessionPicker.pick(items.toList(), { it.pkg }, { it.playing }, pref)

    @Test
    fun preferredPackageWinsWhenPaused() {
        val r = pick(S("a", true), S(pref, false), S("b", true))
        assertEquals(S(pref, false), r)
    }

    @Test
    fun elseFirstPlaying() {
        assertEquals(S("b", true), pick(S("a", false), S("b", true), S("c", true)))
    }

    @Test
    fun elseFirst() {
        assertEquals(S("a", false), pick(S("a", false), S("b", false)))
    }

    @Test
    fun emptyGivesNull() {
        assertNull(pick())
    }
}
