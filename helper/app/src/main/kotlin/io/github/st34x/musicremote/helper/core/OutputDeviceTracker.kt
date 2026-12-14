package io.github.st34x.musicremote.helper.core

/**
 * Turns successive lists of connected audio *output* device names into log lines. The first list is
 * reported as one "outputs now: ..." line (Android replays every present device as "added" when a
 * device callback is registered; that replay must not look like devices being plugged in). After
 * that only real differences are reported, one line per device added or removed.
 */
class OutputDeviceTracker {
    private var last: List<String>? = null

    fun observe(now: List<String>): List<String> {
        val before = last
        last = now
        if (before == null) return listOf("outputs now: ${if (now.isEmpty()) "none" else now.sorted().joinToString("; ")}")
        val added = now.toMutableList()
        val removed = mutableListOf<String>()
        for (b in before) if (!added.remove(b)) removed += b
        return added.sorted().map { "output added: $it" } + removed.sorted().map { "output removed: $it" }
    }
}
