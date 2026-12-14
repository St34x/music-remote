package io.github.st34x.musicremote.helper.core

/**
 * Player app names shown on the screen ("Playing · YouTube Music"). The same fixed list as the plugin's phone
 * page (`plugin/src/phoneView.ts` `APP_NAMES`; `PlayerNamesTest` checks both lists are equal), so the helper and
 * the plugin always name a player the same way. Offline, no package queries. The activity log keeps its own
 * wording (`MediaRepo`), only the UI uses this.
 */
object PlayerNames {
    val KNOWN: Map<String, String> =
        linkedMapOf(
            "com.google.android.apps.youtube.music" to "YouTube Music",
            "com.spotify.music" to "Spotify",
            "deezer.android.app" to "Deezer",
            "com.soundcloud.android" to "SoundCloud",
            "com.apple.android.music" to "Apple Music",
            "com.amazon.mp3" to "Amazon Music",
            "org.videolan.vlc" to "VLC",
        )

    /** Known package -> its name; unknown -> the last package segment capitalised; empty -> "". */
    fun of(pkg: String): String {
        if (pkg.isEmpty()) return ""
        KNOWN[pkg]?.let { return it }
        val last = pkg.split('.').lastOrNull { it.isNotEmpty() } ?: return ""
        return last.replaceFirstChar { it.uppercaseChar() }
    }
}
