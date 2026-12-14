package io.github.st34x.musicremote.helper.core

/**
 * Text of the Diagnostics page (helper-v1 spec 3): the status lines of the report card and the plain text that
 * "Copy log" puts on the clipboard. Never contains the token (only "token: set (not shown)").
 */
object DiagnosticsReport {
    /** Facts the status card reports; [serverDetail] is the error / warning text, shown in full. */
    data class Facts(
        val version: String,
        val android: String,
        val address: String,
        val phase: ServerPhase,
        val serverDetail: String?,
        val access: Boolean,
        val batteryUnrestricted: Boolean,
        val state: BridgeState,
    )

    fun statusLines(f: Facts): List<String> =
        listOf(
            "helper ${f.version} \u00b7 Android ${f.android}",
            "server: " + server(f.phase, f.serverDetail, f.address),
            "token: set (not shown)",
            "notification access: " + if (f.access) "allowed" else "not allowed",
            "battery use: " + if (f.batteryUnrestricted) "unrestricted" else "optimised",
            "player: " + player(f.state),
        )

    fun server(phase: ServerPhase, detail: String?, address: String): String =
        when (phase) {
            ServerPhase.RUNNING -> "running on $address"
            ServerPhase.RUNNING_WARN -> "running on $address, warning: ${detail.orEmpty()}"
            ServerPhase.STARTING -> "starting"
            ServerPhase.ERROR -> "not running: ${detail.orEmpty()}"
            ServerPhase.NO_ANSWER -> "not running: no answer from the service"
            ServerPhase.OFF -> "off"
        }

    fun player(s: BridgeState): String =
        when (s.state) {
            PlayState.NONE, PlayState.NO_ACCESS -> s.state
            else -> "${PlayerNames.of(s.pkg)} \u00b7 ${s.state}"
        }

    /** A log line "HH:mm:ss text" split into its time and its text (no space: no time). */
    fun split(line: String): Pair<String, String> {
        val i = line.indexOf(' ')
        return if (i < 0) "" to line else line.substring(0, i) to line.substring(i + 1)
    }

    /** Clipboard text: the status lines, then each titled section with its lines (an empty section is left out). */
    fun copyText(status: List<String>, sections: List<Pair<String, List<String>>>): String {
        val parts = mutableListOf(status.joinToString("\n"))
        for ((title, lines) in sections) {
            if (lines.isNotEmpty()) parts += title + "\n" + lines.joinToString("\n")
        }
        return parts.joinToString("\n\n")
    }
}
