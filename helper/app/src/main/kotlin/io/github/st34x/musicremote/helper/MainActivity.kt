package io.github.st34x.musicremote.helper

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.os.SystemClock
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import io.github.st34x.musicremote.helper.core.ActivityLog
import io.github.st34x.musicremote.helper.core.PlayState

class MainActivity : Activity() {
    private lateinit var tokens: TokenStore
    private lateinit var repo: MediaRepo
    private lateinit var switchView: Switch
    private lateinit var tokenView: TextView
    private lateinit var statusView: TextView
    private lateinit var serverView: TextView
    private lateinit var activityView: TextView
    private var defaultTextColor = 0
    private var startRequestedAt = 0L
    private val ui = Handler(Looper.getMainLooper())
    private var updating = false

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
        applySystemInsets(findViewById(R.id.root))
        tokens = TokenStore(this)
        repo = MediaRepo(this) // read-only here: never started, so it registers no callbacks

        switchView = findViewById(R.id.switch_bridge)
        tokenView = findViewById(R.id.token)
        statusView = findViewById(R.id.status)
        serverView = findViewById(R.id.server_state)
        activityView = findViewById(R.id.activity_log)
        defaultTextColor = serverView.currentTextColor

        switchView.setOnCheckedChangeListener { _, checked ->
            if (updating) return@setOnCheckedChangeListener
            Prefs.setEnabled(this, checked) // persisted: BootReceiver restarts the service only while this is on
            if (checked) {
                requestNotificationPermission()
                startRequestedAt = SystemClock.elapsedRealtime()
                BridgeService.start(this, manual = true) // never throws; failures show in the server line
            } else {
                startRequestedAt = 0L
                BridgeService.stop(this)
            }
            refresh()
            ui.postDelayed({ refresh() }, 400)
        }
        findViewById<Button>(R.id.copy).setOnClickListener { copyToken() }
        findViewById<Button>(R.id.new_token).setOnClickListener {
            tokens.regenerate()
            refresh()
        }
        findViewById<Button>(R.id.open_access).setOnClickListener {
            open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }
        findViewById<Button>(R.id.open_battery).setOnClickListener {
            val fallback =
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
            open(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS), fallback)
        }
    }

    // targetSdk 36 draws edge-to-edge: without this the first views sit under the status bar / title bar
    // (and under a camera cutout or the navigation bar). The content keeps its own 16dp padding.
    private fun applySystemInsets(root: View) {
        val types = WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
        root.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(types)
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        root.requestApplyInsets()
    }

    override fun onResume() {
        super.onResume()
        // Second line of defence behind BootReceiver: the switch says on but nothing serves (killed by the
        // system, a restart the receiver missed): opening the app puts it back instead of leaving a switch that lies.
        if (Prefs.enabled(this) && !BridgeService.running) {
            startRequestedAt = SystemClock.elapsedRealtime()
            BridgeService.start(this)
        }
        ui.post(tick)
    }

    override fun onPause() {
        ui.removeCallbacks(tick)
        super.onPause()
    }

    private fun refresh() {
        val running = BridgeService.running
        val enabled = Prefs.enabled(this)
        val err = if (running) null else BridgeService.error ?: Prefs.lastError(this)
        val waiting = SystemClock.elapsedRealtime() - startRequestedAt
        updating = true
        switchView.isChecked = enabled
        updating = false
        tokenView.text = tokens.get()

        val access = if (repo.hasAccess()) R.string.status_access_yes else R.string.status_access_no
        val server =
            when {
                running -> getString(R.string.status_server_running, Config.BIND_HOST, Config.PORT)
                err != null -> getString(R.string.status_server_error, err)
                enabled && startRequestedAt != 0L && waiting < START_WAIT_MS -> getString(R.string.status_server_starting)
                enabled -> getString(R.string.status_server_error, getString(R.string.status_no_response))
                else -> getString(R.string.status_server_stopped)
            }
        serverView.text = server
        serverView.setTextColor(
            when {
                running -> COLOR_OK
                server == getString(R.string.status_server_stopped) || server == getString(R.string.status_server_starting) ->
                    defaultTextColor
                else -> COLOR_ERROR
            },
        )
        val warn = BridgeService.warning?.let { "\n" + getString(R.string.status_warning, it) }.orEmpty()
        val st = repo.state()
        val now =
            if (st.state == PlayState.NONE || st.state == PlayState.NO_ACCESS || st.title.isEmpty()) {
                getString(R.string.status_now_nothing)
            } else {
                getString(R.string.status_now_track, st.title, st.artist.ifEmpty { "?" }, st.state)
            }
        val audio =
            when (repo.audioOutActive()) {
                true -> getString(R.string.status_audio_on)
                false -> getString(R.string.status_audio_off)
                null -> null
            }
        statusView.text = listOfNotNull(getString(access), now, audio).joinToString("\n") + warn
        val log = ActivityLog.shared.lines()
        activityView.text =
            ActivityLog.screenText(log, ActivityLog.audio.lines(), getString(R.string.activity_empty), getString(R.string.activity_audio_header))
    }

    private fun copyToken() {
        val clip = ClipData.newPlainText("token", tokens.get())
        clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
        Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
    }

    private fun requestNotificationPermission() {
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    private fun open(intent: Intent, fallback: Intent? = null) {
        try {
            startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            if (fallback != null) {
                try {
                    startActivity(fallback)
                } catch (e2: ActivityNotFoundException) {
                    // no settings screen available on this device
                }
            }
        }
    }

    private companion object {
        const val REFRESH_MS = 1000L
        const val START_WAIT_MS = 8000L
        const val COLOR_OK = 0xFF1B7F3B.toInt()
        const val COLOR_ERROR = 0xFFC62828.toInt()
    }
}
