package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** Diagnostics page text: status report lines, log row split, Copy log text (helper-v1 spec 3). */
class DiagnosticsReportTest {
    private val token = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

    private fun facts(
        phase: ServerPhase = ServerPhase.RUNNING,
        detail: String? = null,
        state: BridgeState = BridgeState(1, PlayState.PLAYING, pkg = "com.google.android.apps.youtube.music", title = "t"),
    ) = DiagnosticsReport.Facts("0.1.7 (8)", "16", "127.0.0.1:28901", phase, detail, true, true, state)

    @Test
    fun statusLinesAsInTheSpec() {
        assertEquals(
            listOf(
                "helper 0.1.7 (8) \u00b7 Android 16",
                "server: running on 127.0.0.1:28901",
                "token: set (not shown)",
                "notification access: allowed",
                "battery use: unrestricted",
                "player: YouTube Music \u00b7 playing",
            ),
            DiagnosticsReport.statusLines(facts()),
        )
        val bad = facts().copy(access = false, batteryUnrestricted = false, state = BridgeState(1, PlayState.NO_ACCESS))
        val lines = DiagnosticsReport.statusLines(bad)
        assertEquals("notification access: not allowed", lines[3])
        assertEquals("battery use: optimised", lines[4])
        assertEquals("player: no-access", lines[5])
        assertEquals("none", DiagnosticsReport.player(BridgeState(1, PlayState.NONE)))
    }

    @Test
    fun serverLineCarriesTheFullErrorOrWarning() {
        val a = "127.0.0.1:28901"
        val long = "IllegalStateException: cannot bind 127.0.0.1:28901: BindException: Address already in use"
        assertEquals("not running: $long", DiagnosticsReport.server(ServerPhase.ERROR, long, a))
        assertEquals("running on $a, warning: media access: x", DiagnosticsReport.server(ServerPhase.RUNNING_WARN, "media access: x", a))
        assertEquals("starting", DiagnosticsReport.server(ServerPhase.STARTING, null, a))
        assertEquals("not running: no answer from the service", DiagnosticsReport.server(ServerPhase.NO_ANSWER, null, a))
        assertEquals("off", DiagnosticsReport.server(ServerPhase.OFF, null, a))
    }

    @Test
    fun logLinesSplitAtTheFirstSpace() {
        assertEquals("20:01:40" to "volup from page -> sent", DiagnosticsReport.split("20:01:40 volup from page -> sent"))
        assertEquals("" to "nospace", DiagnosticsReport.split("nospace"))
        assertEquals("20:00:24" to "", DiagnosticsReport.split("20:00:24 "))
    }

    @Test
    fun copyTextHasStatusThenSectionsAndNeverTheToken() {
        val status = DiagnosticsReport.statusLines(facts())
        val text =
            DiagnosticsReport.copyText(
                status,
                listOf("Activity (newest first)" to listOf("20:01:40 a", "20:00:24 b"), "Audio route" to emptyList()),
            )
        assertEquals(status.joinToString("\n") + "\n\nActivity (newest first)\n20:01:40 a\n20:00:24 b", text)
        assertFalse(text.contains(token))
        val both = DiagnosticsReport.copyText(listOf("s"), listOf("A" to listOf("1"), "B" to listOf("2")))
        assertEquals("s\n\nA\n1\n\nB\n2", both)
    }
}
