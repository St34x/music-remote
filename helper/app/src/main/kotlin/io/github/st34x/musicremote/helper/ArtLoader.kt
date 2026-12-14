package io.github.st34x.musicremote.helper

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.net.Uri
import io.github.st34x.musicremote.helper.core.ArtImage
import io.github.st34x.musicremote.helper.core.ArtLadder
import io.github.st34x.musicremote.helper.core.ArtScale
import io.github.st34x.musicremote.helper.core.ArtSources
import java.io.ByteArrayOutputStream

/**
 * Turns the media session's album art into a small JPEG/PNG held in memory. Order: the metadata bitmaps
 * ALBUM_ART, ART, DISPLAY_ICON; only if none is there, a `content://` URI of the same keys that opens without
 * any extra permission. The helper never fetches http(s)/file URIs: it does not go to the internet.
 * Nothing is written to disk.
 */
class ArtLoader(private val resolver: ContentResolver) {
    /** A found art source: [key] is cheap to compute and changes when the picture or its source changes. */
    class Source(val key: String, val bitmap: Bitmap?, val uri: String?)

    /** Cheap: no decoding, no I/O. Null when the metadata has no usable art source. */
    fun source(md: MediaMetadata?): Source? {
        if (md == null) return null
        ArtSources.pickBitmap({ md.getBitmap(it) }, { !it.isRecycled && it.width > 0 && it.height > 0 })?.let { (name, bmp) ->
            return Source("bmp:$name:${bmp.width}x${bmp.height}", bmp, null)
        }
        ArtSources.pickUri { md.getString(it) }?.let { (name, uri) -> return Source("uri:$name:$uri", null, uri) }
        return null
    }

    /** Decodes (URI only), downsizes to at most 512 px and encodes under the 512 KB cap; null when that fails. */
    fun load(src: Source): ArtImage? =
        try {
            val bmp = src.bitmap ?: src.uri?.let { decodeUri(it) }
            bmp?.let { fromBitmap(it) }
        } catch (e: Exception) {
            null
        } catch (e: OutOfMemoryError) {
            null
        }

    private fun fromBitmap(original: Bitmap): ArtImage? {
        val soft: Bitmap =
            if (original.config == Bitmap.Config.HARDWARE) {
                original.copy(Bitmap.Config.ARGB_8888, false) ?: return null
            } else {
                original
            }
        try {
            val transparent = soft.hasAlpha() && hasRealTransparency(soft)
            return ArtLadder.encode(transparent) { maxSide, quality, png -> encode(soft, maxSide, quality, png) }
        } finally {
            // the software copy is ours; the bitmap that came from the metadata or decodeUri is handled by the caller
            if (soft !== original) soft.recycle()
        }
    }

    /** A bitmap flagged "has alpha" is usually opaque; only a really see-through picture is worth a PNG. */
    private fun hasRealTransparency(src: Bitmap): Boolean {
        val (w, h) = ArtScale.fit(src.width, src.height, PROBE_SIDE)
        val probe = if (w == src.width && h == src.height) src else Bitmap.createScaledBitmap(src, w, h, true)
        try {
            val px = IntArray(w * h)
            probe.getPixels(px, 0, w, 0, 0, w, h)
            return px.any { (it ushr 24) != 0xff }
        } finally {
            if (probe !== src) probe.recycle()
        }
    }

    private fun encode(src: Bitmap, maxSide: Int, quality: Int, png: Boolean): ByteArray? {
        val (w, h) = ArtScale.fit(src.width, src.height, maxSide)
        val scaled = if (w == src.width && h == src.height) src else Bitmap.createScaledBitmap(src, w, h, true)
        try {
            val out = ByteArrayOutputStream(64 * 1024)
            val format = if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
            return if (scaled.compress(format, quality, out)) out.toByteArray() else null
        } finally {
            if (scaled !== src) scaled.recycle()
        }
    }

    /** content:// only; a SecurityException (no grant), missing file or broken data means "no art". */
    private fun decodeUri(uri: String): Bitmap? {
        val u = Uri.parse(uri)
        if (!"content".equals(u.scheme, ignoreCase = true)) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        val w = bounds.outWidth
        val h = bounds.outHeight
        if (w <= 0 || h <= 0 || w.toLong() * h > MAX_SOURCE_PIXELS) return null
        var sample = 1
        while (maxOf(w, h) / (sample * 2) >= ArtScale.MAX_SIDE) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        return resolver.openInputStream(u)?.use { BitmapFactory.decodeStream(it, null, opts) }
    }

    private companion object {
        const val PROBE_SIDE = 64
        const val MAX_SOURCE_PIXELS = 64L * 1024 * 1024
    }
}
