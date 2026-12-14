package io.github.st34x.musicremote.helper.core

/**
 * Where a 16 x 16 pixel icon goes inside a view so it stays hard-edged (helper-v1 spec 7.2, the plugin's
 * `cellPx` rule): a whole number of device pixels per cell, at a whole-pixel offset, centred in the content box.
 */
object PixelGrid {
    const val CELLS = 16

    /** Left, top and side (px) of the icon for a view of [width] x [height] px with the given padding. */
    fun place(width: Int, height: Int, padLeft: Int, padTop: Int, padRight: Int, padBottom: Int): IntArray {
        val innerW = width - padLeft - padRight
        val innerH = height - padTop - padBottom
        val cell = maxOf(1, minOf(innerW, innerH) / CELLS)
        val side = CELLS * cell
        return intArrayOf(padLeft + (innerW - side) / 2, padTop + (innerH - side) / 2, side)
    }
}
