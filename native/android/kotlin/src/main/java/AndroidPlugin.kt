package dev.xuty.surco.android

import android.Manifest
import android.app.Activity
import android.app.SearchManager
import android.content.Intent
import android.graphics.drawable.GradientDrawable
import android.net.ConnectivityManager
import android.net.InetAddresses
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.PermissionState
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject

@InvokeArg
class ListenArgs {
    lateinit var events: Channel
}

@InvokeArg
class ThemeArgs {
    var dark = false
}

@InvokeArg
class NearArgs {
    var addresses: List<String> = listOf()
}

@InvokeArg
class Playing {
    var title = ""
    var artist = ""
    var album = ""

    /** In base64, only with a new song */
    var cover: String? = null
    var playing = false

    /** Seconds */
    var position = 0.0
    var duration = 0.0

    /** Somebody pressed play, and the page has not answered yet. The page never says it */
    var waiting = false

    /** When it was said */
    private val at = SystemClock.elapsedRealtime()

    /** Where it is now */
    fun second() = if (playing && !waiting) {
        (position + (SystemClock.elapsedRealtime() - at) / 1000.0).let { if (duration > 0) minOf(it, duration) else it }
    } else {
        position
    }

    /** Without what is only of this moment */
    fun write(): JSONObject = JSONObject().put("title", title).put("artist", artist).put("album", album)
        .put("position", second()).put("duration", duration)

    companion object {
        fun of(said: JSONObject) = Playing().apply {
            title = said.optString("title")
            artist = said.optString("artist")
            album = said.optString("album")
            cover = if (said.isNull("cover")) null else said.getString("cover")
            playing = said.optBoolean("playing")
            position = said.optDouble("position", 0.0)
            duration = said.optDouble("duration", 0.0)
        }
    }
}

@InvokeArg
class PlayingArgs {
    var now: Playing? = null
}

@InvokeArg
class Notice {
    lateinit var title: String
    lateinit var text: String

    /** From 0 to 100 */
    var percent = 0
}

@InvokeArg
class KeepingArgs {
    var notice: Notice? = null
}

/** What Rust asks Android for (`native/android/src/lib.rs`). The page never calls it */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = AndroidPlugin.NOTICES),
        Permission(strings = [AndroidPlugin.LOCAL_NETWORK], alias = AndroidPlugin.NEAR),
    ],
)
class AndroidPlugin(private val activity: Activity) : Plugin(activity) {
    private var web: WebView? = null
    private var events: Channel? = null
    private var seen = true

    /** Whoever says no does not want to be asked again and again */
    private val asked = mutableSetOf<String>()

    /** What happened before there was somebody to listen */
    private val waiting = mutableListOf<JSObject>()

    override fun load(webView: WebView) {
        web = webView
        Pages.open(webView)
        stayInside(activity.findViewById(android.R.id.content))
        paint(activity.resources.configuration.isNightModeActive)
        PlayerService.onPress = { action, seconds ->
            // It may have been stopped with the pause
            web?.onResume()
            tell(JSObject().put("event", "press").put("action", action).put("seconds", seconds))
        }
        // After turning the screen or coming back, it is the same one again
        if (activity.intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
            attend(activity.intent)
        }
        Widgets.preview(activity.applicationContext)
    }

    override fun onNewIntent(intent: Intent) = attend(intent)

    override fun onResume(activity: AppCompatActivity) {
        seen = true
    }

    override fun onPause(activity: AppCompatActivity) {
        seen = false
        // Closing the app from the list of recent ones does not wait for anybody
        CookieManager.getInstance().flush()

        // Tauri stops the page here, and the page is who plays and who downloads
        if (PlayerService.wanted || DownloadJob.wanted) {
            web?.onResume()
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        Pages.close(web)
        PlayerService.stop()
        DownloadJob.end(activity)
    }

    @Command
    fun listen(invoke: Invoke) {
        val listener = invoke.parseArgs(ListenArgs::class.java).events

        synchronized(waiting) {
            events = listener
            waiting.forEach(listener::send)
            waiting.clear()
        }
        invoke.resolve()
    }

    @Command
    fun playing(invoke: Invoke) = attempt(invoke) {
        PlayerService.tell(activity, invoke.parseArgs(PlayingArgs::class.java).now)
    }

    /** Whoever does not want the notice also has the downloads */
    @Command
    fun keeping(invoke: Invoke) {
        val notice = invoke.parseArgs(KeepingArgs::class.java).notice

        if (notice != null && !DownloadJob.wanted && ask(NOTICES, invoke, "allowed")) {
            return
        }

        allowed(invoke)
    }

    @PermissionCallback
    fun allowed(invoke: Invoke) = attempt(invoke) {
        invoke.parseArgs(KeepingArgs::class.java).notice?.let { DownloadJob.keep(activity, it) }
            ?: DownloadJob.end(activity)
    }

    @Command
    fun theme(invoke: Invoke) {
        paint(invoke.parseArgs(ThemeArgs::class.java).dark)
        invoke.resolve()
    }

    /** Without this permission, Android 17 does not let the app reach what is in the same network */
    @Command
    fun near(invoke: Invoke) {
        val addresses = invoke.parseArgs(NearArgs::class.java).addresses

        if (Build.VERSION.SDK_INT < 37 || !addresses.any(::isNear) || !ask(NEAR, invoke, "answered")) {
            invoke.resolve()
        }
    }

    @PermissionCallback
    fun answered(invoke: Invoke) = invoke.resolve()

    /** `false` when there is nothing to ask. Behind another application there is nobody to answer */
    private fun ask(permission: String, invoke: Invoke, then: String): Boolean {
        if (!seen || permission in asked || getPermissionState(permission) == PermissionState.GRANTED) {
            return false
        }

        asked += permission
        requestPermissionForAliases(arrayOf(permission), invoke, then)

        return true
    }

    /**
     * In the same network as the phone, without any router in the middle. Another browser does not say its address, but a
     * name that is only of use there: the web only asks for it when Surco believes that both are in the same one
     */
    private fun isNear(address: String): Boolean {
        if (address.endsWith(".local")) {
            return true
        }

        val networks = activity.getSystemService(ConnectivityManager::class.java)
        val routes = networks.getLinkProperties(networks.activeNetwork)?.routes.orEmpty()

        return InetAddresses.isNumericAddress(address) && InetAddresses.parseNumericAddress(address).let { place ->
            routes.any { !it.isDefaultRoute && !it.hasGateway() && it.matches(place) }
        }
    }

    private fun attend(intent: Intent) {
        if (intent.action == Intent.ACTION_VIEW) {
            intent.data?.takeIf { it.scheme == SCHEME && it.isHierarchical }?.getQueryParameter("code")?.let {
                tell(JSObject().put("event", "login").put("code", it))
            }
        } else if (intent.action == MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH) {
            PlayerService.look(activity, intent.getStringExtra(SearchManager.QUERY), intent.extras)
        } else if (intent.getBooleanExtra(Widgets.NOW, false)) {
            Pages.ask(activity, JSONObject().put("type", "now")) {}
        }
    }

    private fun tell(event: JSObject) = synchronized(waiting) {
        events?.send(event) ?: waiting.add(event)
        Unit
    }

    /** Android can refuse to start something from behind: the music is not to blame */
    private fun attempt(invoke: Invoke, action: () -> Unit) {
        try {
            action()
            invoke.resolve()
        } catch (error: Exception) {
            invoke.reject(error.toString())
        }
    }

    /** Behind the bars of the system, the same as in the page */
    private fun paint(dark: Boolean) {
        val (top, bottom) = if (dark) DARK else LIGHT
        val window = activity.window

        window.setBackgroundDrawable(
            GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(top.toInt(), bottom.toInt())),
        )
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    /** Android draws the bars and the keyboard over the app: the page does not go under them */
    private fun stayInside(content: View) {
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )

            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    companion object {
        const val NOTICES = "notices"
        const val NEAR = "near"

        /** Its name is not in Android until the 17 */
        const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
        private const val SCHEME = "dev.xuty.surco"

        /** Top and bottom of the page */
        private val LIGHT = 0xFFECEAE5 to 0xFFECEAE5
        private val DARK = 0xFF161717 to 0xFF161717
    }
}
