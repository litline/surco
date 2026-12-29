package dev.xuty.surco.android

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.appwidget.AppWidgetProviderInfo
import android.content.BroadcastReceiver.PendingResult
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.util.SizeF
import android.widget.RemoteViews
import org.json.JSONObject

/** Android talks with each widget through one of these. What they show and what they do is the same thing */
abstract class Widget : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        val pressed = intent.action?.takeIf { it.startsWith(PRESSED) }?.removePrefix(PRESSED)

        if (pressed == null) {
            super.onReceive(context, intent)
        } else {
            Widgets.press(context.applicationContext, pressed, intent.data?.schemeSpecificPart, goAsync())
        }
    }

    /** There is a new one, the phone has started, or Surco has another version */
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
        Widgets.begin(context.applicationContext, goAsync())

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        Widgets.draw(context.applicationContext, goAsync())

    override fun onDisabled(context: Context) = Widgets.end(context.applicationContext)

    companion object {
        const val PRESSED = "dev.xuty.surco.widget."
    }
}

class PlayerWidget : Widget()

class RecordWidget : Widget()

/**
 * The widgets of the home screen. They only show and press: who knows the music and who plays it is the page, as with the
 * car (`Pages`). Always in the main thread, except to draw
 */
object Widgets {
    /** In the intent that opens the app: to see what plays */
    const val NOW = "dev.xuty.surco.now"

    private const val PREVIEWS = "widgets"

    /** ms between two steps of the needle */
    private const val BEAT = 5_000L

    /** ms that the reason of a problem is there */
    private const val READING = 8_000L

    /** ms until what is in the shelf may have changed */
    private const val FRESH = 10 * 60_000L

    private val kinds = listOf(PlayerWidget::class.java, RecordWidget::class.java)
    private val hands = Handler(Looper.getMainLooper())

    /** Who is waiting for them to be drawn: Android can stop the app after it */
    private val waiting = mutableListOf<PendingResult>()

    /** What was pressed in the shelf, until it plays */
    private var asked: Tile? = null

    /** Why something could not be, in the words of the page */
    private var problem: String? = null
    private var filled = 0L
    private var filling = false
    private var drawing: Runnable? = null
    private var beating: Runnable? = null
    private var reading: Runnable? = null

    private fun ids(context: Context) = AppWidgetManager.getInstance(context).let { manager ->
        kinds.associateWith { manager.getAppWidgetIds(ComponentName(context, it)) }
    }

    private fun areThere(context: Context) = ids(context).values.any { it.isNotEmpty() }

    // What Android says

    fun begin(context: Context, pending: PendingResult) {
        val memory = Memory.of(context)

        if (memory.asked) {
            draw(context, pending)
        } else {
            // It is the first one: until now, nothing was written
            PlayerService.told?.let { memory.keep(it, PlayerService.image) }
            draw(context)
            fill(context) { draw(context, pending) }
        }
    }

    fun end(context: Context) {
        if (!areThere(context)) {
            Memory.of(context).forget(closed = false)
        }
    }

    // What the page says

    fun hear(context: Context, now: Playing) {
        if (!areThere(context)) {
            return
        }

        val memory = Memory.of(context)
        val another = now.title != memory.last?.title || now.artist != memory.last?.artist

        problem = null
        memory.keep(now)
        draw(context)

        if (another && SystemClock.elapsedRealtime() - filled > FRESH) {
            fill(context)
        }
    }

    fun hear(context: Context, modes: Modes) {
        if (areThere(context)) {
            Memory.of(context).run {
                this.modes = modes
                save()
            }
            draw(context)
        }
    }

    fun keep(context: Context, image: ByteArray) {
        if (areThere(context)) {
            Memory.of(context).keep(image)
        }
    }

    /** What is one press away, with its covers */
    fun fill(context: Context, then: () -> Unit = {}) {
        if (filling || !areThere(context)) {
            then()
            return
        }

        filling = true
        filled = SystemClock.elapsedRealtime()
        Pages.ask(context, JSONObject().put("type", "shelf")) { answer ->
            val items = answer?.optJSONArray("items")

            if (items == null) {
                leave(context, answer)
                filling = false
                then()
                Pages.settle()
            } else {
                val tiles = Tile.all(items)

                Memory.of(context).keep(tiles)
                bring(context, tiles.map { it.cover }.filter { it.isNotEmpty() }.distinct()) {
                    filling = false
                    draw(context)
                    then()
                    Pages.settle()
                }
            }
        }
    }

    /** One after the other: nobody is waiting for them */
    private fun bring(context: Context, covers: List<String>, then: () -> Unit) {
        val id = covers.firstOrNull() ?: return then()
        val memory = Memory.of(context)

        Memory.work.execute {
            val there = memory.has(id)

            hands.post {
                if (there) {
                    bring(context, covers.drop(1), then)
                } else {
                    Pages.ask(context, JSONObject().put("type", "cover").put("cover", id)) { answer ->
                        answer?.optString("image")?.ifEmpty { null }?.let { image ->
                            Memory.work.execute { memory.keepCover(id, Base64.decode(image, Base64.DEFAULT)) }
                        }
                        bring(context, covers.drop(1), then)
                    }
                }
            }
        }
    }

    /** Something that was asked could not be */
    fun fail(context: Context, answer: JSONObject?) {
        asked = null
        problem = answer?.optString("text")?.ifEmpty { null } ?: context.getString(R.string.surco_widget_silent)
        leave(context, answer)
        draw(context)
        reading?.let(hands::removeCallbacks)
        reading = Runnable {
            problem = null
            draw(context)
        }.also { hands.postDelayed(it, READING) }
    }

    /** Whoever is outside leaves nothing here */
    private fun leave(context: Context, answer: JSONObject?) {
        if (answer?.optString("error") in listOf("login", "forbidden")) {
            Memory.of(context).forget(closed = true)
            PlayerService.forget()
            problem = null
            draw(context)
        }
    }

    // What is pressed

    fun press(context: Context, what: String, id: String?, pending: PendingResult) {
        val memory = Memory.of(context)

        problem = null

        when (what) {
            "tile" -> {
                val tile = memory.shelf.find { it.id == id }

                if (tile != null) {
                    asked = tile
                    PlayerService.start(
                        context, JSONObject().put("type", "play").put("item", tile.id), tile.title, tile.text,
                    )
                }
                draw(context, pending)
            }
            "favorite", "shuffle", "repeat" -> change(context, memory, what, pending)
            else -> {
                asked = null
                PlayerService.pressInWidget(context, what)
                draw(context, pending)
            }
        }
    }

    /** It is seen at once, and goes back when it can not be. It does not play anything */
    private fun change(context: Context, memory: Memory, what: String, pending: PendingResult) {
        val before = memory.modes

        memory.modes = before?.after(what)
        draw(context)
        Pages.ask(context, JSONObject().put("type", "change").put("what", what)) { answer ->
            if (answer?.optBoolean("done") != true) {
                memory.modes = before
                fail(context, answer)
            }

            memory.save()
            draw(context, pending)
            Pages.settle()
        }
    }

    // What is seen

    /** Many things can change at once: it is drawn after the last one */
    fun draw(context: Context, pending: PendingResult? = null) {
        pending?.let(waiting::add)
        drawing?.let(hands::removeCallbacks)
        drawing = Runnable { drawNow(context.applicationContext) }.also(hands::post)
    }

    private fun drawNow(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        val sizes = ids(context).mapValues { (_, ids) -> ids.associateWith { sizesOf(manager, it) } }
        val done = waiting.toList()

        drawing = null
        waiting.clear()
        beating?.let(hands::removeCallbacks)

        if (sizes.values.all { it.isEmpty() }) {
            done.forEach(PendingResult::finish)
            return
        }

        val look = look(context)

        Memory.work.execute {
            try {
                val painter = WidgetPainter(context, look)

                sizes.forEach { (kind, all) ->
                    all.forEach { (id, places) -> manager.updateAppWidget(id, painter.paint(kind, places)) }
                }
            } finally {
                done.forEach(PendingResult::finish)
            }
        }

        // The needle goes on, if there is somebody to see it
        if (look.playing && !look.waiting) {
            beating = object : Runnable {
                override fun run() {
                    if (context.getSystemService(PowerManager::class.java).isInteractive) {
                        draw(context)
                    } else {
                        hands.postDelayed(this, BEAT)
                    }
                }
            }.also { hands.postDelayed(it, BEAT) }
        }
    }

    /** One for each way of holding the phone. Some launchers do not say them */
    private fun sizesOf(manager: AppWidgetManager, id: Int): List<SizeF> {
        val options = manager.getAppWidgetOptions(id)
        val said = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF::class.java)

        if (!said.isNullOrEmpty()) {
            return said
        }

        val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 300
        val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: 180

        return listOf(SizeF(width.toFloat(), height.toFloat()))
    }

    private fun look(context: Context): Look {
        val memory = Memory.of(context)
        val now = PlayerService.now
        val waits = now?.waiting == true
        val tile = asked.takeIf { waits }
        // One that has just been asked does not say its name
        val song = now?.takeIf { it.title.isNotEmpty() } ?: memory.last

        if (!waits) {
            asked = null
        }

        return Look(
            title = song?.title ?: context.getString(R.string.surco_widget_surco),
            text = problem ?: song?.artist ?: context.getString(
                if (memory.closed) R.string.surco_widget_closed else R.string.surco_widget_empty,
            ),
            album = tile?.title ?: song?.album.orEmpty(),
            known = song != null,
            closed = memory.closed,
            playing = now?.playing == true,
            waiting = waits,
            part = if (song == null || song.duration <= 0 || tile != null) 0f else (song.second() / song.duration).toFloat(),
            modes = memory.modes.takeIf { song != null },
            shelf = memory.shelf,
            image = {
                when {
                    tile != null -> memory.cover(tile.cover)
                    song == null -> null
                    else -> PlayerService.image ?: memory.songCover()
                }
            },
            cover = { memory.cover(it.cover) },
        )
    }

    /** What Android shows before putting one, with something invented. It lets do it only some times in each hour */
    fun preview(context: Context) {
        if (Build.VERSION.SDK_INT < 35) {
            return
        }

        val version = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
        val known = context.getSharedPreferences(PREVIEWS, Context.MODE_PRIVATE)

        if (known.getLong(PREVIEWS, 0) == version) {
            return
        }

        Memory.work.execute {
            val painter = WidgetPainter(context, Look.sample(context))
            val manager = AppWidgetManager.getInstance(context)
            val done = kinds.all { kind ->
                // Each launcher gives them the room that it wants
                val sizes = if (kind == kinds[0]) {
                    listOf(110f, 150f, 210f, 260f).flatMap { listOf(SizeF(270f, it), SizeF(340f, it)) }
                } else {
                    listOf(250f, 300f, 340f).map { SizeF(270f, it) }
                }
                val views: RemoteViews = painter.paint(kind, sizes)

                manager.setWidgetPreview(
                    ComponentName(context, kind), AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN, views,
                )
            }

            if (done) {
                known.edit().putLong(PREVIEWS, version).apply()
            }
        }
    }
}
