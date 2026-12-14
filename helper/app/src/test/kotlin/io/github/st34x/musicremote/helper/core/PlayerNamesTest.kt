package io.github.st34x.musicremote.helper.core

import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/** Player names on the screen: the plugin's fixed list, shared so both apps name a player the same way. */
class PlayerNamesTest {
    @Test
    fun knownPackagesGetTheirNames() {
        assertEquals("YouTube Music", PlayerNames.of("com.google.android.apps.youtube.music"))
        assertEquals("Spotify", PlayerNames.of("com.spotify.music"))
        assertEquals("Deezer", PlayerNames.of("deezer.android.app"))
        assertEquals("SoundCloud", PlayerNames.of("com.soundcloud.android"))
        assertEquals("Apple Music", PlayerNames.of("com.apple.android.music"))
        assertEquals("Amazon Music", PlayerNames.of("com.amazon.mp3"))
        assertEquals("VLC", PlayerNames.of("org.videolan.vlc"))
        assertEquals(7, PlayerNames.KNOWN.size)
    }

    @Test
    fun unknownPackageIsItsLastSegmentCapitalised() {
        assertEquals("Player", PlayerNames.of("com.example.player"))
        assertEquals("Solo", PlayerNames.of("solo"))
        assertEquals("Trailing", PlayerNames.of("com.trailing."))
        assertEquals("", PlayerNames.of(""))
        assertEquals("", PlayerNames.of("..."))
    }

    /** The helper's list must equal the plugin's `APP_NAMES` (skipped only where the plugin sources are absent). */
    @Test
    fun listEqualsThePluginList() {
        val ts = File("../../plugin/src/phoneView.ts")
        assumeTrue("plugin sources not in this checkout", ts.isFile)
        val block = ts.readText().substringAfter("const APP_NAMES").substringBefore("};")
        val pairs = Regex("'([^']+)'\\s*:\\s*'([^']+)'").findAll(block).associate { it.groupValues[1] to it.groupValues[2] }
        assertEquals(PlayerNames.KNOWN, pairs)
    }
}
