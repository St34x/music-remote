package io.github.st34x.musicremote.helper

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import io.github.st34x.musicremote.helper.core.BridgeState
import io.github.st34x.musicremote.helper.core.NowKind
import io.github.st34x.musicremote.helper.core.NowPlaying

/** One read of the media side, made on a worker thread. [artChanged]: [art] replaces the shown picture. */
class MediaSnapshot(
    val state: BridgeState,
    val audioOut: Boolean?,
    val access: Boolean,
    val artChanged: Boolean,
    val art: Bitmap?,
)

/**
 * Reads the followed session for the main screen. While the server runs it reads the service's repo, whose art is
 * already in memory (`ArtCache`); otherwise the screen's own read-only repo (no art). The art bytes are decoded only
 * when `artId` changes (helper-v1 spec 2.3). Nothing is fetched or written. Worker thread only.
 */
class MediaReader(private val local: MediaRepo) {
    private var shownArtId: String? = null

    fun read(): MediaSnapshot {
        val source = BridgeService.media ?: local
        val (state, image) = source.snapshot()
        val wanted = state.artId
        var changed = false
        var bitmap: Bitmap? = null
        if (wanted != shownArtId && (wanted == null || image?.id == wanted)) {
            changed = true
            shownArtId = wanted
            bitmap = image?.let { decode(it.bytes) }
        }
        return MediaSnapshot(state, source.audioOutActive(), local.hasAccess(), changed, bitmap)
    }

    private fun decode(bytes: ByteArray): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= THUMB_PX) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        return try {
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
        } catch (e: OutOfMemoryError) {
            null
        }
    }

    private companion object {
        /** Decode to about this many px on the long side (80 dp at up to 3x). */
        const val THUMB_PX = 240
    }
}

/** The now playing card (helper-v1 spec 2.3). Main thread. */
class NowPlayingCard(private val activity: Activity) {
    private val art: ImageView = activity.findViewById(R.id.art)
    private val placeholder: View = activity.findViewById(R.id.art_placeholder)
    private val metaRow: View = activity.findViewById(R.id.meta_row)
    private val metaIcon: PixelIconView = activity.findViewById(R.id.meta_icon)
    private val metaText: TextView = activity.findViewById(R.id.meta_text)
    private val title: TextView = activity.findViewById(R.id.now_title)
    private val sub: TextView = activity.findViewById(R.id.now_sub)
    private val audioRow: View = activity.findViewById(R.id.audio_row)
    private val audioValue: TextView = activity.findViewById(R.id.audio_value)
    private var bitmap: Bitmap? = null

    fun render(s: MediaSnapshot) {
        if (s.artChanged) bitmap = s.art
        val now = NowPlaying.of(s.state, s.access)
        renderArt(if (now.showsArt) bitmap else null)
        renderText(now)
        audioRow.visibility = if (s.audioOut == null) View.GONE else View.VISIBLE
        audioValue.setText(if (s.audioOut == true) R.string.audio_on else R.string.audio_off)
    }

    private fun renderArt(b: Bitmap?) {
        art.setImageBitmap(b)
        art.contentDescription = if (b == null) null else activity.getString(R.string.cd_album_art)
        art.importantForAccessibility = if (b == null) View.IMPORTANT_FOR_ACCESSIBILITY_NO else View.IMPORTANT_FOR_ACCESSIBILITY_YES
        placeholder.visibility = if (b == null) View.VISIBLE else View.GONE
    }

    private fun renderText(now: NowPlaying) {
        val track = now.kind == NowKind.PLAYING || now.kind == NowKind.PAUSED
        // INVISIBLE, not GONE: the title keeps its place in every state (the layout never jumps)
        metaRow.visibility = if (track) View.VISIBLE else View.INVISIBLE
        title.setTextColor(activity.getColor(if (now.kind == NowKind.NO_ACCESS) R.color.mr_muted else R.color.mr_on))
        when (now.kind) {
            NowKind.PLAYING, NowKind.PAUSED -> {
                val playing = now.kind == NowKind.PLAYING
                metaIcon.setIconResource(if (playing) R.drawable.ic_mr_eq else R.drawable.ic_mr_pause)
                val word = activity.getString(if (playing) R.string.state_playing else R.string.state_paused)
                metaText.text = if (now.app.isEmpty()) word else activity.getString(R.string.now_playing_state, word, now.app)
                title.text = now.title
                sub.text = now.artist
                sub.visibility = if (now.artist.isEmpty()) View.GONE else View.VISIBLE
            }
            NowKind.NOTHING -> texts(R.string.now_nothing, R.string.now_nothing_sub)
            NowKind.NO_ACCESS -> texts(R.string.now_no_access, R.string.now_no_access_sub)
        }
    }

    private fun texts(titleRes: Int, subRes: Int) {
        title.setText(titleRes)
        sub.setText(subRes)
        sub.visibility = View.VISIBLE
    }
}
