package io.github.st34x.musicremote.helper.core

/**
 * Tiny JSON helpers so the protocol layer stays pure JVM (android.org.json is not available in unit tests).
 * Writing: [quote]. Reading: [parseFlatObject], a strict parser for one flat object of scalar values.
 */
object Json {
    fun quote(s: String): String {
        val sb = StringBuilder(s.length + 2)
        sb.append('"')
        for (ch in s) {
            when {
                ch == '"' -> sb.append("\\\"")
                ch == '\\' -> sb.append("\\\\")
                ch == '\n' -> sb.append("\\n")
                ch == '\r' -> sb.append("\\r")
                ch == '\t' -> sb.append("\\t")
                ch == '\b' -> sb.append("\\b")
                ch == '\u000C' -> sb.append("\\f")
                ch < ' ' || ch == '\u2028' || ch == '\u2029' ->
                    sb.append("\\u").append(ch.code.toString(16).padStart(4, '0'))
                else -> sb.append(ch)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    /**
     * Parses `{"k":"v","n":1,"b":true,"x":null}`. Values: String, Double, Boolean or null.
     * Returns null for anything malformed, nested (objects/arrays) or followed by trailing text.
     */
    fun parseFlatObject(text: String): Map<String, Any?>? =
        try {
            FlatParser(text).parse()
        } catch (e: ParseError) {
            null
        }

    private class ParseError : Exception()

    private class FlatParser(private val s: String) {
        private var i = 0

        fun parse(): Map<String, Any?> {
            val out = LinkedHashMap<String, Any?>()
            ws()
            expect('{')
            ws()
            if (peek() == '}') {
                i++
            } else {
                while (true) {
                    ws()
                    val key = string()
                    ws()
                    expect(':')
                    ws()
                    out[key] = value()
                    ws()
                    val c = next()
                    if (c == ',') continue
                    if (c == '}') break
                    fail()
                }
            }
            ws()
            if (i != s.length) fail()
            return out
        }

        private fun fail(): Nothing = throw ParseError()

        private fun peek(): Char = if (i < s.length) s[i] else '\u0000'

        private fun next(): Char {
            if (i >= s.length) fail()
            return s[i++]
        }

        private fun expect(c: Char) {
            if (next() != c) fail()
        }

        private fun ws() {
            while (i < s.length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++
        }

        private fun value(): Any? =
            when (peek()) {
                '"' -> string()
                't' -> literal("true", true)
                'f' -> literal("false", false)
                'n' -> literal("null", null)
                '-', in '0'..'9' -> number()
                else -> fail()
            }

        private fun literal(word: String, v: Any?): Any? {
            if (!s.startsWith(word, i)) fail()
            i += word.length
            return v
        }

        private fun number(): Double {
            val start = i
            while (i < s.length && s[i] in "+-0123456789.eE") i++
            return s.substring(start, i).toDoubleOrNull() ?: fail()
        }

        private fun string(): String {
            expect('"')
            val sb = StringBuilder()
            while (true) {
                val c = next()
                when {
                    c == '"' -> return sb.toString()
                    c == '\\' -> sb.append(escape())
                    c < ' ' -> fail()
                    else -> sb.append(c)
                }
            }
        }

        private fun escape(): Char =
            when (next()) {
                '"' -> '"'
                '\\' -> '\\'
                '/' -> '/'
                'b' -> '\b'
                'f' -> '\u000C'
                'n' -> '\n'
                'r' -> '\r'
                't' -> '\t'
                'u' -> {
                    var code = 0
                    repeat(4) {
                        val d = Character.digit(next(), 16)
                        if (d < 0) fail()
                        code = code * 16 + d
                    }
                    code.toChar()
                }
                else -> fail()
            }
    }
}
