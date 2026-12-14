package io.github.st34x.musicremote.helper

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.util.AttributeSet
import android.view.View
import io.github.st34x.musicremote.helper.core.PixelGrid

/**
 * Draws one 16 x 16 pixel VectorDrawable (`ic_mr_*`) hard-edged: a whole number of device pixels per cell at a
 * whole-pixel offset, centred in the content box (helper-v1 spec 7.2). An ImageView would scale it to the exact
 * box and anti-alias the cell edges. Attributes: `android:src`, `android:tint` (colour or colour state list).
 */
class PixelIconView
    @JvmOverloads
    constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {
        private var icon: Drawable? = null
        private var tint: ColorStateList? = null

        init {
            val a = context.obtainStyledAttributes(attrs, R.styleable.PixelIconView)
            try {
                tint = a.getColorStateList(R.styleable.PixelIconView_android_tint)
                setIcon(a.getDrawable(R.styleable.PixelIconView_android_src))
            } finally {
                a.recycle()
            }
        }

        fun setIconResource(res: Int) = setIcon(context.getDrawable(res))

        fun setIconTint(color: Int) {
            tint = ColorStateList.valueOf(color)
            setIcon(icon)
        }

        private fun setIcon(d: Drawable?) {
            icon?.callback = null
            icon = d?.mutate()
            icon?.let {
                it.callback = this
                tint?.let { t -> it.setTintList(t) }
                if (it.isStateful) it.state = drawableState
            }
            invalidate()
        }

        override fun verifyDrawable(who: Drawable): Boolean = who === icon || super.verifyDrawable(who)

        override fun drawableStateChanged() {
            super.drawableStateChanged()
            val d = icon
            if (d != null && d.isStateful && d.setState(drawableState)) invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val d = icon ?: return
            val p = PixelGrid.place(width, height, paddingLeft, paddingTop, paddingRight, paddingBottom)
            d.setBounds(p[0], p[1], p[0] + p[2], p[1] + p[2])
            d.draw(canvas)
        }
    }
