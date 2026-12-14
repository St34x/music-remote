package io.github.st34x.musicremote.helper

import io.github.st34x.musicremote.helper.core.ApiHandler
import io.github.st34x.musicremote.helper.core.ArtImage
import io.github.st34x.musicremote.helper.core.BridgeBackend
import io.github.st34x.musicremote.helper.core.BridgeState
import io.github.st34x.musicremote.helper.core.Command
import io.github.st34x.musicremote.helper.core.Json
import io.github.st34x.musicremote.helper.core.PlayState
import io.github.st34x.musicremote.helper.core.SeekOutcome
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.URL

/** Real sockets: starts the NanoHTTPD adapter on an ephemeral loopback port and talks HTTP to it. */
class HttpServerTest {
    private val token = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    private val seen = mutableListOf<Command>()
    private var art: ArtImage? = null
    private val backend =
        object : BridgeBackend {
            override fun state() = BridgeState(11, PlayState.PLAYING, "pkg.x", "Title \"q\"", "Artist", "Album", 1000, 5000)

            override fun art() = art

            override fun command(cmd: Command): Boolean {
                seen += cmd
                return true
            }

            override fun seekBy(byMs: Long) = SeekOutcome.OK
        }
    private lateinit var server: HttpServer
    private var port = 0

    @Before
    fun start() {
        server = HttpServer(0, ApiHandler({ token }, backend))
        server.start(5000, true)
        port = server.listeningPort
    }

    @After
    fun stop() {
        server.stop()
    }

    private class Reply(val code: Int, val body: String, val headers: Map<String, String>, val raw: ByteArray = ByteArray(0))

    private fun call(
        method: String,
        path: String,
        token: String? = this.token,
        body: String? = null,
        contentType: String = "application/json",
    ): Reply {
        val c = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 3000
        c.readTimeout = 3000
        if (token != null) c.setRequestProperty("X-Bridge-Token", token)
        if (body != null) {
            c.doOutput = true
            c.setRequestProperty("Content-Type", contentType)
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val code = c.responseCode
        val stream = if (code >= 400) c.errorStream else c.inputStream
        val raw = stream?.use { it.readBytes() } ?: ByteArray(0)
        val text = String(raw)
        val h = HashMap<String, String>()
        for ((k, v) in c.headerFields) if (k != null) h[k.lowercase()] = v.joinToString(",")
        return Reply(code, text, h, raw)
    }

    @Test
    fun artOverRealSocket() {
        val bytes = ByteArray(5000) { (it % 251).toByte() }
        // no art yet: 404 with the usual headers; no token: 401
        val none = call("GET", "/v1/art?t=$token", token = null)
        assertEquals(404, none.code)
        assertEquals("{\"ok\":false,\"error\":\"no-art\"}", none.body)
        assertEquals("*", none.headers["access-control-allow-origin"])
        assertEquals(401, call("GET", "/v1/art", token = null).code)
        assertEquals(401, call("GET", "/v1/art?t=wrong", token = null).code)

        art = ArtImage.of(bytes, ArtImage.JPEG)
        assertEquals(401, call("GET", "/v1/art", token = null).code)
        for (r in listOf(call("GET", "/v1/art?t=$token", token = null), call("GET", "/v1/art"))) {
            assertEquals(200, r.code)
            assertEquals("image/jpeg", r.headers["content-type"])
            assertEquals("no-store", r.headers["cache-control"])
            assertEquals("*", r.headers["access-control-allow-origin"])
            assertEquals("true", r.headers["access-control-allow-private-network"])
            assertEquals(bytes.size.toString(), r.headers["content-length"])
            assertTrue(bytes.contentEquals(r.raw))
        }
        art = ArtImage.of(bytes, ArtImage.PNG)
        assertEquals("image/png", call("GET", "/v1/art?t=$token", token = null).headers["content-type"])
        assertEquals(405, call("POST", "/v1/art", body = "{}").code)
    }

    @Test
    fun healthWithoutToken() {
        val r = call("GET", "/v1/health", token = null)
        assertEquals(200, r.code)
        assertEquals("{\"ok\":true,\"v\":1}", r.body)
        assertEquals("*", r.headers["access-control-allow-origin"])
    }

    @Test
    fun stateNeedsToken() {
        assertEquals(401, call("GET", "/v1/state", token = null).code)
        assertEquals(401, call("GET", "/v1/state", token = "wrong").code)
        val r = call("GET", "/v1/state")
        assertEquals(200, r.code)
        assertEquals(backend.state().toJson(), r.body)
        assertTrue(r.headers["content-type"]!!.startsWith("application/json"))
        assertEquals("Title \"q\"", Json.parseFlatObject(r.body)!!["title"])
    }

    @Test
    fun sinceGives304() {
        val r = call("GET", "/v1/state?since=11")
        assertEquals(304, r.code)
        assertEquals("", r.body)
        assertEquals("*", r.headers["access-control-allow-origin"])
        assertEquals(200, call("GET", "/v1/state?since=10").code)
    }

    @Test
    fun commandOkAndBad() {
        val ok = call("POST", "/v1/command", body = "{\"cmd\":\"toggle\"}")
        assertEquals(200, ok.code)
        assertEquals("{\"ok\":true}", ok.body)
        assertEquals(400, call("POST", "/v1/command", body = "{\"cmd\":\"nope\"}").code)
        assertEquals(401, call("POST", "/v1/command", token = null, body = "{\"cmd\":\"play\"}").code)
        assertEquals(listOf(Command.TOGGLE), seen)
    }

    @Test
    fun simpleModeQueryTokenOverRealSocket() {
        val r = call("GET", "/v1/state?t=$token", token = null)
        assertEquals(200, r.code)
        assertEquals(backend.state().toJson(), r.body)
        assertEquals("*", r.headers["access-control-allow-origin"])
        assertEquals(304, call("GET", "/v1/state?since=11&t=$token", token = null).code)
        assertEquals(401, call("GET", "/v1/state?t=wrong", token = null).code)
        assertEquals(401, call("GET", "/v1/state?t=", token = null).code)
    }

    @Test
    fun simpleModeTextPlainBodyTokenOverRealSocket() {
        for (ct in listOf("text/plain", "text/plain;charset=UTF-8", "application/json")) {
            seen.clear()
            val ok = call("POST", "/v1/command", token = null, body = "{\"cmd\":\"next\",\"t\":\"$token\"}", contentType = ct)
            assertEquals(ct, 200, ok.code)
            assertEquals("{\"ok\":true}", ok.body)
            assertEquals(ct, listOf(Command.NEXT), seen)
            assertTrue(!ok.body.contains(token))
        }
        seen.clear()
        val bad = call("POST", "/v1/command", token = null, body = "{\"cmd\":\"next\",\"t\":\"wrong\"}", contentType = "text/plain")
        assertEquals(401, bad.code)
        assertEquals(401, call("POST", "/v1/command", token = null, body = "{\"cmd\":\"next\"}", contentType = "text/plain").code)
        assertTrue(seen.isEmpty())
        // header auth with a text/plain body keeps working
        assertEquals(200, call("POST", "/v1/command", body = "{\"cmd\":\"pause\"}", contentType = "text/plain").code)
        // body limit: header auth + oversized body is still 413
        assertEquals(413, call("POST", "/v1/command", body = "x".repeat(5000), contentType = "text/plain").code)
    }

    @Test
    fun optionsPreflight() {
        val r = call("OPTIONS", "/v1/command", token = null)
        assertEquals(204, r.code)
        assertEquals("*", r.headers["access-control-allow-origin"])
        assertEquals("X-Bridge-Token, Content-Type", r.headers["access-control-allow-headers"])
        assertEquals("GET, POST, OPTIONS", r.headers["access-control-allow-methods"])
    }

    @Test
    fun listensOnLoopbackOnly() {
        var checked = 0
        for (nic in NetworkInterface.getNetworkInterfaces()) {
            for (addr in nic.inetAddresses) {
                if (addr.isLoopbackAddress || addr.isLinkLocalAddress) continue
                checked++
                try {
                    Socket().use { it.connect(InetSocketAddress(addr, port), 500) }
                    fail("server reachable on non-loopback address $addr")
                } catch (e: java.io.IOException) {
                    // expected: refused or timed out
                }
            }
        }
        println("non-loopback addresses probed: $checked")
    }
}
