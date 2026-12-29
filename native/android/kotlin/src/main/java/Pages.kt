package dev.xuty.surco.android

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * What the car asks goes to the page, which is who knows the music and who plays it (`src/ssr/app/car`). It is the one
 * of the window or, when nobody has opened the app, another one that nobody sees. Always in the main thread.
 *
 * The widgets ask through here too
 */
object Pages {
    private class Line(val web: WebView) {
        /** From when the page says that it is ready */
        var reply: JavaScriptReplyProxy? = null
    }

    private class Question(val text: String, val answer: (JSONObject?) -> Unit)

    /** How the page finds this */
    private const val NAME = "surcoCar"

    /** ms. A page that has to open takes some seconds, and more with a bad signal */
    private const val PATIENCE = 30_000L

    /** ms that a page has to write what was playing, before another one takes its place */
    private const val FAREWELL = 1_000L

    private val hands = Handler(Looper.getMainLooper())

    /** Without an answer yet */
    private val asked = linkedMapOf<Int, Question>()
    private var last = 0

    private var window: Line? = null
    private var alone: Line? = null

    /** There is a window: its page is told what is pressed by the app itself */
    val inWindow get() = window != null

    /** The app has been opened. Two pages would be two players: this one goes on with what the other one was playing */
    fun open(web: WebView) {
        val before = alone
        val goesOn = before != null && PlayerService.playing

        window = Line(web).also { listen(web.context.applicationContext, it) }
        alone = null

        if (before != null) {
            say(before, JSONObject().put("type", "press").put("action", "pause"))
            hands.postDelayed({ before.web.destroy() }, FAREWELL)
        }

        if (goesOn) {
            PlayerService.goOn(web.context.applicationContext)
        }
    }

    fun close(web: WebView?) {
        if (window?.web === web) {
            window = null
        }
    }

    /** Nobody needs the one that is not seen anymore */
    fun leave() {
        alone?.web?.destroy()
        alone = null
    }

    /** A widget asked for something, and there is nothing playing nor anybody looking */
    fun settle() {
        if (asked.isEmpty() && !PlayerService.here) {
            leave()
        }
    }

    fun press(action: String, seconds: Double?) {
        alone?.let { say(it, JSONObject().put("type", "press").put("action", action).put("seconds", seconds)) }
    }

    /** Nothing as an answer is that there was none */
    fun ask(context: Context, question: JSONObject, answer: (JSONObject?) -> Unit) {
        val id = ++last
        val line = window ?: alone ?: openAlone(context.applicationContext)

        asked[id] = Question(question.put("id", id).toString(), answer)
        hands.postDelayed({ giveUp(id) }, PATIENCE)
        // It may have been stopped behind another application
        line.web.onResume()
        line.reply?.postMessage(asked.getValue(id).text)
    }

    private fun giveUp(id: Int) {
        val question = asked.remove(id) ?: return

        // It could not be opened: the next question tries again
        if (alone != null && alone?.reply == null) {
            leave()
        }

        question.answer(null)
    }

    private fun say(line: Line, what: JSONObject) {
        line.reply?.postMessage(what.toString())
    }

    private fun hear(context: Context, line: Line, said: JSONObject, reply: JavaScriptReplyProxy) {
        // One that is leaving has nothing to say
        if (line !== window && line !== alone) {
            return
        }

        when (said.optString("type")) {
            "ready" -> {
                line.reply = reply
                asked.values.forEach { reply.postMessage(it.text) }
                PlayerService.renew()
                Widgets.fill(context)
            }
            "answer" -> asked.remove(said.optInt("id"))?.answer?.invoke(said)
            // The one of the window says it through the app
            "playing" -> if (line === alone) {
                PlayerService.tell(context, said.optJSONObject("now")?.let(Playing::of))
            }
            "modes" -> said.optJSONObject("modes")?.let { Widgets.hear(context, Modes.of(it)) }
        }
    }

    /** Only for the page of Surco. It has effect from the next page that opens */
    private fun listen(context: Context, line: Line) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(line.web, NAME, setOf(origin(url(context)))) { _, message, _, main, reply ->
                message.data?.takeIf { main }?.let { hear(context, line, JSONObject(it), reply) }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openAlone(context: Context): Line {
        val web = WebView(context)
        val line = Line(web)
        val surco = url(context)

        alone = line
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // Who presses play is in the car
            mediaPlaybackRequiresUserGesture = false
        }
        web.webViewClient = object : WebViewClient() {
            /** Only Surco, and nobody can log in here */
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                origin(request.url) != origin(surco) || request.url.path == "/auth/login"

            /** Without this, the whole app would fall with it */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (alone === line) {
                    leave()
                    PlayerService.stop()
                }

                return true
            }
        }
        listen(context, line)
        // The lightest screen
        web.loadUrl(surco.buildUpon().path("/now").build().toString())

        return line
    }

    private fun url(context: Context) = Uri.parse(context.getString(R.string.surco_url))

    private fun origin(address: Uri) = "${address.scheme}://${address.authority}"
}
