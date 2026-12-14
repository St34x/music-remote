package io.github.st34x.musicremote.helper.core

/**
 * Relative seek arithmetic, pure so it is unit-testable.
 *
 * A player publishes its new position late after a seek, so a second relative seek sent soon after
 * the first would count from the stale position and land in the same place. [SeekMemory] keeps our
 * own last target per package for [trustMs]; inside that window the next seek counts from it (plus
 * the play time since), otherwise from the position the player reports.
 */
class SeekMemory(private val trustMs: Long) {
    private var pkg: String? = null
    private var targetMs = 0L
    private var atMs = 0L

    fun remember(pkg: String, targetMs: Long, nowMs: Long) {
        this.pkg = pkg
        this.targetMs = targetMs
        this.atMs = nowMs
    }

    /** Track changes move playback on their own: the remembered target no longer applies. */
    fun forget() {
        pkg = null
    }

    /** The position a relative seek counts from; [speed] is 0 while not playing. */
    fun base(pkg: String, liveMs: Long, nowMs: Long, speed: Float): Long {
        if (pkg != this.pkg) return liveMs
        val since = nowMs - atMs
        if (since < 0 || since > trustMs) return liveMs
        return targetMs + (since * speed).toLong()
    }

    companion object {
        /** base + by, clamped to [0, dur]; dur <= 0 (unknown length) clamps only at 0. Never overflows. */
        fun target(baseMs: Long, byMs: Long, durMs: Long): Long {
            val upper = if (durMs > 0) durMs.toDouble() else Long.MAX_VALUE.toDouble()
            return (baseMs.toDouble() + byMs.toDouble()).coerceIn(0.0, upper).toLong()
        }
    }
}
