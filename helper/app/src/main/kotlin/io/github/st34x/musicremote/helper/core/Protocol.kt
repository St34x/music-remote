package io.github.st34x.musicremote.helper.core

import kotlin.math.roundToLong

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
    /** Volume step the volup/voldown commands move, on the phone's own scale; 0 with [volMax] 0 = unknown. */
    val vol: Int = 0,
    val volMax: Int = 0,
    /** Short opaque id of the current track's art (`GET /v1/art`), null when there is none. */
    val artId: String? = null,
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
            ",\"dur\":$dur" +
            ",\"vol\":$vol" +
            ",\"volMax\":$volMax" +
            ",\"artId\":${if (artId == null) "null" else Json.quote(artId)}}"
}

enum class Command(val wire: String) {
    PLAY("play"),
    PAUSE("pause"),
    TOGGLE("toggle"),
    NEXT("next"),
    PREV("prev"),
    VOLUP("volup"),
    VOLDOWN("voldown"),
    ;

    companion object {
        /** Parses a request body `{"cmd":"..."}`; null when malformed or the command is unknown. */
        fun parse(body: String?): Command? {
            if (body == null) return null
            val obj = Json.parseFlatObject(body) ?: return null
            return fromWire(obj["cmd"])
        }

        fun fromWire(name: Any?): Command? = entries.firstOrNull { it.wire == name }

        /** What actually goes to the player: TOGGLE becomes PAUSE when [state] is playing, else PLAY. */
        fun resolve(cmd: Command, state: String): Command =
            if (cmd != TOGGLE) cmd else if (state == PlayState.PLAYING) PAUSE else PLAY
    }
}

/** Result of a relative seek. */
enum class SeekOutcome { OK, NO_SESSION, CANNOT_SEEK }

/** What the HTTP layer needs from the media side. */
interface BridgeBackend {
    fun state(): BridgeState

    /** Returns false when there is no media session to send the command to. */
    fun command(cmd: Command): Boolean

    /**
     * Like [command], but says what was sent and to whom (for the activity log), e.g.
     * "pause -> YT Music (was playing)"; null when there is no media session.
     */
    fun commandDetailed(cmd: Command): String? = if (command(cmd)) cmd.wire else null

    /** Moves playback by [byMs] (signed) from where it is now, clamped to the track. */
    fun seekBy(byMs: Long): SeekOutcome

    /** The current track's album art (at most [ArtImage.MAX_BYTES]), or null when there is none. */
    fun art(): ArtImage? = null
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
    /** Binary payload (album art); when set it replaces [body] on the wire and [contentType] is its type. */
    val bytes: ByteArray? = null,
    val contentType: String = ApiHandler.CONTENT_TYPE,
)

/** The whole HTTP contract (docs/protocol.md) as a pure function, so it is unit-testable without a socket. */
class ApiHandler(
    private val token: () -> String,
    private val backend: BridgeBackend,
    /** Every command call (accepted or refused) is written here when set. */
    private val log: ActivityLog? = null,
) {
    fun handle(req: ApiRequest): ApiResponse {
        val method = req.method.uppercase()
        if (method == "OPTIONS") return respond(204, "")

        val path = if (req.path.length > 1) req.path.trimEnd('/') else req.path
        if (path == HEALTH_PATH) {
            return if (method == "GET") respond(200, "{\"ok\":true,\"v\":1}") else methodNotAllowed("GET")
        }

        if (!authorized(req, method)) {
            if (path == COMMAND_PATH) log?.add("command refused: wrong or missing token")
            return error(401, "unauthorized")
        }

        return when (path) {
            STATE_PATH -> if (method == "GET") state(req) else methodNotAllowed("GET")
            COMMAND_PATH -> if (method == "POST") command(req) else methodNotAllowed("POST")
            ART_PATH -> if (method == "GET") art() else methodNotAllowed("GET")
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

    /** 200 with the image bytes, or 404 `no-art`. Never more than [ArtImage.MAX_BYTES] (checked again here). */
    private fun art(): ApiResponse {
        val img = backend.art()
        if (img == null || img.bytes.isEmpty() || img.bytes.size > ArtImage.MAX_BYTES) return error(404, "no-art")
        return ApiResponse(200, "", COMMON_HEADERS, img.bytes, img.mime)
    }

    private fun command(req: ApiRequest): ApiResponse {
        val body = req.body
        if (body != null && body.length > MAX_BODY_CHARS) return error(413, "too-large")
        val obj = body?.let { Json.parseFlatObject(it) }
        if (obj != null && obj["cmd"] == SEEK_CMD) return seek(req, obj["by"])
        val cmd = obj?.let { Command.fromWire(it["cmd"]) }
        if (cmd == null) {
            log?.add("command refused: unknown-cmd (${source(req)})")
            return error(400, "unknown-cmd")
        }
        val sent = backend.commandDetailed(cmd)
        log?.add("${cmd.wire} from ${source(req)} -> ${sent ?: "no-session"}")
        return if (sent != null) ok() else noSession()
    }

    /** `{"cmd":"seek","by":<signed ms>}`; `by` must be a finite number (rounded to whole ms). */
    private fun seek(req: ApiRequest, by: Any?): ApiResponse {
        val ms = (by as? Double)?.takeIf { it.isFinite() }
        if (ms == null) {
            log?.add("command refused: seek bad-arg (${source(req)})")
            return error(400, "bad-arg")
        }
        val outcome = backend.seekBy(ms.roundToLong())
        log?.add("seek ${ms.roundToLong()} ms from ${source(req)} -> ${outcome.name.lowercase().replace('_', '-')}")
        return when (outcome) {
            SeekOutcome.OK -> ok()
            SeekOutcome.NO_SESSION -> noSession()
            SeekOutcome.CANNOT_SEEK -> error(200, "cannot-seek")
        }
    }

    private fun ok() = respond(200, "{\"ok\":true}")

    private fun noSession() = error(200, "no-session")

    /**
     * Who asked, for the log: the optional `src` field of the POST body (plugin >= 0.1.3 names the
     * gesture, e.g. "click/ring sys:0"), else the Origin header, else "?". Never the token.
     */
    private fun source(req: ApiRequest): String {
        val body = req.body
        val src =
            if (body != null && body.length <= MAX_BODY_CHARS) Json.parseFlatObject(body)?.get(SRC_PARAM) as? String else null
        if (!src.isNullOrBlank()) return ActivityLog.clean(src)
        val origin = req.headers.entries.firstOrNull { it.key.equals("Origin", ignoreCase = true) }?.value
        return if (origin.isNullOrBlank()) "?" else "origin " + ActivityLog.clean(origin)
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
        const val ART_PATH = "/v1/art"
        const val SEEK_CMD = "seek"
        const val TOKEN_HEADER = "X-Bridge-Token"
        const val TOKEN_PARAM = "t"
        const val SRC_PARAM = "src"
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
