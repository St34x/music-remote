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
import android.view.KeyEvent
import io.github.st34x.musicremote.helper.core.ActivityLog
import io.github.st34x.musicremote.helper.core.ArtCache
import io.github.st34x.musicremote.helper.core.ArtImage
import io.github.st34x.musicremote.helper.core.BridgeBackend
import io.github.st34x.musicremote.helper.core.BridgeState
import io.github.st34x.musicremote.helper.core.Command
import io.github.st34x.musicremote.helper.core.CommandPath
import io.github.st34x.musicremote.helper.core.MediaKeySink
import io.github.st34x.musicremote.helper.core.MediaKeys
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
    private val artLoader = ArtLoader(appContext.contentResolver)
    private val artCache = ArtCache()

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

    /** Art of the followed track (read afresh, so it matches the state just served); null when there is none. */
    override fun art(): ArtImage? = refreshWithArt().second

    /** State and art of one and the same read (the main screen; art is null unless [start]ed). */
    fun snapshot(): Pair<BridgeState, ArtImage?> = refreshWithArt()

    override fun command(cmd: Command): Boolean = commandDetailed(cmd) != null

    /**
     * play / pause (and toggle, resolved to one of them) go out as a media key press, like a headset button
     * ([MediaKeys]): through the system media-key routing when it points at the followed session, else straight
     * to that session, else TransportControls. next / prev stay TransportControls (skipToNext/skipToPrevious);
     * volup/voldown go through MediaController.adjustVolume (one step of the session's volume). The helper never
     * takes audio focus. The answer ends with the path used ("via media-key") for the activity log.
     */
    override fun commandDetailed(cmd: Command): String? {
        val controller = activeControllers()?.let { pick(it) } ?: return null
        val controls = controller.transportControls
        val before = mapState(controller.playbackState?.state)
        val sent = Command.resolve(cmd, before)
        if (sent == Command.NEXT || sent == Command.PREV) synchronized(lock) { seekMemory.forget() }
        val path =
            when (sent) {
                Command.PLAY, Command.PAUSE -> MediaKeys.dispatch(sent, KeySink(controller))
                Command.NEXT -> CommandPath.TRANSPORT.also { controls.skipToNext() }
                Command.PREV -> CommandPath.TRANSPORT.also { controls.skipToPrevious() }
                Command.TOGGLE -> error("resolve() never returns TOGGLE")
                Command.VOLUP -> CommandPath.VOLUME.also { controller.adjustVolume(AudioManager.ADJUST_RAISE, 0) }
                Command.VOLDOWN -> CommandPath.VOLUME.also { controller.adjustVolume(AudioManager.ADJUST_LOWER, 0) }
            }
        return "${sent.wire} -> ${label(controller.packageName)} (was $before) via ${path.label}"
    }

    /** The three ways [MediaKeys.dispatch] can hand a key to [controller]'s player. */
    private inner class KeySink(private val controller: MediaController) : MediaKeySink {
        /** Needs notification-listener access (which the controller list already needed); no extra permission. */
        override fun systemRoutesToFollowed(): Boolean =
            runCatching { sessionManager.getMediaKeyEventSession() }.getOrNull() == controller.sessionToken

        /** The call the Bluetooth AVRCP target makes for a headset PLAY / PAUSE button. */
        override fun systemKey(keyCode: Int): Boolean {
            val am = audioManager ?: return false
            return runCatching {
                val down = SystemClock.uptimeMillis()
                am.dispatchMediaKeyEvent(KeyEvent(down, down, KeyEvent.ACTION_DOWN, keyCode, 0))
                am.dispatchMediaKeyEvent(KeyEvent(down, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, keyCode, 0))
            }.isSuccess
        }

        /** The player acts on the DOWN; the UP is sent regardless so the press is complete. */
        override fun sessionKey(keyCode: Int): Boolean {
            val down = SystemClock.uptimeMillis()
            val taken = runCatching { controller.dispatchMediaButtonEvent(KeyEvent(down, down, KeyEvent.ACTION_DOWN, keyCode, 0)) }
            runCatching { controller.dispatchMediaButtonEvent(KeyEvent(down, SystemClock.uptimeMillis(), KeyEvent.ACTION_UP, keyCode, 0)) }
            return taken.getOrDefault(false)
        }

        override fun transport(cmd: Command) {
            when (cmd) {
                Command.PLAY -> controller.transportControls.play()
                Command.PAUSE -> controller.transportControls.pause()
                else -> error("no transport fallback for $cmd")
            }
        }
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
    private fun refresh(): BridgeState = refreshWithArt().first

    /** A picture still to be loaded for [key]; the claim on [key] is held by whoever got this job. */
    private class ArtJob(val key: String, val src: ArtLoader.Source)

    private class ArtStep(val image: ArtImage?, val job: ArtJob?)

    /** [state] is null only while [job] is pending (the round is then repeated after the load). */
    private class Round(val state: BridgeState?, val art: ArtImage?, val job: ArtJob?)

    /**
     * [observe] under [lock]; when the art of the track still has to be loaded (a content:// open and decode
     * can take as long as the player's provider wants), the load runs here with no lock held, its result is
     * stored only if the track key is still the wanted one, and the snapshot is taken again. After
     * [MAX_ART_ROUNDS] loads that did not stick (the track keeps changing) the snapshot goes out without art.
     */
    private fun refreshWithArt(): Pair<BridgeState, ArtImage?> {
        var rounds = 0
        while (true) {
            val round = observe(allowLoad = rounds < MAX_ART_ROUNDS)
            val job = round.job
            if (job == null) return checkNotNull(round.state) to round.art
            rounds++
            var loaded: ArtImage? = null
            var done = false
            try {
                loaded = artLoader.load(job.src)
                done = true
            } finally {
                if (done) artCache.store(job.key, loaded) else artCache.release(job.key)
            }
        }
    }

    private fun observe(allowLoad: Boolean): Round =
        synchronized(lock) {
            val controllers = activeControllers()
            if (controllers == null) {
                watched = emptyList()
                sessionsListenerRegistered = false
                artCache.clear()
                track("-", PlayState.NO_ACCESS)
                return Round(bump("no-access", BridgeState(rev, PlayState.NO_ACCESS)), null, null)
            }
            if (started) syncWatchers(controllers)
            val chosen = pick(controllers)
            val (vol, volMax) = volume(chosen)
            if (chosen == null) {
                artCache.clear()
                track("-", PlayState.NONE)
                return Round(bump("none|$vol|$volMax", BridgeState(rev, PlayState.NONE, vol = vol, volMax = volMax)), null, null)
            }
            val md = chosen.metadata
            val ps = chosen.playbackState
            val state = mapState(ps?.state)
            track(label(chosen.packageName), state)
            val title = md?.getString(MediaMetadata.METADATA_KEY_TITLE)
            val artist = md?.getString(MediaMetadata.METADATA_KEY_ARTIST)
            val album = md?.getString(MediaMetadata.METADATA_KEY_ALBUM)
            val dur = md?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.coerceAtLeast(0) ?: 0
            val rawPos = ps?.position?.takeIf { it >= 0 } ?: 0
            val updated = ps?.lastPositionUpdateTime ?: 0
            val speed = ps?.playbackSpeed ?: 0f
            val art = artFor(listOf(chosen.packageName, title, artist, album, dur).joinToString("|"), md, allowLoad)
            if (art.job != null) return Round(null, null, art.job)
            val artId = art.image?.id
            val signature =
                listOf(chosen.packageName, state, title, artist, dur, rawPos, updated, speed, vol, volMax, artId).joinToString("|")
            var pos = rawPos
            if (state == PlayState.PLAYING && updated > 0) {
                pos += ((SystemClock.elapsedRealtime() - updated) * speed).toLong()
            }
            if (dur > 0) pos = pos.coerceAtMost(dur)
            pos = pos.coerceAtLeast(0)
            val snapshot =
                bump(
                    signature,
                    BridgeState(
                        rev = rev,
                        state = state,
                        pkg = chosen.packageName,
                        title = title.orEmpty(),
                        artist = (artist ?: md?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)).orEmpty(),
                        album = album.orEmpty(),
                        pos = pos,
                        dur = dur,
                        vol = vol,
                        volMax = volMax,
                        artId = artId,
                    ),
                )
            Round(snapshot, art.image, null)
        }

    /**
     * The art of the current track, recomputed only when [trackKey] or the art source changes (so a state poll
     * costs no decoding). Only the started (service) instance reads art; the screen's read-only repo never does.
     * Runs under [lock] and does no I/O and no decoding: a missing picture comes back as a [ArtJob] that the
     * caller loads after releasing the lock. A content:// source is opened off the main thread only (callbacks
     * arrive there): until an HTTP thread has loaded it, the art counts as absent. A key that another thread
     * is loading right now is not loaded twice; its art shows up on a later poll.
     */
    private fun artFor(trackKey: String, md: MediaMetadata?, allowLoad: Boolean): ArtStep {
        if (!started) return ArtStep(null, null)
        val src = artLoader.source(md)
        val key = "$trackKey|${src?.key ?: "none"}"
        if (src == null) return ArtStep(artCache.lookup(key) { null }, null)
        if (artCache.has(key)) return ArtStep(artCache.current(), null)
        val mainThreadUri = src.bitmap == null && Looper.myLooper() == Looper.getMainLooper()
        if (mainThreadUri || !allowLoad) {
            artCache.retain(key)
            return ArtStep(null, null)
        }
        return if (artCache.claim(key)) ArtStep(null, ArtJob(key, src)) else ArtStep(null, null)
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
        if (tracker.resumed) main.postDelayed({ recheckAudio(session) }, Config.RESUME_AUDIO_RECHECK_MS)
    }

    /** One more "audio out" line a moment after a resume, so a resume without sound shows in the log. */
    private fun recheckAudio(session: String) {
        val line = synchronized(lock) {
            if (!started) return
            tracker.recheck(session, Config.RESUME_AUDIO_RECHECK_MS, audioManager?.isMusicActive)
        }
        line?.let { ActivityLog.shared.add(it) }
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

    private companion object {
        /** Art loads one refresh may do before it gives up and answers without a picture. */
        const val MAX_ART_ROUNDS = 3
    }
}
