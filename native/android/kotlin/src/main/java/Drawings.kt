package dev.xuty.surco.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.fonts.Font
import android.graphics.fonts.FontFamily
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.TypedValue
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** The colours of `@litline/design` over its glass, which is the same one by day and by night */
object Glass {
    const val GLASS = 0xFF0C100F.toInt()
    const val INK = 0xFFDBE3DE.toInt()
    const val SOFT = 0xFF87928D.toInt()
    const val OFF = 0xFF212826.toInt()
    const val LIT = 0xFF46BDF5.toInt()
    const val GRAY = 0xFF8D918E.toInt()
}

/** One line of text. What does not fit ends in dots */
class Line(val text: String, val size: Float, val height: Float, val color: Int, val weight: Int, val width: Int = 100)

/** A widget can not load fonts nor draw: what is of `@litline/design` arrives there as images */
class Drawings(private val context: Context) {
    private val density = context.resources.displayMetrics.density
    private val faces = mutableMapOf<Pair<Int, Int>, Typeface>()

    fun px(dp: Float) = max(1, (dp * density).toInt())

    /** As big as the user has the letters, until they do not fit */
    private fun letters(size: Float): Float {
        val metrics = context.resources.displayMetrics

        return min(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, metrics), size * density * MOST)
    }

    /** Saira. What it does not have, in the one of the phone */
    private fun face(weight: Int, width: Int) = faces.getOrPut(weight to width) {
        val (own, more) = listOf(R.font.surco_saira, R.font.surco_saira_ext).map { id ->
            FontFamily.Builder(
                Font.Builder(context.resources, id).setFontVariationSettings("'wght' $weight, 'wdth' $width").build(),
            ).build()
        }

        Typeface.CustomFallbackBuilder(own).addCustomFallback(more).setSystemFallback("sans-serif").build()
    }

    fun text(lines: List<Line>, dp: Float): Bitmap {
        val width = px(dp)
        val drawn = lines.map { line ->
            val size = letters(line.size)
            val paint = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
                typeface = face(line.weight, line.width)
                textSize = size
                color = line.color
            }
            val layout = StaticLayout.Builder.obtain(line.text, 0, line.text.length, paint, width)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setIncludePad(false)
                .setMaxLines(1)
                .setEllipsize(TextUtils.TruncateAt.END)
                .build()

            layout to line.height * size / line.size
        }
        val image = Bitmap.createBitmap(width, drawn.sumOf { it.second.toDouble() }.toInt() + 1, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)

        drawn.forEach { (layout, height) ->
            canvas.save()
            canvas.translate(0f, (height - layout.height) / 2)
            layout.draw(canvas)
            canvas.restore()
            canvas.translate(0f, height)
        }

        return image
    }

    /** `ll-cover`: without an image, the grooves of its name */
    fun cover(source: Bitmap?, name: String?, dp: Float, radius: Float = RADIUS): Bitmap {
        val side = px(dp)
        val image = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        val whole = RectF(0f, 0f, side.toFloat(), side.toFloat())

        canvas.drawRoundRect(whole, radius * density, radius * density, fill(source, side.toFloat()))

        if (source == null && name != null) {
            canvas.scale(side / 100f, side / 100f)
            grooves(canvas, name)
        }

        return image
    }

    /** When there is no song */
    fun logo(dp: Float, radius: Float): Bitmap = cover(null, null, dp, radius).also { image ->
        val edge = image.width / 4

        context.getDrawable(R.drawable.surco_widget_logo)!!.run {
            setBounds(edge, edge, image.width - edge, image.height - edge)
            draw(Canvas(image))
        }
    }

    fun vector(id: Int, dp: Float): Bitmap = Bitmap.createBitmap(px(dp), px(dp), Bitmap.Config.ARGB_8888).also { image ->
        context.getDrawable(id)!!.run {
            setBounds(0, 0, image.width, image.height)
            draw(Canvas(image))
        }
    }

    private fun fill(source: Bitmap?, side: Float) = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        if (source == null) {
            color = Glass.GLASS
        } else {
            val scale = side / min(source.width, source.height)

            shader = BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                setLocalMatrix(
                    Matrix().apply {
                        setScale(scale, scale)
                        postTranslate((side - source.width * scale) / 2, (side - source.height * scale) / 2)
                    },
                )
            }
        }
    }

    /** The same ones as `coverGrooves`, so that a list has the same drawing here and in the page */
    private fun grooves(canvas: Canvas, name: String) {
        var state = 0x811C9DC5.toInt()

        name.codePoints().forEach { state = (state xor it) * 16777619 }

        fun random(): Double {
            state = (state xor (state ushr 15)) * 0x85EBCA6B.toInt()
            state = (state xor (state ushr 13)) * 0xC2B2AE35.toInt()
            state = state xor (state ushr 16)

            return state.toUInt().toDouble() / 4294967296.0
        }

        val x = PLACES[floor(random() * PLACES.size).toInt()]
        val y = PLACES[floor(random() * PLACES.size).toInt()]
        val paint = line(1.2f, Glass.SOFT).apply { alpha = 158 }

        repeat(11) {
            val radius = 9 + it * 8.5f
            val start = random() * 360
            val turn = (.35 + random() * .55) * 360

            canvas.drawArc(
                RectF(x - radius, y - radius, x + radius, y + radius), start.toFloat(), turn.toFloat(), false, paint,
            )
        }
    }

    /**
     * `ll-groove`: a single groove from the edge to the label. The needle runs along it and lights what has played, and
     * that is also what turns the record. The smaller it is, the thicker its lines are
     */
    fun record(source: Bitmap?, name: String, part: Float, lit: Boolean, dp: Float): Bitmap {
        val side = px(dp)
        val image = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(image)
        val label = cover(source, name, dp * LABEL / 100, dp)

        canvas.scale(side / 100f, side / 100f)
        canvas.save()
        canvas.rotate(part * TURNS * 360, 50f, 50f)
        canvas.drawCircle(50f, 50f, 49.5f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Glass.GLASS })
        canvas.drawCircle(50f, 50f, 49.5f, line(.4f, Glass.OFF))
        canvas.drawPath(SPIRAL, line(.7f, Glass.OFF))

        if (part > 0) {
            val played = Path()

            MEASURE.getSegment(0f, MEASURE.length * lengthAt(part), played, true)
            canvas.drawPath(played, line((160 / dp).coerceIn(.7f, 1.2f), Glass.LIT))
        }

        val edge = (100 - LABEL) / 2

        canvas.drawBitmap(
            label, null, RectF(edge, edge, 100 - edge, 100 - edge),
            Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG),
        )
        canvas.restore()

        val away = radius(part)
        val angle = START * PI.toFloat() / 180

        canvas.drawLine(
            95f, 4f, 50 + away * cos(angle), 50 + away * sin(angle), line((260 / dp).coerceIn(1.3f, 2f), if (lit) Glass.LIT else Glass.GRAY),
        )

        return image
    }

    private fun line(width: Float, ink: Int) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeWidth = width
        color = ink
    }

    companion object {
        /** Times the size of the design. More than this does not fit in one row */
        private const val MOST = 1.3f
        private const val RADIUS = 2f
        private val PLACES = listOf(18f, 34f, 50f, 66f, 82f)

        // `ll-groove`, in hundredths of its side
        private const val TURNS = 9
        private const val START = -32f
        private const val STEPS = 216
        private const val LABEL = 42f

        private fun radius(part: Float) = 47 - 22 * part

        /** The outer turns are longer than the inner ones */
        private fun lengthAt(part: Float) = (47 * part - 11 * part * part) / 36

        private val SPIRAL = Path().apply {
            fun at(step: Float, out: Float = 1f): Pair<Float, Float> {
                val part = step / STEPS
                val angle = (START - part * TURNS * 360) * PI.toFloat() / 180

                return 50 + radius(part) * out * cos(angle) to 50 + radius(part) * out * sin(angle)
            }

            val out = 1 / cos(TURNS * PI.toFloat() / STEPS)

            at(0f).let { (x, y) -> moveTo(x, y) }
            repeat(STEPS) {
                val (x, y) = at(it + .5f, out)
                val (toX, toY) = at(it + 1f)

                quadTo(x, y, toX, toY)
            }
        }
        private val MEASURE = PathMeasure(SPIRAL, false)
    }
}
