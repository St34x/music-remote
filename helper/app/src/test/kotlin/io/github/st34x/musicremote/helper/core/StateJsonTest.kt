package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StateJsonTest {
    @Test
    fun shapeAndFieldOrder() {
        val s =
            BridgeState(
                rev = 42, state = PlayState.PLAYING, pkg = "com.example.player", title = "T", artist = "A",
                album = "B", pos = 1500, dur = 200000, vol = 7, volMax = 15, artId = "0123456789ab",
            )
        assertEquals(
            "{\"rev\":42,\"playing\":true,\"state\":\"playing\",\"pkg\":\"com.example.player\"," +
                "\"title\":\"T\",\"artist\":\"A\",\"album\":\"B\",\"pos\":1500,\"dur\":200000,\"vol\":7,\"volMax\":15," +
                "\"artId\":\"0123456789ab\"}",
            s.toJson(),
        )
    }

    @Test
    fun artIdIsNullWhenThereIsNoArt() {
        val json = BridgeState(1, PlayState.PLAYING).toJson()
        assertTrue(json, json.endsWith(",\"volMax\":0,\"artId\":null}"))
        assertEquals(null, Json.parseFlatObject(json)!!["artId"])
    }

    @Test
    fun parsesBackWithExpectedTypes() {
        val m = Json.parseFlatObject(BridgeState(5, PlayState.PAUSED, "p", "t", "a", "b", 10, 20, 3, 25).toJson())!!
        assertEquals(
            setOf("rev", "playing", "state", "pkg", "title", "artist", "album", "pos", "dur", "vol", "volMax", "artId"),
            m.keys,
        )
        assertEquals(5.0, m["rev"])
        assertEquals(false, m["playing"])
        assertEquals("paused", m["state"])
        assertEquals(10.0, m["pos"])
        assertEquals(20.0, m["dur"])
        assertEquals(3.0, m["vol"])
        assertEquals(25.0, m["volMax"])
    }

    @Test
    fun playingOnlyWhenStatePlaying() {
        for (st in listOf(PlayState.PAUSED, PlayState.STOPPED, PlayState.NONE, PlayState.NO_ACCESS)) {
            assertFalse(st, BridgeState(1, st).playing)
        }
        assertTrue(BridgeState(1, PlayState.PLAYING).playing)
    }

    @Test
    fun noAccessStateKeepsFullShape() {
        val m = Json.parseFlatObject(BridgeState(3, PlayState.NO_ACCESS).toJson())!!
        assertEquals("no-access", m["state"])
        assertEquals(false, m["playing"])
        assertEquals("", m["title"])
        assertEquals(0.0, m["dur"])
        assertEquals(0.0, m["vol"])
        assertEquals(0.0, m["volMax"])
    }

    @Test
    fun escapesQuotesBackslashesControlAndUnicode() {
        val title = "He said \"hi\" \\ back\nnew\ttab \u0001 \u2028 \u00e9\u4e2d \ud83c\udfb5"
        val json = BridgeState(1, PlayState.PLAYING, title = title).toJson()
        assertFalse("raw newline must be escaped", json.contains('\n'))
        assertFalse(json.contains('\u0001'))
        assertEquals(title, Json.parseFlatObject(json)!!["title"])
    }

    @Test
    fun stateEndpointReturnsJsonWithCommonHeaders() {
        val backend = FakeBackend(BridgeState(9, PlayState.PLAYING, "p", "t", "a", "b", 1, 2))
        val r = handlerFor(backend).handle(get("/v1/state"))
        assertEquals(200, r.status)
        assertEquals(backend.current.toJson(), r.body)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
    }

    @Test
    fun noAccessThroughEndpoint() {
        val backend = FakeBackend(BridgeState(2, PlayState.NO_ACCESS))
        val r = handlerFor(backend).handle(get("/v1/state"))
        assertEquals(200, r.status)
        assertEquals("no-access", Json.parseFlatObject(r.body)!!["state"])
    }
}
