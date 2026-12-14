package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Token mask, Show (10 s) and Copied (2 s) timers (helper-v1 spec 2.4). */
class TokenMaskTest {
    private val token = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

    @Test
    fun maskIsAlwaysTwentyBulletsAndHidesEverything() {
        assertEquals("\u2022".repeat(20), TokenMask.display(token, shown = false))
        assertEquals(TokenMask.MASK, TokenMask.display("abc", shown = false))
        assertEquals(TokenMask.MASK, TokenMask.display("", shown = false))
        assertFalse(TokenMask.MASK.any { it != '\u2022' })
        assertEquals(token, TokenMask.display(token, shown = true))
    }

    @Test
    fun showLastsTenSecondsThenMasksAgain() {
        val reveal = TimedFlag(TokenMask.SHOW_MS)
        assertFalse(reveal.isOn(1_000))
        reveal.trigger(1_000)
        assertTrue(reveal.isOn(1_000))
        assertTrue(reveal.isOn(10_999))
        assertEquals(1, reveal.remainingMs(10_999))
        assertFalse(reveal.isOn(11_000))
        assertEquals(0, reveal.remainingMs(11_000))
        assertEquals(10_000, TokenMask.SHOW_MS)
    }

    @Test
    fun hideEndsShowAtOnceAndShowAgainRestartsTheTimer() {
        val reveal = TimedFlag(TokenMask.SHOW_MS)
        reveal.trigger(0)
        reveal.clear()
        assertFalse(reveal.isOn(1))
        reveal.trigger(5_000)
        assertEquals(10_000, reveal.remainingMs(5_000))
        assertTrue(reveal.isOn(14_999))
    }

    @Test
    fun copiedLastsTwoSecondsAndARepeatTapExtendsIt() {
        val copied = TimedFlag(TokenMask.COPIED_MS)
        copied.trigger(0)
        assertTrue(copied.isOn(1_999))
        copied.trigger(1_500)
        assertTrue(copied.isOn(3_499))
        assertFalse(copied.isOn(3_500))
        assertEquals(2_000, TokenMask.COPIED_MS)
    }
}
