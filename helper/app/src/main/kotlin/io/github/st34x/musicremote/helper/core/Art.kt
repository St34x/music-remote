package io.github.st34x.musicremote.helper.core

import java.security.MessageDigest

/**
 * Album art of the followed track, as served by `GET /v1/art`. Pure JVM (the Android side only turns a
 * Bitmap into bytes, see `ArtLoader`), so selection, bounds, cap and ids are unit-testable.
 *
 * Privacy: the art comes from the media session's own bitmaps (or a content:// URI that opens without
 * extra permission), is held in memory only for the current track and is never written to disk or sent
 * anywhere but the loopback response.
 */
class ArtImage private constructor(
    val bytes: ByteArray,
    val mime: String,
    /** Short opaque id (hash of [bytes]); changes whenever the image changes. */
    val id: String,
) {
    companion object {
        /** Hard cap for what is ever served. */
        const val MAX_BYTES = 512 * 1024
        const val JPEG = "image/jpeg"
        const val PNG = "image/png"

        /** Null when [bytes] is empty or larger than [MAX_BYTES], or [mime] is not JPEG/PNG. */
        fun of(bytes: ByteArray, mime: String): ArtImage? {
            if (bytes.isEmpty() || bytes.size > MAX_BYTES) return null
            if (mime != JPEG && mime != PNG) return null
            return ArtImage(bytes, mime, idOf(bytes))
        }

        /** First 6 bytes of SHA-256 as lower-case hex (12 characters). */
        fun idOf(bytes: ByteArray): String {
            val d = MessageDigest.getInstance("SHA-256").digest(bytes)
            val sb = StringBuilder(12)
            for (i in 0 until 6) sb.append((d[i].toInt() and 0xff).toString(16).padStart(2, '0'))
            return sb.toString()
        }
    }
}

/** Which metadata bitmap is used, in order: ALBUM_ART, ART, DISPLAY_ICON. */
object ArtSources {
    // Same strings as MediaMetadata.METADATA_KEY_ALBUM_ART / _ART / _DISPLAY_ICON (checked in ArtTest).
    const val ALBUM_ART = "android.media.metadata.ALBUM_ART"
    const val ART = "android.media.metadata.ART"
    const val DISPLAY_ICON = "android.media.metadata.DISPLAY_ICON"

    /** Same order for the content:// fallback (never http/https/file). */
    const val ALBUM_ART_URI = "android.media.metadata.ALBUM_ART_URI"
    const val ART_URI = "android.media.metadata.ART_URI"
    const val DISPLAY_ICON_URI = "android.media.metadata.DISPLAY_ICON_URI"

    val BITMAP_ORDER: List<String> = listOf(ALBUM_ART, ART, DISPLAY_ICON)
    val URI_ORDER: List<String> = listOf(ALBUM_ART_URI, ART_URI, DISPLAY_ICON_URI)

    /** The first key of [BITMAP_ORDER] whose value is present and [usable], with that value. */
    fun <T : Any> pickBitmap(get: (String) -> T?, usable: (T) -> Boolean = { true }): Pair<String, T>? {
        for (key in BITMAP_ORDER) {
            val v = get(key) ?: continue
            if (usable(v)) return key to v
        }
        return null
    }

    /** Only content:// is ever opened (case-insensitive scheme); network and file URIs are skipped. */
    fun isOpenableUri(uri: String?): Boolean = uri != null && uri.regionMatches(0, "content://", 0, 10, ignoreCase = true)

    /** The first key of [URI_ORDER] with an openable content:// URI, with that URI. */
    fun pickUri(get: (String) -> String?): Pair<String, String>? {
        for (key in URI_ORDER) {
            val u = get(key)?.trim()
            if (isOpenableUri(u)) return key to u!!
        }
        return null
    }
}

/** Target size: long side at most [MAX_SIDE], aspect ratio kept, never enlarged, never below 1 px. */
object ArtScale {
    const val MAX_SIDE = 512

    fun fit(width: Int, height: Int, maxSide: Int = MAX_SIDE): Pair<Int, Int> {
        if (width <= 0 || height <= 0) return 1 to 1
        val longSide = maxOf(width, height)
        if (longSide <= maxSide) return width to height
        val scale = maxSide.toDouble() / longSide
        val w = Math.round(width * scale).toInt().coerceIn(1, maxSide)
        val h = Math.round(height * scale).toInt().coerceIn(1, maxSide)
        return w to h
    }
}

/** What the Android side offers the ladder: downscale to [maxSide], encode; null on failure. */
fun interface ArtEncoder {
    fun encode(maxSide: Int, quality: Int, png: Boolean): ByteArray?
}

/**
 * Finds a size/quality that fits under [ArtImage.MAX_BYTES]: first 512 px JPEG q85 (PNG instead when the
 * picture really has transparency), then smaller steps; null when nothing fits.
 */
object ArtLadder {
    data class Step(val maxSide: Int, val quality: Int)

    val JPEG_STEPS = listOf(Step(512, 85), Step(512, 70), Step(384, 70), Step(256, 60), Step(160, 60))
    val PNG_STEPS = listOf(Step(512, 100), Step(384, 100), Step(256, 100))

    fun encode(transparent: Boolean, encoder: ArtEncoder): ArtImage? {
        if (transparent) {
            for (s in PNG_STEPS) {
                val img = encoder.encode(s.maxSide, s.quality, true)?.let { ArtImage.of(it, ArtImage.PNG) }
                if (img != null) return img
            }
        }
        for (s in JPEG_STEPS) {
            val img = encoder.encode(s.maxSide, s.quality, false)?.let { ArtImage.of(it, ArtImage.JPEG) }
            if (img != null) return img
        }
        return null
    }
}

/**
 * The art of the current track only. [lookup] keeps the previous result while [key] stays the same and
 * recomputes (calling [load]) when it changes; a null key (no session) drops the image.
 */
class ArtCache {
    private var key: String? = null
    private var image: ArtImage? = null
    private var ready = false
    private var loading = false

    /** Loads inside the cache's lock; fine for work that does no I/O. Slow loads use [claim]/[store]. */
    @Synchronized
    fun lookup(key: String?, load: () -> ArtImage?): ArtImage? {
        if (key == null) {
            clear()
            return null
        }
        if (key == this.key && ready) return image
        reset(key)
        image = load()
        ready = true
        return image
    }

    @Synchronized
    fun current(): ArtImage? = image

    /** Whether the result for [key] (possibly "no art") is available without loading. */
    @Synchronized
    fun has(key: String): Boolean = key == this.key && ready

    /**
     * Slow-load protocol, so the caller can load without holding any lock: true when the caller must load
     * [key] now (it is neither ready nor being loaded by someone else). Switching to another key drops the
     * old image at once. The caller then loads outside every lock and hands the result to [store].
     */
    @Synchronized
    fun claim(key: String): Boolean {
        if (key != this.key) reset(key)
        if (ready || loading) return false
        loading = true
        return true
    }

    /** Stores [image] for [key] only while [key] is still the wanted one; false (result discarded) otherwise. */
    @Synchronized
    fun store(key: String, image: ArtImage?): Boolean {
        if (key != this.key) return false
        this.image = image
        ready = true
        loading = false
        return true
    }

    /** Gives up a [claim] without a result (the loader threw); the next caller may try again. */
    @Synchronized
    fun release(key: String) {
        if (key == this.key && !ready) loading = false
    }

    /** Drops everything unless [key] is the one held (a stale picture must not outlive its track). */
    @Synchronized
    fun retain(key: String) {
        if (key != this.key) clear()
    }

    @Synchronized
    fun clear() {
        key = null
        image = null
        ready = false
        loading = false
    }

    private fun reset(key: String) {
        this.key = key
        image = null
        ready = false
        loading = false
    }
}
