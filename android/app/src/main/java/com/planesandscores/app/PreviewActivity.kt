package com.planesandscores.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager

/** Full-screen preview of the board, opened from the settings screen. */
class PreviewActivity : Activity() {
    private var board: BoardView? = null
    private lateinit var store: SettingsStore

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = SettingsStore(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val view = BoardView(this) { store.boardSettingsJson() }
        board = view
        setContentView(view.webView)
        hideSystemBars() // needs the content view to exist
        view.load(BoardHost.pageUrl(intent.getStringExtra(EXTRA_DEMO)))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        board?.load(BoardHost.pageUrl(intent.getStringExtra(EXTRA_DEMO)))
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        board?.resume()
        board?.pushSettings()
    }

    override fun onStop() {
        board?.stop()
        super.onStop()
    }

    override fun onDestroy() {
        board?.destroy()
        board = null
        super.onDestroy()
    }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                )
        }
    }

    companion object {
        const val EXTRA_DEMO = "demo"

        fun intent(context: Context, demo: String? = null): Intent =
            Intent(context, PreviewActivity::class.java).apply {
                if (!demo.isNullOrBlank()) putExtra(EXTRA_DEMO, demo)
            }
    }
}
