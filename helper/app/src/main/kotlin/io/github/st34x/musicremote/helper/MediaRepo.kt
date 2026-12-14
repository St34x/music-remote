package io.github.st34x.musicremote.helper

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import io.github.st34x.musicremote.helper.core.BridgeBackend
import io.github.st34x.musicremote.helper.core.BridgeState
import io.github.st34x.musicremote.helper.core.Command
import io.github.st34x.musicremote.helper.core.PlayState
import io.github.st34x.musicremote.helper.core.SessionPicker

/**
 * Reads the active media sessions and sends transport commands.
 *
 * [state] works without [start] (the UI uses that); [start] additionally registers MediaController callbacks
 * and a sessions listener so [rev] moves as soon as something changes. [rev] is bumped whenever the observed
 * signature (session, state, metadata, raw position record) differs from the last one seen, so it is only
 * meaningful for equality tests. It starts at the epoch second so a helper restart never reuses old values.
 */
class MediaRepo(context: Context) : BridgeBackend {
    private val appContext = context.applicationContext
    private val sessionManager = appContext.getSystemService(MediaSessionManager::class.java)
    private val notificationManager = appContext.getSystemService(NotificationManager::class.java)
    private val listenerComponent = ComponentName(appContext, MediaListenerService::class.java)
    private val main = Handler(Looper.getMainLooper())

    private val lock = Any()
    private var rev = System.currentTimeMillis() / 1000
    private var lastSignature: String? = null
    private var started = false
    private var sessionsListenerRegistered = false
    private var watched: List<MediaController> = emptyList()

    private val callback =
        object : MediaController.Callback() {
            override fun onPlaybackStateChanged(state: PlaybackState?) {
                refresh()
            }

            override fun onMetadataChanged(metadata: MediaMetadata?) {
                refresh()
            }

            override fun onSessionDestroyed() {
                refresh()
            }
        }

    private val sessionsListener =
        MediaSessionManager.OnActiveSessionsChangedListener { refresh() }

    fun hasAccess(): Boolean = notificationManager.isNotificationListenerAccessGranted(listenerComponent)

    fun start() {
        synchronized(lock) { started = true }
        refresh()
    }

    fun stop() {
        synchronized(lock) {
            started = false
            watched.forEach { runCatching { it.unregisterCallback(callback) } }
            watched = emptyList()
            if (sessionsListenerRegistered) {
                runCatching { sessionManager.removeOnActiveSessionsChangedListener(sessionsListener) }
                sessionsListenerRegistered = false
            }
        }
    }

    override fun state(): BridgeState = refresh()

    override fun command(cmd: Command): Boolean {
        val controller = activeControllers()?.let { pick(it) } ?: return false
        val controls = controller.transportControls
        when (cmd) {
            Command.PLAY -> controls.play()
            Command.PAUSE -> controls.pause()
            Command.NEXT -> controls.skipToNext()
            Command.PREV -> controls.skipToPrevious()
            Command.TOGGLE ->
                if (mapState(controller.playbackState?.state) == PlayState.PLAYING) controls.pause() else controls.play()
        }
        return true
    }

    /** Fetches the sessions, keeps callbacks in sync, bumps [rev] on change and returns the snapshot. */
    private fun refresh(): BridgeState =
        synchronized(lock) {
            val controllers = activeControllers()
            if (controllers == null) {
                watched = emptyList()
                sessionsListenerRegistered = false
                return bump("no-access", BridgeState(rev, PlayState.NO_ACCESS))
            }
            if (started) syncWatchers(controllers)
            val chosen = pick(controllers)
            if (chosen == null) return bump("none", BridgeState(rev, PlayState.NONE))
            val md = chosen.metadata
            val ps = chosen.playbackState
            val state = mapState(ps?.state)
            val dur = md?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.coerceAtLeast(0) ?: 0
            val rawPos = ps?.position?.takeIf { it >= 0 } ?: 0
            val updated = ps?.lastPositionUpdateTime ?: 0
            val speed = ps?.playbackSpeed ?: 0f
            val signature =
                listOf(chosen.packageName, state, md?.getString(MediaMetadata.METADATA_KEY_TITLE),
                    md?.getString(MediaMetadata.METADATA_KEY_ARTIST), dur, rawPos, updated, speed).joinToString("|")
            var pos = rawPos
            if (state == PlayState.PLAYING && updated > 0) {
                pos += ((SystemClock.elapsedRealtime() - updated) * speed).toLong()
            }
            if (dur > 0) pos = pos.coerceAtMost(dur)
            pos = pos.coerceAtLeast(0)
            bump(
                signature,
                BridgeState(
                    rev = rev,
                    state = state,
                    pkg = chosen.packageName,
                    title = md?.getString(MediaMetadata.METADATA_KEY_TITLE).orEmpty(),
                    artist = (md?.getString(MediaMetadata.METADATA_KEY_ARTIST)
                        ?: md?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)).orEmpty(),
                    album = md?.getString(MediaMetadata.METADATA_KEY_ALBUM).orEmpty(),
                    pos = pos,
                    dur = dur,
                ),
            )
        }

    /** Bumps [rev] when [signature] changed and returns [snapshot] carrying the current rev. */
    private fun bump(signature: String, snapshot: BridgeState): BridgeState {
        if (signature != lastSignature) {
            lastSignature = signature
            rev++
        }
        return snapshot.copy(rev = rev)
    }

    private fun activeControllers(): List<MediaController>? =
        try {
            sessionManager.getActiveSessions(listenerComponent)
        } catch (e: SecurityException) {
            null
        }

    private fun pick(list: List<MediaController>): MediaController? =
        SessionPicker.pick(
            list,
            pkg = { it.packageName },
            isPlaying = { mapState(it.playbackState?.state) == PlayState.PLAYING },
            preferred = Config.PREFERRED_PLAYER_PACKAGE,
        )

    private fun syncWatchers(current: List<MediaController>) {
        if (!sessionsListenerRegistered) {
            try {
                sessionManager.addOnActiveSessionsChangedListener(sessionsListener, listenerComponent, main)
                sessionsListenerRegistered = true
            } catch (e: SecurityException) {
                // access revoked between the two calls; the next refresh reports no-access
            }
        }
        val currentTokens = current.map { it.sessionToken }.toSet()
        val watchedTokens = watched.map { it.sessionToken }.toSet()
        if (currentTokens == watchedTokens) return
        watched.forEach { runCatching { it.unregisterCallback(callback) } }
        current.forEach { it.registerCallback(callback, main) }
        watched = current
    }

    private fun mapState(code: Int?): String =
        when (code) {
            PlaybackState.STATE_PLAYING,
            PlaybackState.STATE_BUFFERING,
            PlaybackState.STATE_CONNECTING,
            PlaybackState.STATE_FAST_FORWARDING,
            PlaybackState.STATE_REWINDING,
            PlaybackState.STATE_SKIPPING_TO_NEXT,
            PlaybackState.STATE_SKIPPING_TO_PREVIOUS,
            PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM,
            -> PlayState.PLAYING
            PlaybackState.STATE_PAUSED -> PlayState.PAUSED
            PlaybackState.STATE_STOPPED, PlaybackState.STATE_ERROR -> PlayState.STOPPED
            else -> PlayState.NONE
        }
}
