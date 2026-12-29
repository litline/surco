package dev.xuty.surco.android

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import kotlin.math.max
import kotlin.math.min

/** What the widgets say at a moment */
class Look(
    val title: String,
    val text: String,
    /** Decides the drawing of a cover without image */
    val album: String,
    /** There is a song. Without it, there is only the logo */
    val known: Boolean,
    /** Nobody is inside: everything opens Surco */
    val closed: Boolean,
    val playing: Boolean,
    val waiting: Boolean,
    /** From 0 to 1 */
    val part: Float,
    val modes: Modes?,
    val shelf: List<Tile>,
    val image: () -> Bitmap?,
    val cover: (Tile) -> Bitmap?,
) {
    companion object {
        /** For who is choosing a widget. The same music of the screenshots of the web */
        fun sample(context: Context): Look {
            val drawings = Drawings(context)

            return Look(
                "Marea baja", "Sala Norte", "Marea baja", known = true, closed = false, playing = true, waiting = false,
                part = .4f, modes = Modes(favorite = true, shuffle = false, repeat = "off"),
                shelf = listOf(
                    Tile("list:favorites/", context.getString(R.string.surco_favorites), "", ""),
                    Tile("1", "Ensayo general", "", ""),
                    Tile("2", "Plaza de abajo", "", ""),
                    Tile("3", "Invierno en obras", "", ""),
                    Tile("4", "Persianas", "", ""),
                ),
                image = { drawings.vector(R.drawable.surco_widget_sample, 180f) },
                cover = { null },
            )
        }
    }
}

/** Each size has what fits in it, and never less than the cover and one button. All the measures are in dp */
class WidgetPainter(private val context: Context, private val look: Look) {
    private val drawings = Drawings(context)
    private val image by lazy(look.image)

    fun paint(kind: Class<*>, sizes: List<SizeF>) = RemoteViews(
        sizes.distinct().associateWith { if (kind == RecordWidget::class.java) record(it) else player(it) },
    )

    // The player

    private fun player(size: SizeF): RemoteViews {
        val (width, height) = size.width to size.height

        return when {
            height < 110 && width < 110 -> one(max(width, height))
            height < 110 -> row(width, height)
            width < 230 -> square(width, height)
            else -> card(width, height)
        }
    }

    private fun one(side: Float) = views(R.layout.surco_widget_one) {
        cover(side, 0f)
        play()
        seen(R.id.surco_play, look.known)

        // There is no room for the logo and a button: all of it is the button
        if (!look.known) {
            setOnClickPendingIntent(android.R.id.background, if (look.closed) open() else press("play"))
        }
    }

    private fun row(width: Float, height: Float) = views(R.layout.surco_widget_row) {
        val sides = width >= 270
        val free = width - height - PLAY - GAP * 2 - if (sides) BUTTON * 2 else 0f
        // The name of the song goes before it
        val heart = look.modes?.favorite != null && free - BUTTON >= COLUMN
        val room = free - if (heart) BUTTON else 0f

        cover(height, 0f)
        seen(R.id.surco_text, room >= 56)
        seen(R.id.surco_space, room < 56)
        if (room >= 56) {
            names(room - GAP, false)
        }
        button(R.id.surco_previous, "previous", sides)
        button(R.id.surco_next, "next", sides)
        favorite(heart)
        play()
    }

    /** With height to spare, the cover grows and the buttons of the sides appear */
    private fun square(width: Float, height: Float) = views(R.layout.surco_widget_square) {
        val inside = width - PAD * 2
        val sides = height - PAD * 2 - NAMES - PLAY - GAP * 2 >= 72 && inside >= PLAY + BUTTON * 2

        cover(
            if (sides) {
                min(inside, height - PAD * 2 - NAMES - PLAY - GAP * 2)
            } else {
                min(inside - PLAY - GAP, height - PAD * 2 - NAMES - GAP)
            },
        )
        names(inside, false)
        seen(R.id.surco_top, !sides)
        seen(R.id.surco_controls, sides)
        button(R.id.surco_previous, "previous", sides)
        button(R.id.surco_next, "next", sides)
        play()
        play(R.id.surco_play_top, R.id.surco_symbol_top, R.id.surco_waiting_top)
    }

    private fun card(width: Float, height: Float) = views(R.layout.surco_widget_card) {
        val inside = width - PAD * 2
        val line = height >= 140
        val controls = PLAY + GAP + if (line) LINE else 0f
        val left = height - PAD * 2 - controls
        // As many as fit, without being too small to know what they are. There may be another row
        val fit = ((inside + GAP) / (TILE + GAP)).toInt()
        val shelf = look.shelf.isNotEmpty() && left >= COVER + GAP + TILE_LEAST
        val named = shelf && left >= COVER + GAP + TILE + CAPTION
        val caption = if (named) CAPTION else 0f
        val widest = (inside - GAP * (fit - 1)) / fit
        val rows = if (look.shelf.size > fit && left >= COVER + (GAP + widest + CAPTION) * 2) 2 else 1
        val tile = if (shelf) min(widest, left - COVER - GAP - caption) else 0f
        val side = min(left - if (shelf) (GAP + tile + caption) * rows else 0f, MOST_COVER)
        val heart = look.modes?.favorite != null

        cover(side)
        names(inside - side - GAP - if (heart) BUTTON else 0f, side >= 72 && width >= 300)
        favorite(heart)
        seen(R.id.surco_line, line)
        setProgressBar(R.id.surco_line, 1000, (look.part * 1000).toInt(), false)
        modes(inside >= PLAY + BUTTON * 4)
        button(R.id.surco_previous, "previous")
        button(R.id.surco_next, "next")
        play()

        listOf(R.id.surco_shelf, R.id.surco_shelf_more).forEachIndexed { row, id ->
            val there = shelf && row < rows
            val tiles = if (there) look.shelf.drop(row * fit).take(fit) else listOf()

            seen(id, there)
            removeAllViews(id)
            tiles.forEachIndexed { index, it ->
                // The first and the last one touch the edges, as everything above
                val apart = if (index < fit - 1) (inside - tile * fit) / (fit - 1) else 0f

                addView(id, tile(it, tile, apart, named))
            }
        }
    }

    private fun tile(tile: Tile, side: Float, apart: Float, named: Boolean) = views(R.layout.surco_widget_tile, false) {
        val name = listOf(tile.title, tile.text).filter(String::isNotEmpty).joinToString(", ")

        if (tile.favorites) {
            setImageViewResource(R.id.surco_cover, R.drawable.surco_widget_favorite_on)
            setInt(R.id.surco_cover, "setBackgroundColor", Glass.OFF)
            setInt(R.id.surco_cover, "setColorFilter", Glass.LIT)
            pad(R.id.surco_cover, side * .3f)
        } else {
            setImageViewBitmap(R.id.surco_cover, drawings.cover(look.cover(tile), tile.title, side))
        }

        side(R.id.surco_cover, side)
        setViewLayoutMargin(R.id.surco_tile, RemoteViews.MARGIN_END, apart, TypedValue.COMPLEX_UNIT_DIP)
        seen(R.id.surco_text, named)

        if (named) {
            setImageViewBitmap(
                R.id.surco_text,
                drawings.text(listOf(Line(tile.title, 12f, CAPTION - 4, Glass.SOFT, 400)), side),
            )
        }

        setContentDescription(R.id.surco_tile, context.getString(R.string.surco_widget_play, name))
        setOnClickPendingIntent(R.id.surco_tile, if (look.closed) open() else press("tile", tile.id))
    }

    // The record

    private fun record(size: SizeF): RemoteViews {
        val (width, height) = size.width to size.height
        // The one where the record is bigger, if there is room for what it says
        val below = min(width - PAD * 2, height - PAD * 2 - BIG_NAMES - PLAY - GAP)
        val beside = min(height - PAD * 2, width - PAD * 2 - GAP - COLUMN)

        return when {
            max(below, beside) < 96 -> alone(width, height)
            below >= beside -> below(width, below)
            else -> beside(width, height, beside)
        }
    }

    private fun alone(width: Float, height: Float) = views(R.layout.surco_widget_record) {
        disc(min(width, height) - 12)
        play()
    }

    private fun below(width: Float, side: Float) = views(R.layout.surco_widget_record_below) {
        val inside = width - PAD * 2
        val heart = look.modes?.favorite != null && inside >= 200

        disc(side)
        names(inside - if (heart) BUTTON else 0f, true, big = inside >= 200)
        favorite(heart)
        modes(inside >= PLAY + BUTTON * 4)
        button(R.id.surco_previous, "previous", inside >= PLAY + BUTTON * 2)
        button(R.id.surco_next, "next", inside >= PLAY + BUTTON * 2)
        play()
    }

    private fun beside(width: Float, height: Float, side: Float) = views(R.layout.surco_widget_record_beside) {
        val column = width - PAD * 2 - GAP - side
        val big = column >= 200
        val more = height >= PAD * 2 + (if (big) BIG_NAMES else NAMES) + (GAP + PLAY) * 2 - 8 && look.modes != null

        disc(side)
        names(column, true, big)
        seen(R.id.surco_modes, more)
        modes(more)
        favorite(more && look.modes?.favorite != null)
        button(R.id.surco_previous, "previous", column >= PLAY + BUTTON_LEAST * 2)
        button(R.id.surco_next, "next", column >= PLAY + BUTTON_LEAST * 2)
        play()
    }

    // The parts

    private fun views(layout: Int, opens: Boolean = true, draw: RemoteViews.() -> Unit) =
        RemoteViews(context.packageName, layout).apply {
            if (opens) {
                setOnClickPendingIntent(android.R.id.background, open())
            }
            draw()
        }

    private fun RemoteViews.cover(side: Float, radius: Float = 2f) {
        val art = if (look.known) drawings.cover(image, look.album, side, radius) else drawings.logo(side, radius)

        setImageViewBitmap(R.id.surco_cover, art)
        side(R.id.surco_cover, side)
    }

    private fun RemoteViews.disc(side: Float) {
        val label = if (look.known) image else drawings.logo(side * .42f, 0f)

        setImageViewBitmap(
            R.id.surco_disc,
            drawings.record(label, look.album, look.part, look.playing && !look.waiting, side),
        )
        side(R.id.surco_disc, side)
    }

    private fun RemoteViews.names(width: Float, wide: Boolean, big: Boolean = false) {
        val title = when {
            big -> Line(look.title, 24f, 30f, Glass.INK, 300, 112)
            wide -> Line(look.title, 18f, 26f, Glass.INK, 400, 112)
            else -> Line(look.title, 15f, 21f, Glass.INK, 500)
        }
        val text = Line(look.text, if (big) 15f else 13.5f, if (big) 23f else 19f, Glass.SOFT, 400)

        setImageViewBitmap(R.id.surco_text, drawings.text(listOf(title, text), max(width, 24f)))
        setContentDescription(R.id.surco_text, "${look.title}, ${look.text}")
    }

    private fun RemoteViews.play(
        id: Int = R.id.surco_play,
        symbol: Int = R.id.surco_symbol,
        waiting: Int = R.id.surco_waiting,
    ) {
        setImageViewResource(symbol, if (look.playing) R.drawable.surco_widget_pause else R.drawable.surco_widget_play)
        seen(waiting, look.waiting)
        setContentDescription(
            id, context.getString(if (look.playing) R.string.surco_pause else R.string.surco_play),
        )
        setOnClickPendingIntent(
            id, if (look.closed) open() else press(if (look.playing) "pause" else "play"),
        )
    }

    private fun RemoteViews.button(id: Int, what: String, there: Boolean = true) {
        seen(id, there)
        setOnClickPendingIntent(id, if (look.closed) open() else press(what))
    }

    private fun RemoteViews.favorite(there: Boolean) {
        val on = look.modes?.favorite == true

        mode(
            R.id.surco_favorite, "favorite", there, on,
            if (on) R.drawable.surco_widget_favorite_on else R.drawable.surco_widget_favorite,
            if (on) R.string.surco_widget_unlike else R.string.surco_widget_like,
        )
    }

    private fun RemoteViews.modes(there: Boolean) {
        val shuffle = look.modes?.shuffle == true
        val repeat = look.modes?.repeat ?: "off"

        mode(
            R.id.surco_shuffle, "shuffle", there && look.modes != null, shuffle, R.drawable.surco_widget_mixed,
            if (shuffle) R.string.surco_widget_mixed else R.string.surco_widget_mix,
        )
        mode(
            R.id.surco_repeat, "repeat", there && look.modes != null, repeat != "off",
            if (repeat == "one") R.drawable.surco_widget_repeat_one else R.drawable.surco_widget_repeat,
            when (repeat) {
                "one" -> R.string.surco_widget_repeats_one
                "all" -> R.string.surco_widget_repeats
                else -> R.string.surco_widget_repeat
            },
        )
    }

    private fun RemoteViews.mode(id: Int, what: String, there: Boolean, on: Boolean, icon: Int, name: Int) {
        button(id, what, there)
        setImageViewResource(id, icon)
        setInt(id, "setColorFilter", if (on) Glass.LIT else Glass.INK)
        setContentDescription(id, context.getString(name))
    }

    private fun RemoteViews.seen(id: Int, there: Boolean) = setViewVisibility(id, if (there) View.VISIBLE else View.GONE)

    private fun RemoteViews.side(id: Int, dp: Float) {
        setViewLayoutWidth(id, dp, TypedValue.COMPLEX_UNIT_DIP)
        setViewLayoutHeight(id, dp, TypedValue.COMPLEX_UNIT_DIP)
    }

    private fun RemoteViews.pad(id: Int, dp: Float) = drawings.px(dp).let { setViewPadding(id, it, it, it, it) }

    // What is pressed

    private fun open(): PendingIntent {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)!!
            .putExtra(Widgets.NOW, look.known)

        return PendingIntent.getActivity(
            context, if (look.known) 2 else 1, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    /** Only Surco can say it: nobody else can start these */
    private fun press(what: String, id: String? = null): PendingIntent {
        val intent = Intent(Widget.PRESSED + what).setClass(context, PlayerWidget::class.java)

        // Without it, all the tiles would be the same one
        id?.let { intent.data = Uri.fromParts("surco", it, null) }

        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE)
    }

    private companion object {
        // The ones of the layouts
        const val PAD = 14f
        const val GAP = 12f
        const val PLAY = 44f
        const val BUTTON = 44f
        const val BUTTON_LEAST = 34f
        const val LINE = 14f

        /** Two lines of text, and the ones of the record */
        const val NAMES = 42f
        const val BIG_NAMES = 66f

        /** The least for a cover with its song, and the most that does not eat its name */
        const val COVER = 52f
        const val MOST_COVER = 112f
        const val TILE = 56f
        const val TILE_LEAST = 46f
        const val CAPTION = 22f

        /** What there is at the side of a record */
        const val COLUMN = 116f
    }
}
