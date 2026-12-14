package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** Output device log lines: the registration replay is one summary line, later changes are add / remove lines. */
class OutputDeviceTrackerTest {
    @Test
    fun firstObservationIsOneSummaryNotAddEvents() {
        assertEquals(
            listOf("outputs now: BLUETOOTH_A2DP 'Buds'; SPEAKER ''"),
            OutputDeviceTracker().observe(listOf("SPEAKER ''", "BLUETOOTH_A2DP 'Buds'")),
        )
        assertEquals(listOf("outputs now: none"), OutputDeviceTracker().observe(emptyList()))
    }

    @Test
    fun repeatedSameListGivesNothing() {
        val t = OutputDeviceTracker()
        t.observe(listOf("SPEAKER ''"))
        assertEquals(emptyList<String>(), t.observe(listOf("SPEAKER ''")))
    }

    @Test
    fun addAndRemoveAreOneLineEach() {
        val t = OutputDeviceTracker()
        t.observe(listOf("SPEAKER ''"))
        assertEquals(listOf("output added: BLUETOOTH_A2DP 'Buds'"), t.observe(listOf("SPEAKER ''", "BLUETOOTH_A2DP 'Buds'")))
        assertEquals(
            listOf("output added: USB_HEADSET 'X'", "output removed: BLUETOOTH_A2DP 'Buds'"),
            t.observe(listOf("SPEAKER ''", "USB_HEADSET 'X'")),
        )
        assertEquals(listOf("output removed: SPEAKER ''", "output removed: USB_HEADSET 'X'"), t.observe(emptyList()))
    }

    @Test
    fun twoIdenticalNamesAreCounted() {
        val t = OutputDeviceTracker()
        t.observe(listOf("SPEAKER ''"))
        assertEquals(listOf("output added: SPEAKER ''"), t.observe(listOf("SPEAKER ''", "SPEAKER ''")))
        assertEquals(listOf("output removed: SPEAKER ''"), t.observe(listOf("SPEAKER ''")))
    }
}
