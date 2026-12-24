package com.planesandscores.app

import android.service.dreams.DreamService
import android.view.WindowManager

/**
 * The screensaver. Shows the board full screen, not interactive, with proper WebView cleanup
 * when the dream stops or the service detaches, and a slow pixel shift to ease burn-in.
 */
class BoardDreamService : DreamService() {
    private var board: BoardView? = null
    private var shift: BurnInShift? = null
    private lateinit var store: SettingsStore

    override fun onCreate() {
        super.onCreate()
        store = SettingsStore(this)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        setInteractive(false)
        setFullscreen(true)
        setScreenBright(true)
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val view = BoardView(this) { store.boardSettingsJson() }
        board = view
        setContentView(view.webView)
        shift = BurnInShift(view.webView)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        board?.load(BoardHost.pageUrl())
        shift?.start()
    }

    override fun onDreamingStopped() {
        super.onDreamingStopped()
        shift?.stop()
        board?.stop()
    }

    override fun onDetachedFromWindow() {
        shift?.stop()
        shift = null
        board?.destroy()
        board = null
        super.onDetachedFromWindow()
    }
}
