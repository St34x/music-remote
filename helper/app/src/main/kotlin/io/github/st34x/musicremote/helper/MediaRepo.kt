package io.github.st34x.musicremote.helper

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import io.github.st34x.musicremote.helper.core.ActivityLog
import io.github.st34x.musicremote.helper.core.BridgeBackend
import io.github.st34x.musicremote.helper.core.BridgeState
import io.github.st34x.musicremote.helper.core.Command
import io.github.st34x.musicremote.helper.core.PlayState
import io.github.st34x.musicremote.helper.core.SeekMemory
import io.github.st34x.musicremote.helper.core.SeekOutcome
import io.github.st34x.musicremote.helper.core.SessionPicker
import io.github.st34x.musicremote.helper.core.StateChangeTracker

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
    private val audioManager: AudioManager? = appContext.getSystemService(AudioManager::class.java)
    private val tracker = StateChangeTracker()
    private val listenerComponent = ComponentName(appContext, MediaListenerService::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val seekMemory = SeekMemory(Config.SEEK_TRUST_MS)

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

    override fun command(cmd: Command): Boolean = commandDetailed(cmd) != null

    /**
     * Sends [cmd] through the session's TransportControls; volup/voldown go through
     * MediaController.adjustVolume (one step of the session's volume). No media keys, no audio focus.
     */
    override fun commandDetailed(cmd: Command): String? {
        val controller = activeControllers()?.let { pick(it) } ?: return null
        val controls = controller.transportControls
        val before = mapState(controller.playbackState?.state)
        val sent = Command.resolve(cmd, before)
        if (sent == Command.NEXT || sent == Command.PREV) synchronized(lock) { seekMemory.forget() }
        when (sent) {
            Command.PLAY -> controls.play()
            Command.PAUSE -> controls.pause()
            Command.NEXT -> controls.skipToNext()
            Command.PREV -> controls.skipToPrevious()
            Command.TOGGLE -> error("resolve() never returns TOGGLE")
            Command.VOLUP -> controller.adjustVolume(AudioManager.ADJUST_RAISE, 0)
            Command.VOLDOWN -> controller.adjustVolume(AudioManager.ADJUST_LOWER, 0)
        }
        return "${sent.wire} -> ${label(controller.packageName)} (was $before)"
    }

    /** Needs ACTION_SEEK_TO and a known position; counts from [SeekMemory.base], clamps to the track. */
    override fun seekBy(byMs: Long): SeekOutcome {
        val controller = activeControllers()?.let { pick(it) } ?: return SeekOutcome.NO_SESSION
        val ps = controller.playbackState ?: return SeekOutcome.CANNOT_SEEK
        if ((ps.actions and PlaybackState.ACTION_SEEK_TO) == 0L || ps.position < 0) return SeekOutcome.CANNOT_SEEK
        val now = SystemClock.elapsedRealtime()
        val speed = if (ps.state == PlaybackState.STATE_PLAYING) ps.playbackSpeed else 0f
        val drift = if (ps.lastPositionUpdateTime > 0) ((now - ps.lastPositionUpdateTime) * speed).toLong() else 0L
        val live = ps.position + drift
        val dur = controller.metadata?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L
        synchronized(lock) {
            val target = SeekMemory.target(seekMemory.base(controller.packageName, live, now, speed), byMs, dur)
            controller.transportControls.seekTo(target)
            seekMemory.remember(controller.packageName, target, now)
        }
        return SeekOutcome.OK
    }

    /** Level + max of what volup/voldown move: the session's own volume when it has one, else the music stream. */
    private fun volume(controller: MediaController?): Pair<Int, Int> {
        val info = controller?.let { runCatching { it.playbackInfo }.getOrNull() }
        if (info != null && info.maxVolume > 0) return info.currentVolume to info.maxVolume
        val am = audioManager ?: return 0 to 0
        return am.getStreamVolume(AudioManager.STREAM_MUSIC) to am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    }

    /** Fetches the sessions, keeps callbacks in sync, bumps [rev] on change and returns the snapshot. */
    private fun refresh(): BridgeState =
        synchronized(lock) {
            val controllers = activeControllers()
            if (controllers == null) {
                watched = emptyList()
                sessionsListenerRegistered = false
                track("-", PlayState.NO_ACCESS)
                return bump("no-access", BridgeState(rev, PlayState.NO_ACCESS))
            }
            if (started) syncWatchers(controllers)
            val chosen = pick(controllers)
            val (vol, volMax) = volume(chosen)
            if (chosen == null) {
                track("-", PlayState.NONE)
                return bump("none|$vol|$volMax", BridgeState(rev, PlayState.NONE, vol = vol, volMax = volMax))
            }
            val md = chosen.metadata
            val ps = chosen.playbackState
            val state = mapState(ps?.state)
            track(label(chosen.packageName), state)
            val dur = md?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.coerceAtLeast(0) ?: 0
            val rawPos = ps?.position?.takeIf { it >= 0 } ?: 0
            val updated = ps?.lastPositionUpdateTime ?: 0
            val speed = ps?.playbackSpeed ?: 0f
            val signature =
                listOf(chosen.packageName, state, md?.getString(MediaMetadata.METADATA_KEY_TITLE),
                    md?.getString(MediaMetadata.METADATA_KEY_ARTIST), dur, rawPos, updated, speed, vol, volMax).joinToString("|")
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
                    vol = vol,
                    volMax = volMax,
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

    /** Only the started (service) instance logs, so the screen's read-only repo does not double every line. */
    private fun track(session: String, state: String) {
        if (!started) return
        tracker.observe(session, state, audioManager?.isMusicActive)?.let { ActivityLog.shared.add(it) }
    }

    /** Whether any app is outputting music right now (a read; this app never plays or takes audio focus). */
    fun audioOutActive(): Boolean? = audioManager?.isMusicActive

    private fun label(pkg: String): String = if (pkg == Config.PREFERRED_PLAYER_PACKAGE) "YT Music" else pkg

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
