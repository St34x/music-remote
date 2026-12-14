package io.github.st34x.musicremote.helper.core

/** Playback state names used on the wire. */
object PlayState {
    const val PLAYING = "playing"
    const val PAUSED = "paused"
    const val STOPPED = "stopped"
    const val NONE = "none"
    const val NO_ACCESS = "no-access"
}

/** One snapshot of what the helper sees. [rev] is opaque: compare for equality only. */
data class BridgeState(
    val rev: Long,
    val state: String,
    val pkg: String = "",
    val title: String = "",
    val artist: String = "",
    val album: String = "",
    val pos: Long = 0,
    val dur: Long = 0,
) {
    val playing: Boolean get() = state == PlayState.PLAYING

    fun toJson(): String =
        "{\"rev\":$rev" +
            ",\"playing\":$playing" +
            ",\"state\":${Json.quote(state)}" +
            ",\"pkg\":${Json.quote(pkg)}" +
            ",\"title\":${Json.quote(title)}" +
            ",\"artist\":${Json.quote(artist)}" +
            ",\"album\":${Json.quote(album)}" +
            ",\"pos\":$pos" +
            ",\"dur\":$dur}"
}

enum class Command(val wire: String) {
    PLAY("play"),
    PAUSE("pause"),
    TOGGLE("toggle"),
    NEXT("next"),
    PREV("prev"),
    ;

    companion object {
        /** Parses a request body `{"cmd":"..."}`; null when malformed or the command is unknown. */
        fun parse(body: String?): Command? {
            if (body == null) return null
            val obj = Json.parseFlatObject(body) ?: return null
            val name = obj["cmd"] as? String ?: return null
            return entries.firstOrNull { it.wire == name }
        }
    }
}

/** What the HTTP layer needs from the media side. */
interface BridgeBackend {
    fun state(): BridgeState

    /** Returns false when there is no media session to send the command to. */
    fun command(cmd: Command): Boolean
}

data class ApiRequest(
    val method: String,
    val path: String,
    val query: Map<String, String> = emptyMap(),
    val headers: Map<String, String> = emptyMap(),
    val body: String? = null,
)

data class ApiResponse(
    val status: Int,
    val body: String,
    val headers: Map<String, String>,
)

/** The whole HTTP contract (docs/protocol.md) as a pure function, so it is unit-testable without a socket. */
class ApiHandler(
    private val token: () -> String,
    private val backend: BridgeBackend,
) {
    fun handle(req: ApiRequest): ApiResponse {
        val method = req.method.uppercase()
        if (method == "OPTIONS") return respond(204, "")

        val path = if (req.path.length > 1) req.path.trimEnd('/') else req.path
        if (path == HEALTH_PATH) {
            return if (method == "GET") respond(200, "{\"ok\":true,\"v\":1}") else methodNotAllowed("GET")
        }

        if (!authorized(req, method)) return error(401, "unauthorized")

        return when (path) {
            STATE_PATH -> if (method == "GET") state(req) else methodNotAllowed("GET")
            COMMAND_PATH -> if (method == "POST") command(req) else methodNotAllowed("POST")
            else -> error(404, "not-found")
        }
    }

    /**
     * The token may come from the `X-Bridge-Token` header, from the query parameter `t`, or (POST)
     * from the field `t` of the JSON body. The last two exist because a custom header forces a CORS
     * preflight that some WebViews block; query and `text/plain` bodies are "simple" requests.
     * Every presented credential is compared in constant time; any one matching is enough.
     * The token is never logged or echoed.
     */
    private fun authorized(req: ApiRequest, method: String): Boolean {
        val expected = token()
        val header = req.headers.entries.firstOrNull { it.key.equals(TOKEN_HEADER, ignoreCase = true) }?.value
        val query = req.query[TOKEN_PARAM]
        val body = if (method == "POST") bodyToken(req.body) else null
        var ok = false
        for (given in listOf(header, query, body)) {
            if (Token.constantTimeEquals(given, expected)) ok = true
        }
        return ok
    }

    private fun bodyToken(body: String?): String? {
        if (body == null || body.length > MAX_BODY_CHARS) return null
        return Json.parseFlatObject(body)?.get(TOKEN_PARAM) as? String
    }

    private fun state(req: ApiRequest): ApiResponse {
        val st = backend.state()
        val since = req.query["since"]?.trim()?.toLongOrNull()
        if (since != null && since == st.rev) return respond(304, "")
        return respond(200, st.toJson())
    }

    private fun command(req: ApiRequest): ApiResponse {
        val body = req.body
        if (body != null && body.length > MAX_BODY_CHARS) return error(413, "too-large")
        val cmd = Command.parse(body) ?: return error(400, "unknown-cmd")
        return if (backend.command(cmd)) {
            respond(200, "{\"ok\":true}")
        } else {
            respond(200, "{\"ok\":false,\"error\":\"no-session\"}")
        }
    }

    private fun methodNotAllowed(allow: String): ApiResponse {
        val r = error(405, "method-not-allowed")
        return r.copy(headers = r.headers + ("Allow" to "$allow, OPTIONS"))
    }

    private fun error(status: Int, code: String) = respond(status, "{\"ok\":false,\"error\":${Json.quote(code)}}")

    private fun respond(status: Int, body: String) = ApiResponse(status, body, COMMON_HEADERS)

    companion object {
        const val HEALTH_PATH = "/v1/health"
        const val STATE_PATH = "/v1/state"
        const val COMMAND_PATH = "/v1/command"
        const val TOKEN_HEADER = "X-Bridge-Token"
        const val TOKEN_PARAM = "t"
        const val MAX_BODY_CHARS = 4096
        const val CONTENT_TYPE = "application/json; charset=utf-8"

        val COMMON_HEADERS: Map<String, String> =
            linkedMapOf(
                "Access-Control-Allow-Origin" to "*",
                "Access-Control-Allow-Headers" to "X-Bridge-Token, Content-Type",
                "Access-Control-Allow-Methods" to "GET, POST, OPTIONS",
                "Access-Control-Allow-Private-Network" to "true",
                "Access-Control-Max-Age" to "600",
                "Cache-Control" to "no-store",
            )
    }
}
