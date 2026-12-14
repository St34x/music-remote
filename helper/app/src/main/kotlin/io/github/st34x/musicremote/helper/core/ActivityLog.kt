package io.github.st34x.musicremote.helper.core

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * The last [capacity] things the helper did or saw, newest first, each stamped HH:mm:ss: every command
 * received (with its source and what was sent to the player), refused command calls, and every change of
 * the followed session's play state. Shown on the main screen so a report can say whether a pause came
 * from us (a command line right before it) or from the player / the system (a state line with no command).
 * Thread-safe: the HTTP threads, the media callbacks (main thread) and the UI all use [shared].
 */
class ActivityLog(
    private val capacity: Int = DEFAULT_CAPACITY,
    private val clock: () -> Long = System::currentTimeMillis,
    private val zone: ZoneId = ZoneId.systemDefault(),
) {
    private val lines = ArrayDeque<String>()

    fun add(text: String) {
        val line = TIME.format(Instant.ofEpochMilli(clock()).atZone(zone)) + " " + text
        synchronized(lines) {
            lines.addFirst(line)
            while (lines.size > capacity) lines.removeLast()
        }
    }

    /** Newest first. */
    fun lines(): List<String> = synchronized(lines) { lines.toList() }

    companion object {
        const val DEFAULT_CAPACITY = 20
        private val TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm:ss")

        /** The process-wide log (service and screen live in the same process). */
        val shared = ActivityLog()

        /** Separate buffer for audio-route lines, so player churn can never push command lines out of [shared]. */
        val audio = ActivityLog()

        /** Both buffers as one screen text: command lines first, then the audio route lines under a header. */
        fun screenText(commands: List<String>, audioLines: List<String>, empty: String, audioHeader: String): String {
            val head = if (commands.isEmpty()) empty else commands.joinToString("\n")
            return if (audioLines.isEmpty()) head else head + "\n" + audioHeader + "\n" + audioLines.joinToString("\n")
        }

        /** Client-supplied text made safe for one log line: printable ASCII only, at most [max] chars. */
        fun clean(text: String, max: Int = 48): String {
            val printable = text.filter { it in ' '..'~' }.trim()
            return if (printable.length <= max) printable else printable.take(max - 1) + "~"
        }
    }
}
