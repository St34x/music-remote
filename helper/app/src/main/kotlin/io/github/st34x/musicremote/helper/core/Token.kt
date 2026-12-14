package io.github.st34x.musicremote.helper.core

import java.security.SecureRandom

/** Pairing token: 128 random bits as 32 lowercase hex characters, plus the constant-time check. */
object Token {
    const val BYTES = 16
    const val HEX_LENGTH = BYTES * 2
    private const val HEX = "0123456789abcdef"

    fun generate(random: SecureRandom = SecureRandom()): String {
        val b = ByteArray(BYTES)
        random.nextBytes(b)
        val sb = StringBuilder(HEX_LENGTH)
        for (x in b) {
            val v = x.toInt() and 0xff
            sb.append(HEX[v ushr 4]).append(HEX[v and 0x0f])
        }
        return sb.toString()
    }

    fun isWellFormed(s: String?): Boolean =
        s != null && s.length == HEX_LENGTH && s.all { it in '0'..'9' || it in 'a'..'f' }

    /**
     * Compares two strings without an early exit: the loop always runs over the longer input and
     * the length difference is folded into the result. A null on either side is never equal.
     */
    fun constantTimeEquals(a: String?, b: String?): Boolean {
        if (a == null || b == null) return false
        val x = a.toByteArray(Charsets.UTF_8)
        val y = b.toByteArray(Charsets.UTF_8)
        var diff = x.size xor y.size
        val n = maxOf(x.size, y.size)
        for (i in 0 until n) {
            val p = if (i < x.size) x[i].toInt() else 0
            val q = if (i < y.size) y[i].toInt() else 0
            diff = diff or (p xor q)
        }
        return diff == 0
    }
}
