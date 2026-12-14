package io.github.st34x.musicremote.helper.core

/** Chooses which media session the bridge follows. */
object SessionPicker {
    /** The preferred package if present, else the first playing session, else the first one. */
    fun <T> pick(items: List<T>, pkg: (T) -> String, isPlaying: (T) -> Boolean, preferred: String): T? =
        items.firstOrNull { pkg(it) == preferred }
            ?: items.firstOrNull { isPlaying(it) }
            ?: items.firstOrNull()
}
