package io.github.st34x.musicremote.helper

import fi.iki.elonen.NanoHTTPD
import io.github.st34x.musicremote.helper.core.ApiHandler
import io.github.st34x.musicremote.helper.core.ApiRequest
import io.github.st34x.musicremote.helper.core.ApiResponse

/**
 * NanoHTTPD adapter around [ApiHandler]. Bound to [Config.BIND_HOST] (127.0.0.1) only; all protocol
 * decisions (token, CORS, routes, 304) live in the pure [ApiHandler].
 */
class HttpServer(
    port: Int,
    private val handler: ApiHandler,
) : NanoHTTPD(Config.BIND_HOST, port) {
    override fun serve(session: IHTTPSession): Response {
        val response =
            try {
                handler.handle(toRequest(session))
            } catch (e: Exception) {
                ApiResponse(500, "{\"ok\":false,\"error\":\"internal\"}", ApiHandler.COMMON_HEADERS)
            }
        return toNano(response)
    }

    private fun toRequest(session: IHTTPSession): ApiRequest {
        val method = session.method?.name ?: "GET"
        val headers = session.headers ?: emptyMap()
        val query = HashMap<String, String>()
        session.parameters?.forEach { (k, v) -> v.firstOrNull()?.let { query[k] = it } }

        var body: String? = null
        if (method == "POST") {
            val length = headers["content-length"]?.trim()?.toLongOrNull() ?: 0L
            body =
                if (length > ApiHandler.MAX_BODY_CHARS) {
                    "x".repeat(ApiHandler.MAX_BODY_CHARS + 1) // too large: let the handler answer 413 without reading
                } else {
                    val files = HashMap<String, String>()
                    try {
                        session.parseBody(files)
                        files["postData"]
                    } catch (e: Exception) {
                        null
                    }
                }
        }
        return ApiRequest(method, session.uri ?: "/", query, headers, body)
    }

    private fun toNano(r: ApiResponse): Response {
        val bytes = r.bytes
        val out =
            if (bytes != null && r.status == 200) {
                newFixedLengthResponse(CodeStatus(r.status), r.contentType, java.io.ByteArrayInputStream(bytes), bytes.size.toLong())
            } else {
                val body = if (r.status == 204 || r.status == 304) "" else r.body
                newFixedLengthResponse(CodeStatus(r.status), ApiHandler.CONTENT_TYPE, body)
            }
        r.headers.forEach { (k, v) -> out.addHeader(k, v) }
        return out
    }

    private class CodeStatus(private val code: Int) : Response.IStatus {
        override fun getRequestStatus(): Int = code

        override fun getDescription(): String =
            "$code " +
                when (code) {
                    200 -> "OK"
                    204 -> "No Content"
                    304 -> "Not Modified"
                    400 -> "Bad Request"
                    401 -> "Unauthorized"
                    404 -> "Not Found"
                    405 -> "Method Not Allowed"
                    413 -> "Payload Too Large"
                    else -> "Internal Server Error"
                }
    }
}
