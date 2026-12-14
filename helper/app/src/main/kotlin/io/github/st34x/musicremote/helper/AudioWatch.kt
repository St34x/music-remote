package io.github.st34x.musicremote.helper

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.os.Handler
import android.os.Looper
import io.github.st34x.musicremote.helper.core.ActivityLog
import io.github.st34x.musicremote.helper.core.AudioChangeTracker
import io.github.st34x.musicremote.helper.core.AudioSnapshot
import io.github.st34x.musicremote.helper.core.OutputDeviceTracker

/**
 * Read-only watch of the phone's audio routing for the activity log: it only reads and listens,
 * never changes mode, focus, route or volume. Logs changes only (each line timed by [ActivityLog]):
 * audio mode, communication device, Bluetooth SCO, music stream volume and mute, Bluetooth / LE
 * outputs (plus every output device added or removed; inputs are ignored and the devices already
 * present at start are one "outputs now" line), and the players Android reports with their usage
 * and output device. A player's own state (started/paused) is not in the public API, so it is not
 * logged. Volume and mute have no listener: they are sampled every [Config.AUDIO_SAMPLE_MS].
 */
class AudioWatch(context: Context, private val log: ActivityLog) {
    private val audio: AudioManager? = context.applicationContext.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val executor = java.util.concurrent.Executor { main.post(it) }
    private val tracker = AudioChangeTracker()
    private val outputTracker = OutputDeviceTracker()
    private var running = false

    private val sampler =
        object : Runnable {
            override fun run() {
                if (!running) return
                sample()
                main.postDelayed(this, Config.AUDIO_SAMPLE_MS)
            }
        }

    private val devices =
        object : AudioDeviceCallback() {
            // The device lists passed in are ignored: Android replays every present device as "added" on
            // registration, and inputs would be noise. The output list is re-read and diffed instead.
            override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = refreshOutputs()

            override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = refreshOutputs()
        }

    private val playback =
        object : AudioManager.AudioPlaybackCallback() {
            override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>) = sample()
        }

    private val modeListener = AudioManager.OnModeChangedListener { sample() }
    private val commListener = AudioManager.OnCommunicationDeviceChangedListener { sample() }

    fun start() {
        val am = audio ?: return log.add("audio watch: no AudioManager")
        if (running) return
        running = true
        refreshOutputs()
        runCatching { am.registerAudioDeviceCallback(devices, main) }
        runCatching { am.registerAudioPlaybackCallback(playback, main) }
        runCatching { am.addOnModeChangedListener(executor, modeListener) }
        runCatching { am.addOnCommunicationDeviceChangedListener(executor, commListener) }
        main.post(sampler)
    }

    fun stop() {
        val am = audio ?: return
        if (!running) return
        running = false
        main.removeCallbacks(sampler)
        runCatching { am.unregisterAudioDeviceCallback(devices) }
        runCatching { am.unregisterAudioPlaybackCallback(playback) }
        runCatching { am.removeOnModeChangedListener(modeListener) }
        runCatching { am.removeOnCommunicationDeviceChangedListener(commListener) }
    }

    private fun outputs(am: AudioManager): List<String> =
        am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { it.isSink }.map { name(it) }

    private fun refreshOutputs() {
        val am = audio ?: return
        if (!running) return
        val now = runCatching { outputs(am) }.getOrElse { return log.add("audio watch failed: ${it.javaClass.simpleName}") }
        outputTracker.observe(now).forEach { log.add(it) }
        sample()
    }

    private fun sample() {
        val am = audio ?: return
        if (!running) return
        val snapshot = runCatching { snapshot(am) }.getOrElse { return log.add("audio watch failed: ${it.javaClass.simpleName}") }
        tracker.observe(snapshot).forEach { log.add(it) }
    }

    @Suppress("DEPRECATION") // isBluetoothScoOn: still the only public read of the SCO link state
    private fun snapshot(am: AudioManager): AudioSnapshot =
        AudioSnapshot(
            mode = modeName(am.mode),
            commDevice = am.communicationDevice?.let { name(it) } ?: "-",
            scoOn = am.isBluetoothScoOn,
            musicVolume = am.getStreamVolume(AudioManager.STREAM_MUSIC),
            musicMax = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC),
            musicMuted = am.isStreamMute(AudioManager.STREAM_MUSIC),
            btOutputs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { it.isSink && it.type in BT_TYPES }.map { name(it) }.sorted(),
            players = am.activePlaybackConfigurations.map { player(it) }.sorted(),
        )

    private fun player(c: AudioPlaybackConfiguration): String {
        val device = c.audioDeviceInfo?.let { name(it) } ?: "device ?"
        return "${usageName(c.audioAttributes.usage)} -> $device"
    }

    private fun name(d: AudioDeviceInfo): String = "${typeName(d.type)} '${ActivityLog.clean(d.productName?.toString().orEmpty(), 24)}'"

    private companion object {
        val BT_TYPES =
            setOf(
                AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                AudioDeviceInfo.TYPE_BLE_HEADSET,
                AudioDeviceInfo.TYPE_BLE_SPEAKER,
                AudioDeviceInfo.TYPE_BLE_BROADCAST,
                AudioDeviceInfo.TYPE_HEARING_AID,
            )

        fun modeName(mode: Int): String =
            when (mode) {
                AudioManager.MODE_NORMAL -> "NORMAL"
                AudioManager.MODE_RINGTONE -> "RINGTONE"
                AudioManager.MODE_IN_CALL -> "IN_CALL"
                AudioManager.MODE_IN_COMMUNICATION -> "IN_COMMUNICATION"
                AudioManager.MODE_CALL_SCREENING -> "CALL_SCREENING"
                AudioManager.MODE_CALL_REDIRECT -> "CALL_REDIRECT"
                AudioManager.MODE_COMMUNICATION_REDIRECT -> "COMMUNICATION_REDIRECT"
                else -> "mode $mode"
            }

        fun typeName(type: Int): String =
            when (type) {
                AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "SPEAKER"
                AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "EARPIECE"
                AudioDeviceInfo.TYPE_WIRED_HEADSET -> "WIRED_HEADSET"
                AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "WIRED_HEADPHONES"
                AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "BLUETOOTH_A2DP"
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "BLUETOOTH_SCO"
                AudioDeviceInfo.TYPE_BLE_HEADSET -> "BLE_HEADSET"
                AudioDeviceInfo.TYPE_BLE_SPEAKER -> "BLE_SPEAKER"
                AudioDeviceInfo.TYPE_BLE_BROADCAST -> "BLE_BROADCAST"
                AudioDeviceInfo.TYPE_HEARING_AID -> "HEARING_AID"
                AudioDeviceInfo.TYPE_USB_HEADSET -> "USB_HEADSET"
                AudioDeviceInfo.TYPE_USB_DEVICE -> "USB_DEVICE"
                AudioDeviceInfo.TYPE_TELEPHONY -> "TELEPHONY"
                AudioDeviceInfo.TYPE_REMOTE_SUBMIX -> "REMOTE_SUBMIX"
                else -> "type $type"
            }

        fun usageName(usage: Int): String =
            when (usage) {
                AudioAttributes.USAGE_MEDIA -> "MEDIA"
                AudioAttributes.USAGE_GAME -> "GAME"
                AudioAttributes.USAGE_VOICE_COMMUNICATION -> "VOICE_COMMUNICATION"
                AudioAttributes.USAGE_VOICE_COMMUNICATION_SIGNALLING -> "VOICE_SIGNALLING"
                AudioAttributes.USAGE_ASSISTANT -> "ASSISTANT"
                AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE -> "NAVIGATION"
                AudioAttributes.USAGE_ASSISTANCE_SONIFICATION -> "SONIFICATION"
                AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY -> "ACCESSIBILITY"
                AudioAttributes.USAGE_NOTIFICATION -> "NOTIFICATION"
                AudioAttributes.USAGE_NOTIFICATION_RINGTONE -> "RINGTONE"
                AudioAttributes.USAGE_ALARM -> "ALARM"
                AudioAttributes.USAGE_UNKNOWN -> "UNKNOWN"
                else -> "usage $usage"
            }
    }
}
