package io.github.st34x.musicremote.helper

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import io.github.st34x.musicremote.helper.core.ActivityLog
import io.github.st34x.musicremote.helper.core.DiagnosticsReport
import io.github.st34x.musicremote.helper.core.ServerStatus

/**
 * Diagnostics sub-page (helper-v1 spec 3): Copy log, the status report card, the activity log and the audio-route
 * log (moved here from the main screen). Refreshes every second while resumed; system back and the header back
 * both finish it.
 */
class DiagnosticsActivity : Activity() {
    private lateinit var repo: MediaRepo
    private lateinit var statusText: TextView
    private lateinit var activityList: LinearLayout
    private lateinit var audioList: LinearLayout
    private lateinit var audioHead: View
    private lateinit var copied: CopiedFeedback
    private val ui = Handler(Looper.getMainLooper())
    private var status: List<String> = emptyList()
    private var shownActivity: List<String>? = null
    private var shownAudio: List<String>? = null

    private val tick =
        object : Runnable {
            override fun run() {
                refresh()
                ui.postDelayed(this, REFRESH_MS)
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_diagnostics)
        Ui.applySystemInsets(findViewById(R.id.root))
        repo = MediaRepo(this) // read-only: never started
        statusText = findViewById(R.id.status_text)
        activityList = findViewById(R.id.activity_list)
        audioList = findViewById(R.id.audio_list)
        audioHead = findViewById(R.id.audio_head)
        head(findViewById(R.id.status_head), R.string.status_label, R.string.now)
        head(findViewById(R.id.activity_head), R.string.activity_label, R.string.newest_first)
        head(audioHead, R.string.audio_route_label, R.string.last_20)
        findViewById<View>(R.id.back).setOnClickListener { finish() }
        val copyLog: View = findViewById(R.id.copy_log)
        copied = CopiedFeedback(copyLog, findViewById(R.id.copy_log_icon), findViewById(R.id.copy_log_label), R.drawable.ic_mr_copy, R.string.copy_log)
        copyLog.setOnClickListener { copyLog() }
        Ui.actAsButton(copyLog)
    }

    private fun head(row: View, title: Int, caption: Int) {
        row.findViewById<TextView>(R.id.section_title).setText(title)
        row.findViewById<TextView>(R.id.section_caption).setText(caption)
    }

    override fun onResume() {
        super.onResume()
        ui.post(tick)
    }

    override fun onPause() {
        ui.removeCallbacks(tick)
        super.onPause()
    }

    private fun refresh() {
        status = DiagnosticsReport.statusLines(facts())
        val text = status.joinToString("\n")
        if (statusText.text.toString() != text) statusText.text = text // keeps a selection alive between ticks
        val activity = ActivityLog.shared.lines()
        if (activity != shownActivity) {
            shownActivity = activity
            fill(activityList, activity, emptyText = true)
        }
        val audio = ActivityLog.audio.lines()
        if (audio != shownAudio) {
            shownAudio = audio
            fill(audioList, audio, emptyText = false)
            val vis = if (audio.isEmpty()) View.GONE else View.VISIBLE
            audioHead.visibility = vis
            audioList.visibility = vis
        }
    }

    private fun facts(): DiagnosticsReport.Facts {
        val inputs = ServerProbe.inputs(this)
        val phase = ServerStatus.phase(inputs)
        val info = packageManager.getPackageInfo(packageName, 0)
        return DiagnosticsReport.Facts(
            version = "${info.versionName} (${info.longVersionCode})",
            android = Build.VERSION.RELEASE,
            address = ServerProbe.address(),
            phase = phase,
            serverDetail = ServerProbe.detail(phase, inputs),
            access = repo.hasAccess(),
            batteryUnrestricted = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName),
            state = repo.state(),
        )
    }

    /** One row per log line (time | text), hairlines between rows; "Nothing yet" for an empty activity log. */
    private fun fill(list: LinearLayout, lines: List<String>, emptyText: Boolean) {
        list.removeAllViews()
        if (lines.isEmpty() && emptyText) {
            val row = layoutInflater.inflate(R.layout.item_log_row, list, false)
            row.findViewById<TextView>(R.id.log_text).apply {
                setText(R.string.nothing_yet)
                setTextColor(getColor(R.color.mr_muted))
            }
            list.addView(row)
            return
        }
        lines.forEachIndexed { i, line ->
            if (i > 0) list.addView(divider())
            val (time, text) = DiagnosticsReport.split(line)
            val row = layoutInflater.inflate(R.layout.item_log_row, list, false)
            row.findViewById<TextView>(R.id.log_time).text = time
            row.findViewById<TextView>(R.id.log_text).text = text
            list.addView(row)
        }
    }

    private fun divider(): View =
        View(this).apply {
            setBackgroundColor(getColor(R.color.mr_outline_variant))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            layoutParams =
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, resources.getDimensionPixelSize(R.dimen.mr_hairline)).apply {
                    marginStart = resources.getDimensionPixelSize(R.dimen.mr_log_text_start)
                }
        }

    private fun copyLog() {
        refresh()
        val text =
            DiagnosticsReport.copyText(
                status,
                listOf(
                    getString(R.string.copy_log_activity) to ActivityLog.shared.lines(),
                    getString(R.string.audio_route_label) to ActivityLog.audio.lines(),
                ),
            )
        Ui.copy(this, "log", text, sensitive = false) // never contains the token
        copied.fire(R.string.log_copied)
    }

    private companion object {
        const val REFRESH_MS = 1000L
    }
}
