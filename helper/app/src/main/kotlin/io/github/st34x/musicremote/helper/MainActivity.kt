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
import android.provider.Settings
import android.widget.Button
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import io.github.st34x.musicremote.helper.core.PlayState

class MainActivity : Activity() {
    private lateinit var tokens: TokenStore
    private lateinit var repo: MediaRepo
    private lateinit var switchView: Switch
    private lateinit var tokenView: TextView
    private lateinit var statusView: TextView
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
        tokens = TokenStore(this)
        repo = MediaRepo(this) // read-only here: never started, so it registers no callbacks

        switchView = findViewById(R.id.switch_bridge)
        tokenView = findViewById(R.id.token)
        statusView = findViewById(R.id.status)

        switchView.setOnCheckedChangeListener { _, checked ->
            if (updating) return@setOnCheckedChangeListener
            if (checked) {
                requestNotificationPermission()
                BridgeService.start(this)
            } else {
                BridgeService.stop(this)
            }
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

    override fun onResume() {
        super.onResume()
        ui.post(tick)
    }

    override fun onPause() {
        ui.removeCallbacks(tick)
        super.onPause()
    }

    private fun refresh() {
        updating = true
        switchView.isChecked = BridgeService.running
        updating = false
        tokenView.text = tokens.get()

        val access = if (repo.hasAccess()) R.string.status_access_yes else R.string.status_access_no
        val err = BridgeService.error
        val server =
            when {
                BridgeService.running -> getString(R.string.status_server_running, Config.PORT)
                err != null -> getString(R.string.status_server_error, err)
                else -> getString(R.string.status_server_stopped)
            }
        val st = repo.state()
        val now =
            if (st.state == PlayState.NONE || st.state == PlayState.NO_ACCESS || st.title.isEmpty()) {
                getString(R.string.status_now_nothing)
            } else {
                getString(R.string.status_now_track, st.title, st.artist.ifEmpty { "?" }, st.state)
            }
        statusView.text = listOf(getString(access), server, now).joinToString("\n")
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
    }
}
