package io.github.st34x.musicremote.helper

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Switch
import android.widget.TextView
import io.github.st34x.musicremote.helper.core.ServerPhase
import io.github.st34x.musicremote.helper.core.ServerStatus
import io.github.st34x.musicremote.helper.core.Tone
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Main screen (helper-v1 spec 2): header with the Diagnostics glyph, server card with the on/off switch, now
 * playing, pairing token, setup rows. Refreshes every second while resumed; the media read runs on a worker.
 */
class MainActivity : Activity() {
    private lateinit var tokens: TokenStore
    private lateinit var repo: MediaRepo
    private lateinit var switchView: Switch
    private lateinit var serverCard: View
    private lateinit var serverDot: View
    private lateinit var serverTitle: TextView
    private lateinit var serverSub: TextView
    private lateinit var tokenCard: TokenCard
    private lateinit var nowCard: NowPlayingCard
    private lateinit var accessRow: SetupRow
    private lateinit var batteryRow: SetupRow
    private lateinit var reader: MediaReader
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val ui = Handler(Looper.getMainLooper())
    private var updating = false
    private var mediaPending = false

    private val tick =
        object : Runnable {
            override fun run() {
                refresh()
                ui.postDelayed(this, REFRESH_MS)
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        Ui.applySystemInsets(findViewById(R.id.root))
        tokens = TokenStore(this)
        repo = MediaRepo(this) // read-only here: never started, so it registers no callbacks
        reader = MediaReader(repo)
        tokenCard = TokenCard(this, tokens)
        nowCard = NowPlayingCard(this)
        bindServerCard()
        bindSetupRows()
        findViewById<View>(R.id.open_diagnostics).setOnClickListener {
            startActivity(Intent(this, DiagnosticsActivity::class.java))
        }
    }

    private fun bindServerCard() {
        switchView = findViewById(R.id.server_switch)
        serverCard = findViewById(R.id.server_card)
        serverDot = findViewById(R.id.server_dot)
        serverTitle = findViewById(R.id.server_title)
        serverSub = findViewById(R.id.server_sub)
        switchView.thumbTintList = null // the thumb / track drawables carry the token colours themselves
        switchView.trackTintList = null
        switchView.setOnCheckedChangeListener { _, checked ->
            if (updating) return@setOnCheckedChangeListener
            Prefs.setEnabled(this, checked) // persisted: BootReceiver restarts the service only while this is on
            if (checked) {
                requestNotificationPermission()
                ServerProbe.startRequestedAt = SystemClock.elapsedRealtime()
                BridgeService.start(this, manual = true) // never throws; failures show on the server card
            } else {
                ServerProbe.startRequestedAt = 0L
                BridgeService.stop(this)
            }
            refresh()
            ui.postDelayed({ refresh() }, 400)
        }
        // The whole card is the toggle target and one accessibility node with the switch's role and state.
        serverCard.setOnClickListener { switchView.toggle() }
        serverCard.accessibilityDelegate =
            object : View.AccessibilityDelegate() {
                @Suppress("DEPRECATION") // setChecked(int) is API 36 only; minSdk is 33
                override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
                    super.onInitializeAccessibilityNodeInfo(host, info)
                    info.className = Switch::class.java.name
                    info.isCheckable = true
                    info.isChecked = switchView.isChecked
                }
            }
    }

    private fun bindSetupRows() {
        accessRow = SetupRow(findViewById(R.id.row_access), R.string.access_title, R.string.access_ok, R.string.access_missing)
        batteryRow = SetupRow(findViewById(R.id.row_battery), R.string.battery_title, R.string.battery_ok, R.string.battery_missing)
        accessRow.row.setOnClickListener { Ui.open(this, Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        batteryRow.row.setOnClickListener {
            val fallback =
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
            Ui.open(this, Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), fallback)
        }
    }

    override fun onResume() {
        super.onResume()
        // Second line of defence behind BootReceiver: the switch says on but nothing serves (killed by the
        // system, a restart the receiver missed): opening the app puts it back instead of leaving a switch that lies.
        if (Prefs.enabled(this) && !BridgeService.running) {
            ServerProbe.startRequestedAt = SystemClock.elapsedRealtime()
            BridgeService.start(this)
        }
        tokenCard.render()
        ui.post(tick)
    }

    override fun onPause() {
        ui.removeCallbacks(tick)
        super.onPause()
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    private fun refresh() {
        renderServer()
        accessRow.render(repo.hasAccess())
        batteryRow.render(getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName))
        requestMedia()
    }

    private fun renderServer() {
        val inputs = ServerProbe.inputs(this)
        val phase = ServerStatus.phase(inputs)
        updating = true
        switchView.isChecked = inputs.enabled
        updating = false
        serverDot.setBackgroundColor(getColor(toneColor(phase.dot)))
        val title =
            getString(
                when (phase) {
                    ServerPhase.RUNNING, ServerPhase.RUNNING_WARN -> R.string.server_running
                    ServerPhase.STARTING -> R.string.server_starting
                    ServerPhase.ERROR, ServerPhase.NO_ANSWER -> R.string.server_error
                    ServerPhase.OFF -> R.string.server_off
                },
            )
        val address = getString(R.string.server_address, Config.BIND_HOST, Config.PORT)
        val sub =
            when (phase) {
                ServerPhase.RUNNING, ServerPhase.STARTING -> address
                ServerPhase.RUNNING_WARN, ServerPhase.ERROR -> ServerProbe.detail(phase, inputs).orEmpty()
                ServerPhase.NO_ANSWER -> getString(R.string.server_no_response)
                ServerPhase.OFF -> getString(R.string.server_off_sub)
            }
        if (serverTitle.text.toString() != title) serverTitle.text = title // live region: announce changes only
        serverSub.text = sub
        serverSub.setTextColor(getColor(toneColor(phase.subtitle)))
        serverCard.contentDescription = getString(R.string.cd_server, getString(R.string.server_label), title, sub)
    }

    private fun requestMedia() {
        if (mediaPending) return
        mediaPending = true
        worker.execute {
            val snapshot = runCatching { reader.read() }.getOrNull()
            ui.post {
                mediaPending = false
                if (snapshot != null && !isDestroyed) nowCard.render(snapshot)
            }
        }
    }

    private fun requestNotificationPermission() {
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    private companion object {
        const val REFRESH_MS = 1000L

        fun toneColor(t: Tone): Int =
            when (t) {
                Tone.OK -> R.color.mr_ok
                Tone.WARN -> R.color.mr_warn
                Tone.MUTED -> R.color.mr_muted
                Tone.CRIT -> R.color.mr_crit
            }
    }
}

/** One setup row (helper-v1 spec 2.5): check + muted subtitle when granted, amber warning glyph and subtitle when not. */
class SetupRow(val row: View, private val title: Int, private val ok: Int, private val missing: Int) {
    private val icon: PixelIconView = row.findViewById(R.id.setup_icon)
    private val sub: TextView = row.findViewById(R.id.setup_sub)
    private var shown: Boolean? = null

    init {
        row.findViewById<TextView>(R.id.setup_title).setText(title)
        Ui.actAsButton(row)
    }

    fun render(granted: Boolean) {
        if (shown == granted) return
        shown = granted
        val ctx = row.context
        icon.setIconResource(if (granted) R.drawable.ic_mr_check else R.drawable.ic_mr_warning)
        icon.setIconTint(ctx.getColor(if (granted) R.color.mr_ok else R.color.mr_warn))
        sub.setText(if (granted) ok else missing)
        sub.setTextColor(ctx.getColor(if (granted) R.color.mr_muted else R.color.mr_warn))
        val subText = ctx.getString(if (granted) ok else missing).replaceFirstChar { it.lowercaseChar() }
        row.contentDescription = ctx.getString(R.string.cd_setup_row, ctx.getString(title), subText)
    }
}
