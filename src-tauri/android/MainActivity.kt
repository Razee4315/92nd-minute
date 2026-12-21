package app.minute92.game

import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.Locale
import kotlin.math.ceil

/**
 * Native Android lifecycle host for 92nd Minute.
 *
 * Responsibilities:
 * 1. Edge-to-edge immersive display under cutouts and transient system bars
 *    (manifest owns sensorLandscape orientation).
 * 2. Safe-area propagation: forwards unmodified WindowInsets to Chromium for
 *    CSS env(safe-area-inset-*) and mirrors cutout/bar CSS pixel insets onto
 *    :root (--safe-top/right/bottom/left) for older Android WebViews.
 * 3. Pause/resume lifecycle: dispatches CustomEvent('minute-pause') before
 *    Wry pauses the WebView, halts runaway background audio and timers, and
 *    never auto-resumes gameplay on return.
 * 4. Keeps the screen awake while actively focused in foreground (no permissions).
 * 5. Hardware Back routed to window.minuteBack?.() with re-entrancy guards and
 *    native root fallback when the return value is not true. A busy page keeps the
 *    request; a second Back after the timeout leaves the app.
 * 6. WebView renderer-gone recovery via recreate() with a 60s crash-loop guard.
 * 7. Minimal, hardened offline game WebView (no extra JS bridges or permissions).
 */
class MainActivity : TauriActivity() {
  /** Keep Wry's default WebView-history Back handler disabled; backCallback owns Back. */
  override val handleBackNavigation: Boolean = false

  private val main = Handler(Looper.getMainLooper())
  private var webView: WebView? = null
  private var started = false
  private var hasStartedOnce = false
  private var resumed = false
  private var destroyed = false
  private var rendererDead = false
  private var pendingRecreate = false

  private var backPending = false
  private var backStalled = false
  private var backRequestId = 0

  private var thermalListener: Any? = null
  private var lastThermalStatus: Int = -1

  private data class SafeInsets(val top: Int, val right: Int, val bottom: Int, val left: Int)
  private var lastSafeInsets = SafeInsets(0, 0, 0, 0)

  private val debuggable: Boolean by lazy {
    (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
  }

  private val rehideBars = Runnable {
    if (!destroyed && resumed && hasWindowFocus()) {
      val insets = ViewCompat.getRootWindowInsets(window.decorView)
      if (insets != null && barsNeedHiding(insets)) {
        applySystemBars()
      }
    }
  }

  private val rehideAfterTransition = Runnable {
    if (!destroyed && resumed && hasWindowFocus()) {
      val insets = ViewCompat.getRootWindowInsets(window.decorView)
      if (insets == null || !insets.isVisible(WindowInsetsCompat.Type.ime())) {
        applySystemBars()
      }
    }
  }

  private val backTimeout = Runnable {
    // The page is busy, for example preparing the pitch on a slow phone. It still answers this
    // Back when it is free. Leave only if the player asks a second time.
    if (backPending) backStalled = true
  }

  private val backCallback = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      if (destroyed || isFinishing || isDestroyed) return
      if (backPending) {
        if (backStalled) {
          cancelPendingBack()
          fallbackBack()
        }
        return
      }
      val view = currentWebView()
      if (view == null || !isAppOrigin(view.url)) {
        fallbackBack()
        return
      }
      backPending = true
      val requestId = ++backRequestId
      main.removeCallbacks(backTimeout)
      main.postDelayed(backTimeout, BACK_TIMEOUT_MS)
      try {
        view.evaluateJavascript(JS_BACK) { result ->
          if (!backPending || requestId != backRequestId || destroyed || isFinishing || isDestroyed) {
            return@evaluateJavascript
          }
          backPending = false
          backStalled = false
          main.removeCallbacks(backTimeout)
          if (result != "true") {
            fallbackBack()
          }
        }
      } catch (_: Throwable) {
        if (backPending && requestId == backRequestId) {
          backPending = false
          main.removeCallbacks(backTimeout)
          fallbackBack()
        }
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)
    window.decorView.setBackgroundColor(BACKGROUND_COLOR)
    configureDisplayCutout()
    configureRefreshRate()
    applySystemBars()
    onBackPressedDispatcher.addCallback(this, backCallback)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    rendererDead = false
    pendingRecreate = false
    if (started) {
      resumeWebViewTimers(webView)
    } else if (hasStartedOnce) {
      pauseWebViewTimers(webView)
    }
    setWebViewAudioMuted(webView, !resumed)
    configureWebView(webView)
    watchInsets(webView)
  }

  override fun onWebViewHistoryChanged(webView: WebView) {
    super.onWebViewHistoryChanged(webView)
    syncInsetsToPage(webView)
    syncThermalToPage(webView)
    main.post {
      currentWebView()?.let {
        syncInsetsToPage(it)
        syncThermalToPage(it)
      }
    }
  }

  override fun onStart() {
    super.onStart()
    started = true
    hasStartedOnce = true
    if (pendingRecreate) {
      pendingRecreate = false
      main.post {
        if (!destroyed && !isFinishing && !isDestroyed) {
          recreate()
        }
      }
      return
    }
    resumeWebViewTimers(currentWebView())
    registerThermalListener()
  }

  override fun onResume() {
    super.onResume()
    resumed = true
    val view = currentWebView()
    if (view != null) {
      resumeWebViewTimers(view)
      // Re-enable hardware audio sink without auto-resuming paused gameplay.
      setWebViewAudioMuted(view, false)
      syncInsetsToPage(view)
      syncThermalToPage(view)
    }
    applySystemBars()
    main.postDelayed(rehideAfterTransition, BAR_REHIDE_TRANSITION_MS)
    updateKeepScreenOn()
  }

  override fun onPause() {
    resumed = false
    main.removeCallbacks(rehideBars)
    main.removeCallbacks(rehideAfterTransition)
    cancelPendingBack()
    updateKeepScreenOn()
    // Dispatch pause and mute BEFORE super.onPause() because WryActivity.onPause()
    // invokes mWebView.onPause().
    val view = currentWebView()
    if (view != null) {
      dispatchAppPause(view)
      setWebViewAudioMuted(view, true)
    }
    super.onPause()
  }

  override fun onStop() {
    started = false
    unregisterThermalListener()
    if (!isChangingConfigurations) {
      pauseWebViewTimers(currentWebView())
    }
    super.onStop()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    updateKeepScreenOn()
    if (hasFocus) {
      applySystemBars()
      syncInsetsToPage(currentWebView())
    } else {
      main.removeCallbacks(rehideBars)
      main.removeCallbacks(rehideAfterTransition)
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    applySystemBars()
    main.postDelayed(rehideAfterTransition, BAR_REHIDE_TRANSITION_MS)
    currentWebView()?.let { ViewCompat.requestApplyInsets(it) }
  }

  override fun onDestroy() {
    destroyed = true
    resumed = false
    started = false
    unregisterThermalListener()
    cancelPendingBack()
    main.removeCallbacksAndMessages(null)
    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    webView = null
    super.onDestroy()
  }

  // ---------- Renderer crash / OOM recovery ----------

  /**
   * Invoked from RustWebViewClient.onRenderProcessGone (injected via .cargo/config.toml).
   * Cleans up the dead WebView and recreates the activity (keeping the Rust/Wry runtime
   * alive via isChangingConfigurations == true). A second death within 60 seconds trips
   * the crash-loop guard and exits cleanly instead of looping forever.
   */
  fun onRendererGone(view: WebView, crashed: Boolean): Boolean {
    if (rendererDead || destroyed) {
      detachAndDestroyWebView(view)
      return true
    }
    rendererDead = true
    if (webView === view) {
      webView = null
    }
    cancelPendingBack()
    main.removeCallbacks(rehideBars)
    main.removeCallbacks(rehideAfterTransition)
    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    detachAndDestroyWebView(view)

    val reason = if (crashed) "crashed" else "was stopped by the system"
    val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
    val now = System.currentTimeMillis()
    val lastRestart = prefs.getLong(KEY_RENDERER_RESTARTED_AT, 0L)
    val elapsed = now - lastRestart
    val inCrashLoop = crashed && lastRestart > 0L && elapsed in 0L until RESTART_WINDOW_MS

    // Repeated background memory reclamation is normal on smaller phones.
    if (crashed) prefs.edit().putLong(KEY_RENDERER_RESTARTED_AT, now).commit()

    if (inCrashLoop) {
      Log.w(LOG_TAG, "WebView renderer $reason twice within ${RESTART_WINDOW_MS / 1000}s; stopping")
      if (started && !isFinishing && !isDestroyed) {
        Toast.makeText(
          this,
          "92nd Minute stopped unexpectedly. Please reopen it.",
          Toast.LENGTH_LONG,
        ).show()
        main.postDelayed({
          finishAndRemoveTask()
          Process.killProcess(Process.myPid())
        }, CRASH_EXIT_DELAY_MS)
      } else {
        main.post {
          finishAndRemoveTask()
          Process.killProcess(Process.myPid())
        }
      }
      return true
    }

    Log.w(LOG_TAG, "WebView renderer $reason; scheduling recovery")
    if (started) {
      // Post outside WebViewClient's synchronous callback stack.
      main.post {
        if (!destroyed && !isFinishing && !isDestroyed) {
          recreate()
        }
      }
    } else {
      // Wait until the user returns rather than reloading WebGL in the background.
      pendingRecreate = true
    }
    return true
  }

  private fun detachAndDestroyWebView(view: WebView) {
    (view.parent as? ViewGroup)?.removeView(view)
    try {
      view.destroy()
    } catch (_: Throwable) {
      // Already destroyed.
    }
  }

  // ---------- WebView configuration & lifecycle helpers ----------

  private fun configureWebView(view: WebView) {
    view.setBackgroundColor(BACKGROUND_COLOR)
    view.isVerticalScrollBarEnabled = false
    view.isHorizontalScrollBarEnabled = false
    view.overScrollMode = View.OVER_SCROLL_NEVER
    view.settings.apply {
      allowFileAccess = false
      allowContentAccess = false
      @Suppress("DEPRECATION")
      allowFileAccessFromFileURLs = false
      @Suppress("DEPRECATION")
      allowUniversalAccessFromFileURLs = false
      setGeolocationEnabled(false)
      javaScriptCanOpenWindowsAutomatically = false
      setSupportMultipleWindows(false)
      setSupportZoom(false)
      builtInZoomControls = false
      displayZoomControls = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }
  }

  private fun dispatchAppPause(view: WebView) {
    if (!isAppOrigin(view.url)) return
    try {
      view.evaluateJavascript(JS_PAUSE, null)
    } catch (_: Throwable) {
      // WebView is already tearing down.
    }
  }

  private fun setWebViewAudioMuted(view: WebView, muted: Boolean) {
    try {
      if (WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) {
        WebViewCompat.setAudioMuted(view, muted)
      }
    } catch (_: Throwable) {
      // Older WebView or already destroyed.
    }
  }

  private fun pauseWebViewTimers(view: WebView?) {
    if (view == null || timersPaused) return
    try {
      view.pauseTimers()
      timersPaused = true
    } catch (_: Throwable) {
      // WebView unavailable.
    }
  }

  private fun resumeWebViewTimers(view: WebView?) {
    if (view == null || !timersPaused) return
    try {
      view.resumeTimers()
      timersPaused = false
    } catch (_: Throwable) {
      // WebView unavailable.
    }
  }

  private fun updateKeepScreenOn() {
    if (!destroyed && !rendererDead && resumed && hasWindowFocus()) {
      window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    } else {
      window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  // ---------- Thermal throttling & refresh rate ----------

  private fun configureRefreshRate() {
    window.attributes = window.attributes.apply {
      preferredRefreshRate = PREFERRED_REFRESH_RATE_HZ
    }
  }

  private fun registerThermalListener() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    if (thermalListener != null) return
    val pm = getSystemService(PowerManager::class.java) ?: return
    val listener = PowerManager.OnThermalStatusChangedListener { status ->
      main.post {
        if (!destroyed && started) {
          dispatchThermalStatus(currentWebView(), status)
        }
      }
    }
    try {
      pm.addThermalStatusListener(mainExecutor, listener)
      thermalListener = listener
      dispatchThermalStatus(currentWebView(), pm.currentThermalStatus)
    } catch (_: Throwable) {
      // Thermal status service unavailable on this device.
    }
  }

  private fun unregisterThermalListener() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    val listener = thermalListener as? PowerManager.OnThermalStatusChangedListener ?: return
    thermalListener = null
    try {
      val pm = getSystemService(PowerManager::class.java)
      pm?.removeThermalStatusListener(listener)
    } catch (_: Throwable) {
      // Already unregistered or thermal service unavailable.
    }
  }

  private fun thermalLevel(status: Int): String =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      when (status) {
        PowerManager.THERMAL_STATUS_NONE -> "nominal"
        PowerManager.THERMAL_STATUS_LIGHT -> "light"
        PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
        PowerManager.THERMAL_STATUS_SEVERE,
        PowerManager.THERMAL_STATUS_CRITICAL,
        PowerManager.THERMAL_STATUS_EMERGENCY,
        PowerManager.THERMAL_STATUS_SHUTDOWN -> "severe"
        else -> if (status > PowerManager.THERMAL_STATUS_MODERATE) "severe" else "nominal"
      }
    } else {
      "nominal"
    }

  private fun syncThermalToPage(view: WebView?) {
    if (lastThermalStatus >= 0) {
      dispatchThermalStatus(view, lastThermalStatus)
    }
  }

  private fun dispatchThermalStatus(view: WebView?, status: Int) {
    lastThermalStatus = status
    if (view == null || destroyed || rendererDead) return
    if (!isAppOrigin(view.url)) return
    val level = thermalLevel(status)
    val script =
      "(function(){try{var d={status:$status,level:'$level'};window.__minuteThermal=d;window.dispatchEvent(new CustomEvent('minute-thermal',{detail:d}));}catch(_){}})();"
    try {
      view.evaluateJavascript(script, null)
    } catch (_: Throwable) {
      // WebView is already tearing down.
    }
  }

  // ---------- System bars & safe-area insets ----------

  private fun configureDisplayCutout() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.attributes = window.attributes.apply {
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
      }
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes = window.attributes.apply {
        @Suppress("DEPRECATION")
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }
  }

  private fun applySystemBars() {
    main.removeCallbacks(rehideBars)
    main.removeCallbacks(rehideAfterTransition)
    val controller = WindowCompat.getInsetsController(window, window.decorView)
    controller.systemBarsBehavior =
      WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    controller.isAppearanceLightStatusBars = false
    controller.isAppearanceLightNavigationBars = false
    controller.hide(WindowInsetsCompat.Type.systemBars())
  }

  private fun barsNeedHiding(insets: WindowInsetsCompat): Boolean =
    !insets.isVisible(WindowInsetsCompat.Type.ime()) &&
      (insets.isVisible(WindowInsetsCompat.Type.statusBars()) ||
        insets.isVisible(WindowInsetsCompat.Type.navigationBars()))

  private fun scheduleBarRecovery(insets: WindowInsetsCompat) {
    main.removeCallbacks(rehideBars)
    if (!destroyed && resumed && hasWindowFocus() && barsNeedHiding(insets)) {
      main.postDelayed(rehideBars, BAR_REHIDE_MS)
    }
  }

  private fun watchInsets(view: WebView) {
    ViewCompat.setOnApplyWindowInsetsListener(view) { target, insets ->
      scheduleBarRecovery(insets)
      val next = computeSafeInsets(insets)
      if (next != lastSafeInsets) {
        lastSafeInsets = next
        pushSafeInsets(view, next)
      }
      // Forward unmodified insets so Chromium updates CSS env(safe-area-inset-*).
      ViewCompat.onApplyWindowInsets(target, insets)
    }
    // wry calls onWebViewCreate() before setContentView(webView), so request
    // insets once the WebView actually attaches to the window.
    if (view.isAttachedToWindow) {
      ViewCompat.requestApplyInsets(view)
    } else {
      view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(v: View) {
          v.removeOnAttachStateChangeListener(this)
          ViewCompat.requestApplyInsets(v)
        }

        override fun onViewDetachedFromWindow(v: View) {}
      })
    }
  }

  private fun computeSafeInsets(insets: WindowInsetsCompat): SafeInsets {
    val edges = insets.getInsets(
      WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
    )
    val density = resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
    return SafeInsets(
      top = toCssPx(edges.top, density),
      right = toCssPx(edges.right, density),
      bottom = toCssPx(edges.bottom, density),
      left = toCssPx(edges.left, density),
    )
  }

  private fun toCssPx(px: Int, density: Float): Int =
    if (px <= 0) 0 else ceil(px / density).toInt()

  private fun syncInsetsToPage(view: WebView?) {
    if (view == null || destroyed || rendererDead) return
    ViewCompat.getRootWindowInsets(view)?.let { rootInsets ->
      lastSafeInsets = computeSafeInsets(rootInsets)
    }
    pushSafeInsets(view, lastSafeInsets)
  }

  private fun pushSafeInsets(view: WebView, insets: SafeInsets) {
    if (destroyed || rendererDead) return
    if (!isAppOrigin(view.url)) return
    val script =
      "(function apply(){var r=document.documentElement;" +
        "if(!r){document.addEventListener('DOMContentLoaded',apply,{once:true});return;}" +
        "var s=r.style;" +
        "s.setProperty('--safe-top','${insets.top}px');" +
        "s.setProperty('--safe-right','${insets.right}px');" +
        "s.setProperty('--safe-bottom','${insets.bottom}px');" +
        "s.setProperty('--safe-left','${insets.left}px');" +
        "})();"
    try {
      view.evaluateJavascript(script, null)
    } catch (_: Throwable) {
      // Ignore if WebView is being torn down.
    }
  }

  // ---------- Hardware Back helpers ----------

  private fun cancelPendingBack() {
    backPending = false
    backStalled = false
    backRequestId++
    main.removeCallbacks(backTimeout)
  }

  private fun fallbackBack() {
    if (destroyed || isFinishing || isDestroyed) return
    backCallback.isEnabled = false
    try {
      onBackPressedDispatcher.onBackPressed()
    } finally {
      if (!destroyed && !isFinishing && !isDestroyed) {
        backCallback.isEnabled = true
      }
    }
  }

  // ---------- Origin & WebView lookup ----------

  private fun isAppOrigin(url: String?): Boolean {
    if (url == null) return false
    val parsed = try {
      Uri.parse(url)
    } catch (_: Exception) {
      return false
    }
    val scheme = parsed.scheme?.lowercase(Locale.ROOT)
    if (scheme != "https" && scheme != "http") return false
    val host = parsed.host?.lowercase(Locale.ROOT) ?: return false
    if (host == "tauri.localhost") return true
    return debuggable && (
      host == "localhost" ||
        host == "127.0.0.1" ||
        host == "10.0.2.2" ||
        isPrivateIpv4(host)
      )
  }

  private fun isPrivateIpv4(host: String): Boolean {
    val parts = host.split('.')
    if (parts.size != 4) return false
    val octets = IntArray(4)
    for (i in 0 until 4) {
      val part = parts[i]
      if (part.isEmpty() || (part.length > 1 && part[0] == '0')) return false
      val value = part.toIntOrNull() ?: return false
      if (value !in 0..255) return false
      octets[i] = value
    }
    return octets[0] == 10 ||
      (octets[0] == 172 && octets[1] in 16..31) ||
      (octets[0] == 192 && octets[1] == 168)
  }

  private fun currentWebView(): WebView? {
    if (destroyed || rendererDead) return null
    return webView ?: findWebView()
  }

  private fun findWebView(): WebView? {
    val root = window?.decorView as? ViewGroup ?: return null
    return findWebViewIn(root)
  }

  private fun findWebViewIn(group: ViewGroup): WebView? {
    for (i in 0 until group.childCount) {
      val child = group.getChildAt(i)
      if (child is WebView) return child
      if (child is ViewGroup) findWebViewIn(child)?.let { return it }
    }
    return null
  }

  companion object {
    // WebView.pauseTimers()/resumeTimers() are process-global in Android.
    private var timersPaused = false

    private const val LOG_TAG = "Minute92"
    private val BACKGROUND_COLOR: Int = 0xFF081221.toInt()
    private const val PREFS_NAME = "minute92_lifecycle"
    private const val KEY_RENDERER_RESTARTED_AT = "renderer_restarted_at"
    private const val RESTART_WINDOW_MS = 60_000L
    private const val CRASH_EXIT_DELAY_MS = 2_500L
    private const val BAR_REHIDE_MS = 4_000L
    private const val BAR_REHIDE_TRANSITION_MS = 300L
    private const val BACK_TIMEOUT_MS = 1800L
    private const val PREFERRED_REFRESH_RATE_HZ = 60f

    private const val JS_BACK =
      "(function(){try{return typeof window.minuteBack==='function'&&window.minuteBack()===true;}catch(_){return false;}})()"
    private const val JS_PAUSE =
      "(function(){try{window.dispatchEvent(new CustomEvent('minute-pause'));}catch(_){}" +
        "try{var list=document.querySelectorAll('audio,video');" +
        "for(var i=0;i<list.length;i++){if(!list[i].paused)list[i].pause();}}catch(_){}})();"
  }
}
