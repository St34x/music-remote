package io.github.st34x.musicremote.helper.core

/**
 * What the phone's audio output looks like at one moment, as display strings (the Android layer
 * names the constants). Used to find why sound can vanish while the track time keeps running:
 * audio mode (a call / VoIP mode reroutes media), communication device, Bluetooth SCO, the music
 * stream's volume and mute, Bluetooth outputs, and the active players with their usage and device.
 */
data class AudioSnapshot(
    val mode: String,
    val commDevice: String,
    val scoOn: Boolean,
    val musicVolume: Int,
    val musicMax: Int,
    val musicMuted: Boolean,
    /** Connected Bluetooth / LE audio outputs, e.g. "BLUETOOTH_A2DP 'Buds'". */
    val btOutputs: List<String>,
    /** Active players, e.g. "MEDIA active -> BLUETOOTH_A2DP 'Buds'". */
    val players: List<String>,
)

/** Turns successive [AudioSnapshot]s into log lines, one per field that changed (nothing when equal). */
class AudioChangeTracker {
    private var last: AudioSnapshot? = null

    fun observe(now: AudioSnapshot): List<String> {
        val before = last
        last = now
        if (before == null) return listOf("audio: ${full(now)}")
        val out = mutableListOf<String>()
        if (before.mode != now.mode) out += "audio mode ${before.mode} -> ${now.mode}"
        if (before.commDevice != now.commDevice) out += "comm device ${before.commDevice} -> ${now.commDevice}"
        if (before.scoOn != now.scoOn) out += "bt sco ${onOff(before.scoOn)} -> ${onOff(now.scoOn)}"
        if (before.musicVolume != now.musicVolume || before.musicMax != now.musicMax) {
            out += "music volume ${before.musicVolume}/${before.musicMax} -> ${now.musicVolume}/${now.musicMax}"
        }
        if (before.musicMuted != now.musicMuted) out += "music muted ${yesNo(before.musicMuted)} -> ${yesNo(now.musicMuted)}"
        if (before.btOutputs != now.btOutputs) out += "bt outputs: ${list(now.btOutputs)}"
        if (before.players != now.players) out += "players: ${list(now.players)}"
        return out
    }

    private fun full(s: AudioSnapshot): String =
        "mode ${s.mode}, comm ${s.commDevice}, sco ${onOff(s.scoOn)}, music ${s.musicVolume}/${s.musicMax}" +
            "${if (s.musicMuted) " muted" else ""}, bt ${list(s.btOutputs)}, players ${list(s.players)}"

    private fun onOff(b: Boolean) = if (b) "on" else "off"

    private fun yesNo(b: Boolean) = if (b) "yes" else "no"

    private fun list(items: List<String>) = if (items.isEmpty()) "none" else items.joinToString("; ")
}
