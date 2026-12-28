package dev.xuty.surco.android

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Binder
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Base64
import android.util.LruCache
import org.json.JSONObject
import java.io.FileNotFoundException
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** The car only draws images that are in the phone. The page brings them, also without network, and nothing is written */
class Covers : ContentProvider() {
    private val kept = object : LruCache<String, ByteArray>(MOST) {
        override fun sizeOf(id: String, image: ByteArray) = image.size
    }

    override fun onCreate() = true

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val id = uri.lastPathSegment.orEmpty()

        if (mode != "r" || !isTrusted(context!!, Binder.getCallingUid())) {
            throw SecurityException("Only the system and the car can see the covers")
        }

        val image = kept[id] ?: bring(id)?.also { kept.put(id, it) } ?: throw FileNotFoundException(id)

        return openPipeHelper(uri, TYPE, null, image) { output, _, _, _, bytes ->
            try {
                // Android closes it
                FileOutputStream(output.fileDescriptor).write(bytes)
            } catch (_: IOException) {
                // Whoever asked for it has gone
            }
        }
    }

    /** This is not the main thread, which is the one that talks with the page */
    private fun bring(id: String): ByteArray? {
        val image = CompletableFuture<ByteArray?>()

        Handler(Looper.getMainLooper()).post {
            Pages.ask(context!!, JSONObject().put("type", "cover").put("cover", id)) { answer ->
                image.complete(answer?.optString("image")?.ifEmpty { null }?.let { Base64.decode(it, Base64.DEFAULT) })
            }
        }

        return try {
            image.get(PATIENCE, TimeUnit.SECONDS)
        } catch (_: Exception) {
            null
        }
    }

    override fun getType(uri: Uri) = TYPE

    override fun query(uri: Uri, columns: Array<String>?, where: String?, values: Array<String>?, order: String?) = null

    override fun insert(uri: Uri, values: ContentValues?) = null

    override fun update(uri: Uri, values: ContentValues?, where: String?, args: Array<String>?) = 0

    override fun delete(uri: Uri, where: String?, args: Array<String>?) = 0

    companion object {
        private const val TYPE = "image/webp"

        /** Bytes, for some hundreds of them */
        private const val MOST = 12 * 1024 * 1024

        /** Seconds */
        private const val PATIENCE = 15L

        fun uri(context: Context, id: String): Uri =
            Uri.Builder().scheme("content").authority("${context.packageName}.covers").appendPath(id).build()
    }
}
