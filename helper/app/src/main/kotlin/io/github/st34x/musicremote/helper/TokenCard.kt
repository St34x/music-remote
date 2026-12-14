package io.github.st34x.musicremote.helper

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Typeface
import android.graphics.drawable.InsetDrawable
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import io.github.st34x.musicremote.helper.core.TimedFlag
import io.github.st34x.musicremote.helper.core.TokenMask

/**
 * The pairing card (helper-v1 spec 2.4): token masked as 20 bullets, "Show" for 10 s, Copy with a 2 s "Copied"
 * state (clip marked sensitive), New token behind a confirm dialog.
 */
class TokenCard(private val activity: Activity, private val tokens: TokenStore) {
    private val value: TextView = activity.findViewById(R.id.token_value)
    private val show: TextView = activity.findViewById(R.id.token_show)
    private val copy: View = activity.findViewById(R.id.copy)
    private val reveal = TimedFlag(TokenMask.SHOW_MS)
    private val maskAgain = Runnable { render() }
    private val copied =
        CopiedFeedback(copy, activity.findViewById(R.id.copy_icon), activity.findViewById(R.id.copy_label), R.drawable.ic_mr_copy, R.string.copy)

    init {
        val newToken: View = activity.findViewById(R.id.new_token)
        show.setOnClickListener { toggleShow() }
        copy.setOnClickListener {
            Ui.copy(activity, "token", tokens.get(), sensitive = true)
            copied.fire(R.string.token_copied)
        }
        newToken.setOnClickListener { confirmNewToken() }
        listOf(show, copy, newToken).forEach { Ui.actAsButton(it) }
    }

    fun render() {
        val shown = reveal.isOn(SystemClock.uptimeMillis())
        value.text = TokenMask.display(tokens.get(), shown)
        value.typeface = if (shown) Typeface.MONOSPACE else Typeface.SANS_SERIF
        value.setTextIsSelectable(shown)
        show.setText(if (shown) R.string.hide else R.string.show)
        show.contentDescription = activity.getString(if (shown) R.string.cd_hide_token else R.string.cd_show_token)
    }

    private fun toggleShow() {
        val now = SystemClock.uptimeMillis()
        show.removeCallbacks(maskAgain)
        if (reveal.isOn(now)) {
            reveal.clear()
        } else {
            reveal.trigger(now)
            show.postDelayed(maskAgain, reveal.remainingMs(now))
        }
        render()
    }

    private fun confirmNewToken() {
        val view = activity.layoutInflater.inflate(R.layout.dialog_new_token, null)
        val dialog = AlertDialog.Builder(activity).setView(view).create()
        view.findViewById<View>(R.id.dialog_cancel).setOnClickListener { dialog.dismiss() }
        view.findViewById<View>(R.id.dialog_confirm).setOnClickListener {
            tokens.regenerate()
            render()
            dialog.dismiss()
        }
        dialog.setCanceledOnTouchOutside(true)
        dialog.show()
        dialog.window?.let { w ->
            val inset = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, DIALOG_INSET_DP, activity.resources.displayMetrics).toInt()
            w.setBackgroundDrawable(InsetDrawable(activity.getDrawable(R.drawable.bg_card), inset, 0, inset, 0))
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            w.setDimAmount(activity.resources.getFloat(R.dimen.mr_dim))
        }
    }

    private companion object {
        const val DIALOG_INSET_DP = 24f
    }
}
