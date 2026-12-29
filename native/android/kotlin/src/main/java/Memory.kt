package dev.xuty.surco.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors

/** How it plays. The page says it, and only the ones that know of widgets */
data class Modes(val favorite: Boolean?, val shuffle: Boolean, val repeat: String) {
    /** After pressing one of them, before the page answers */
    fun after(pressed: String) = when (pressed) {
        "favorite" -> copy(favorite = favorite != true)
        "shuffle" -> copy(shuffle = !shuffle)
        else -> copy(repeat = if (repeat == "off") "all" else if (repeat == "all") "one" else "off")
    }

    fun write(): JSONObject =
        JSONObject().put("favorite", favorite).put("shuffle", shuffle).put("repeat", repeat)

    companion object {
        fun of(said: JSONObject) = Modes(
            if (said.has("favorite")) said.optBoolean("favorite") else null,
            said.optBoolean("shuffle"),
            said.optString("repeat", "off"),
        )
    }
}

/** Something that plays with one press */
data class Tile(val id: String, val title: String, val text: String, val cover: String) {
    val favorites get() = id == "list:favorites/"

    fun write(): JSONObject = JSONObject().put("id", id).put("title", title).put("text", text).put("cover", cover)

    companion object {
        /** A cover is also the name of its file */
        private val NAME = Regex("[\\w-]+")

        fun of(said: JSONObject) = Tile(
            said.getString("id"), said.getString("title"), said.optString("text"),
            said.optString("cover").takeIf(NAME::matches).orEmpty(),
        )

        fun all(said: JSONArray) = List(said.length()) { of(said.getJSONObject(it)) }
    }
}

/**
 * What the widgets show when Surco is closed, also after restarting the phone. It is only written while there is a
 * widget, and nothing of it stays when who listens logs out.
 *
 * What it has is of the main thread. The files, of `work`
 */
class Memory private constructor(private val folder: File) {
    private val words = File(folder, "state.json")
    private val song = File(folder, "song")
    private val covers = File(folder, "covers")

    var last: Playing? = null
        private set
    var modes: Modes? = null
    var shelf = listOf<Tile>()
        private set

    /** The page has already said what goes in the shelf, or that nobody is inside */
    var asked = false
        private set

    /** Nobody is inside */
    var closed = false
        private set

    init {
        try {
            val said = JSONObject(words.readText())

            last = said.optJSONObject("last")?.let(Playing::of)
            modes = said.optJSONObject("modes")?.let(Modes::of)
            shelf = Tile.all(said.getJSONArray("shelf"))
            asked = said.optBoolean("asked")
            closed = said.optBoolean("closed")
        } catch (_: IOException) {
            // There is nothing yet
        } catch (_: JSONException) {
            // It was left in the middle
        }
    }

    /** It is written as paused: when it is read again, nothing plays */
    fun keep(now: Playing) {
        last = now
        closed = false
        save()
    }

    fun keep(now: Playing, image: Bitmap?) {
        keep(now)
        work.execute {
            folder.mkdirs()
            song.outputStream().use { image?.compress(Bitmap.CompressFormat.WEBP_LOSSY, 90, it) }
        }
    }

    fun keep(image: ByteArray) = work.execute {
        folder.mkdirs()
        song.writeBytes(image)
    }

    fun keep(tiles: List<Tile>) {
        shelf = tiles
        asked = true
        closed = false
        save()
        work.execute {
            val used = tiles.map { it.cover }

            covers.listFiles()?.filter { it.name !in used }?.forEach(File::delete)
        }
    }

    fun save() {
        val said = JSONObject()
            .put("last", last?.write())
            .put("modes", modes?.write())
            .put("shelf", JSONArray(shelf.map(Tile::write)))
            .put("asked", asked)
            .put("closed", closed)
            .toString()

        work.execute {
            folder.mkdirs()
            words.writeText(said)
        }
    }

    /** Nobody is inside, or there are no widgets */
    fun forget(closed: Boolean) {
        last = null
        modes = null
        shelf = listOf()
        asked = closed
        this.closed = closed
        work.execute { folder.deleteRecursively() }

        if (closed) {
            save()
        }
    }

    // From here on, only in `work`

    fun songCover(): Bitmap? = BitmapFactory.decodeFile(song.path)

    fun cover(id: String): Bitmap? = if (id.isEmpty()) null else BitmapFactory.decodeFile(File(covers, id).path)

    fun has(id: String) = File(covers, id).exists()

    /** Small: it is never seen big */
    fun keepCover(id: String, image: ByteArray) {
        val whole = BitmapFactory.decodeByteArray(image, 0, image.size) ?: return

        covers.mkdirs()
        File(covers, id).outputStream().use {
            Bitmap.createScaledBitmap(whole, SIDE, SIDE, true).compress(Bitmap.CompressFormat.WEBP_LOSSY, 88, it)
        }
    }

    companion object {
        private const val SIDE = 256

        /** Reads, writes and draws, one thing after the other */
        val work = Executors.newSingleThreadExecutor()

        private var one: Memory? = null

        fun of(context: Context) = one ?: Memory(File(context.noBackupFilesDir, "widgets")).also { one = it }
    }
}
