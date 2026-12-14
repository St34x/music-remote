package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** The audio routing log lines: first a full line, then one line per changed field, nothing when unchanged. */
class AudioChangeTrackerTest {
    private val base =
        AudioSnapshot(
            mode = "NORMAL",
            commDevice = "-",
            scoOn = false,
            musicVolume = 7,
            musicMax = 15,
            musicMuted = false,
            btOutputs = listOf("BLUETOOTH_A2DP 'Buds'"),
            players = listOf("MEDIA -> BLUETOOTH_A2DP 'Buds'"),
        )

    @Test
    fun firstObservationIsOneFullLine() {
        assertEquals(
            listOf(
                "audio: mode NORMAL, comm -, sco off, music 7/15, bt BLUETOOTH_A2DP 'Buds', " +
                    "players MEDIA -> BLUETOOTH_A2DP 'Buds'",
            ),
            AudioChangeTracker().observe(base),
        )
    }

    @Test
    fun unchangedGivesNothing() {
        val t = AudioChangeTracker()
        t.observe(base)
        assertEquals(emptyList<String>(), t.observe(base.copy()))
    }

    @Test
    fun eachChangedFieldIsOneLine() {
        val t = AudioChangeTracker()
        t.observe(base)
        val next =
            base.copy(
                mode = "IN_COMMUNICATION",
                commDevice = "BLUETOOTH_SCO 'Buds'",
                scoOn = true,
                musicVolume = 0,
                musicMuted = true,
                btOutputs = emptyList(),
                players = listOf("MEDIA -> SPEAKER ''", "VOICE_COMMUNICATION -> BLUETOOTH_SCO 'Buds'"),
            )
        assertEquals(
            listOf(
                "audio mode NORMAL -> IN_COMMUNICATION",
                "comm device - -> BLUETOOTH_SCO 'Buds'",
                "bt sco off -> on",
                "music volume 7/15 -> 0/15",
                "music muted no -> yes",
                "bt outputs: none",
                "players: MEDIA -> SPEAKER ''; VOICE_COMMUNICATION -> BLUETOOTH_SCO 'Buds'",
            ),
            t.observe(next),
        )
        assertEquals(listOf("audio mode IN_COMMUNICATION -> NORMAL"), t.observe(next.copy(mode = "NORMAL")))
    }
}
