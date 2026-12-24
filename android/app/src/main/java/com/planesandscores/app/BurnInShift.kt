package com.planesandscores.app

import android.os.Handler
import android.os.Looper
import android.view.View

/**
 * Mild burn-in relief for a bright cream page on an OLED phone: every minute and a half the
 * board is nudged a few pixels along a slow loop, with a tiny overscale so no edge shows.
 */
class BurnInShift(private val view: View) {
    private val handler = Handler(Looper.getMainLooper())
    private val offsets = arrayOf(
        0 to 0,
        3 to 2,
        5 to 4,
        4 to 6,
        2 to 5,
        0 to 3,
        -2 to 1,
        -3 to -2,
        -2 to -4,
        0 to -3,
        2 to -1,
        3 to 1,
    )
    private var index = 0

    private val step = object : Runnable {
        override fun run() {
            apply()
            handler.postDelayed(this, INTERVAL_MS)
        }
    }

    fun start() {
        view.scaleX = 1.02f
        view.scaleY = 1.02f
        handler.removeCallbacks(step)
        apply()
        handler.postDelayed(step, INTERVAL_MS)
    }

    fun stop() {
        handler.removeCallbacks(step)
        view.translationX = 0f
        view.translationY = 0f
    }

    private fun apply() {
        val density = view.resources.displayMetrics.density
        val offset = offsets[index % offsets.size]
        view.translationX = offset.first * density
        view.translationY = offset.second * density
        index++
    }

    private companion object {
        const val INTERVAL_MS = 90_000L
    }
}
