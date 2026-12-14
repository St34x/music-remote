package io.github.st34x.musicremote.helper.core

/**
 * A flag that is on for [durationMs] after [trigger] (clock in milliseconds, e.g. SystemClock.uptimeMillis).
 * Used for "Show" (token in plain text for 10 s) and "Copied" (button label for 2 s).
 */
class TimedFlag(private val durationMs: Long) {
    private var until = Long.MIN_VALUE

    fun trigger(now: Long) {
        until = now + durationMs
    }

    fun clear() {
        until = Long.MIN_VALUE
    }

    fun isOn(now: Long): Boolean = now < until

    /** Milliseconds until the flag goes off (0 when off): the delay for the one-shot UI update. */
    fun remainingMs(now: Long): Long = if (isOn(now)) until - now else 0L
}

/** The pairing token on screen: masked by default, plain text only while "Show" is on (spec 2.4). */
object TokenMask {
    const val SHOW_MS = 10_000L
    const val COPIED_MS = 2_000L

    /** Always 20 bullets, whatever the token: the mask never shows its length or any character. */
    const val MASK_LENGTH = 20
    val MASK: String = "\u2022".repeat(MASK_LENGTH)

    fun display(token: String, shown: Boolean): String = if (shown) token else MASK
}
