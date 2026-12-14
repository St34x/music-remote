package io.github.st34x.musicremote.helper

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.PersistableBundle
import android.os.SystemClock
import android.view.View
import android.view.WindowInsets
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.TextView
import io.github.st34x.musicremote.helper.core.TimedFlag
import io.github.st34x.musicremote.helper.core.TokenMask

/** Small view helpers shared by the main screen and Diagnostics (no AndroidX in this app). */
object Ui {
    // targetSdk 36 draws edge-to-edge: without this the first views sit under the status bar (and under a camera
    // cutout or the navigation bar). The content keeps its own padding.
    fun applySystemInsets(root: View) {
        val types = WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
        root.setOnApplyWindowInsetsListener { v, insets ->
            val bars = insets.getInsets(types)
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        root.requestApplyInsets()
    }

    /** Screen readers call a clickable LinearLayout / TextView a button. */
    fun actAsButton(view: View) {
        view.accessibilityDelegate =
            object : View.AccessibilityDelegate() {
                override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
                    super.onInitializeAccessibilityNodeInfo(host, info)
                    info.className = Button::class.java.name
                }
            }
    }

    /** Puts [text] on the clipboard; [sensitive] marks it so the system hides it in the clipboard preview. */
    fun copy(context: Context, label: String, text: String, sensitive: Boolean) {
        val clip = ClipData.newPlainText(label, text)
        if (sensitive) {
            clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        }
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    fun open(activity: Activity, intent: Intent, fallback: Intent? = null) {
        try {
            activity.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            if (fallback != null) {
                try {
                    activity.startActivity(fallback)
                } catch (e2: ActivityNotFoundException) {
                    // no settings screen available on this device
                }
            }
        }
    }

    @Suppress("DEPRECATION") // announceForAccessibility is what the spec asks for (polite, one-off)
    fun announce(view: View, text: CharSequence) = view.announceForAccessibility(text)
}

/**
 * The "Copied" state of a copy button (helper-v1 spec 2.4 and 3): check glyph + "Copied" for 2 s, then back to the
 * button's own glyph and label. No Toast.
 */
class CopiedFeedback(
    private val button: View,
    private val icon: PixelIconView,
    private val label: TextView,
    private val idleIcon: Int,
    private val idleText: Int,
) {
    private val flag = TimedFlag(TokenMask.COPIED_MS)
    private val reset = Runnable { show(false) }

    fun fire(announcement: Int) {
        val now = SystemClock.uptimeMillis()
        flag.trigger(now)
        show(true)
        Ui.announce(button, button.context.getString(announcement))
        button.removeCallbacks(reset)
        button.postDelayed(reset, flag.remainingMs(now))
    }

    private fun show(copied: Boolean) {
        icon.setIconResource(if (copied) R.drawable.ic_mr_check else idleIcon)
        label.setText(if (copied) R.string.copied else idleText)
    }
}
