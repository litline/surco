package dev.xuty.surco.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.media.session.MediaSession
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.support.v4.media.MediaBrowserCompat.MediaItem
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Base64
import androidx.media.MediaBrowserServiceCompat
import androidx.media.utils.MediaConstants
import org.json.JSONObject

/**
 * What is playing, for the lock screen, the headphones and the car. The sound is of a page: this only tells Android that
 * there is some, and so it neither stops the app nor takes the network away from it.
 *
 * The car also looks here for what there is to play. What it finds is also of the page: `Pages`
 */
class PlayerService : MediaBrowserServiceCompat() {
    private val session by lazy { MediaSessionCompat(this, "Surco") }
    private val awake by lazy {
        getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "surco:player")
    }
    private val hands = Handler(Looper.getMainLooper())

    /** Android has to see the notice before this can be stopped */
    private var shown = false

    /** The car could not see something: it has to look again */
    private var failed = false

    private val outside = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = when (intent.action) {
            // The headphones were taken off: nobody wants the rest of the bus to listen
            AudioManager.ACTION_AUDIO_BECOMING_NOISY -> press("pause")
            // Nobody has moved the widgets while they were not seen
            Intent.ACTION_SCREEN_ON -> Widgets.draw(context)
            else -> press(intent.action!!.removePrefix(PRESSED))
        }
    }

    override fun onCreate() {
        super.onCreate()
        session.setCallback(
            object : MediaSessionCompat.Callback() {
                override fun onPlay() = if (current == null) look(this@PlayerService, null, null) else press("play")
                override fun onPause() = press("pause")
                override fun onStop() = press("pause")
                override fun onSkipToNext() = press("next")
                override fun onSkipToPrevious() = press("previous")
                override fun onSeekTo(position: Long) = press("seek", position / 1000.0)
                override fun onPlayFromMediaId(id: String, extras: Bundle?) =
                    start(this@PlayerService, JSONObject().put("type", "play").put("item", id))

                override fun onPlayFromSearch(text: String?, extras: Bundle?) =
                    look(this@PlayerService, text, extras)
            },
        )
        session.setPlaybackState(state(PlaybackStateCompat.STATE_NONE).build())
        session.isActive = true
        sessionToken = session.sessionToken
        registerReceiver(
            outside,
            IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY).apply {
                addAction(Intent.ACTION_SCREEN_ON)
                BUTTONS.forEach { addAction(PRESSED + it) }
            },
            RECEIVER_NOT_EXPORTED,
        )
        running = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        // Android wants the notice at once, whatever has happened since it was asked
        show()

        if (current == null) {
            rest()
        }

        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = null
        current = null
        hands.removeCallbacksAndMessages(null)
        unregisterReceiver(outside)
        session.release()
        Pages.leave()
        sleep()
    }

    /** Closing the app from the list of recent ones closes its page, and with it the sound. The other one goes on */
    override fun onTaskRemoved(intent: Intent?) {
        if (Pages.inWindow) {
            stop()
        }
    }

    // What the car looks at

    override fun onGetRoot(client: String, uid: Int, hints: Bundle?): BrowserRoot? {
        // Android asks for the last thing that played each time that the phone starts: it is not worth opening a page
        if (!isTrusted(this, uid) || hints?.getBoolean(BrowserRoot.EXTRA_RECENT) == true) {
            return null
        }

        return BrowserRoot(
            ROOT,
            Bundle().apply {
                putBoolean(MediaConstants.BROWSER_SERVICE_EXTRAS_KEY_SEARCH_SUPPORTED, true)
                putInt(
                    MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_BROWSABLE,
                    MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM,
                )
                putInt(
                    MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_PLAYABLE,
                    MediaConstants.DESCRIPTION_EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM,
                )
            },
        )
    }

    override fun onLoadChildren(place: String, result: Result<List<MediaItem>>) {
        if (place == ROOT) {
            result.sendResult(TABS.map { (id, name, icon) -> item(id, getString(name), null, drawing(icon), true) })
        } else {
            bring(JSONObject().put("type", "browse").put("place", place), result)
        }
    }

    override fun onSearch(text: String, extras: Bundle?, result: Result<List<MediaItem>>) =
        bring(JSONObject().put("type", "find").put("text", text), result)

    private fun bring(question: JSONObject, result: Result<List<MediaItem>>) {
        result.detach()
        Pages.ask(this, question) { answer ->
            val items = answer?.optJSONArray("items")

            if (items == null) {
                fail(answer)
                result.sendResult(null)
            } else {
                if (session.controller.playbackState?.state == PlaybackStateCompat.STATE_ERROR) {
                    session.setPlaybackState(state(PlaybackStateCompat.STATE_NONE).build())
                }

                result.sendResult(List(items.length()) { draw(items.getJSONObject(it)) })
            }
        }
    }

    private fun draw(one: JSONObject): MediaItem {
        val id = one.getString("id")
        val cover = one.optString("cover")

        return item(
            id,
            one.getString("title"),
            one.optString("text"),
            when {
                cover.isNotEmpty() -> Covers.uri(this, cover)
                id.endsWith(SHUFFLED) -> drawing(R.drawable.surco_shuffle)
                else -> null
            },
            one.optBoolean("opens"),
            one.optString("group"),
        )
    }

    private fun item(id: String, title: String, text: String?, icon: Uri?, opens: Boolean, group: String = "") =
        MediaItem(
            MediaDescriptionCompat.Builder()
                .setMediaId(id)
                .setTitle(title)
                .setSubtitle(text)
                .setIconUri(icon)
                .setExtras(
                    Bundle().apply {
                        if (group.isNotEmpty()) {
                            putString(MediaConstants.DESCRIPTION_EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, group)
                        }
                    },
                )
                .build(),
            if (opens) MediaItem.FLAG_BROWSABLE else MediaItem.FLAG_PLAYABLE,
        )

    private fun drawing(id: Int): Uri = Uri.Builder()
        .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
        .authority(packageName)
        .appendPath(resources.getResourceTypeName(id))
        .appendPath(resources.getResourceEntryName(id))
        .build()

    /** The page says why, in its words. What is already playing goes on */
    private fun fail(answer: JSONObject?) {
        failed = true

        if (current?.waiting == true) {
            rest()
        }

        if (current == null) {
            session.setPlaybackState(
                state(PlaybackStateCompat.STATE_ERROR)
                    .setErrorMessage(
                        if (answer?.optString("error") == "login") {
                            PlaybackStateCompat.ERROR_CODE_AUTHENTICATION_EXPIRED
                        } else {
                            PlaybackStateCompat.ERROR_CODE_APP_ERROR
                        },
                        answer?.optString("text")?.ifEmpty { null } ?: getString(R.string.surco_silent),
                    )
                    .build(),
            )
        }
    }

    // What is playing

    private fun state(state: Int, seconds: Double = 0.0) = PlaybackStateCompat.Builder()
        .setActions(
            PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or
                PlaybackStateCompat.ACTION_PLAY_PAUSE or PlaybackStateCompat.ACTION_STOP or
                PlaybackStateCompat.ACTION_SKIP_TO_NEXT or PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
                PlaybackStateCompat.ACTION_SEEK_TO or PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID or
                PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH,
        )
        .setState(state, (seconds * 1000).toLong(), 1f)

    private fun paint(now: Playing) {
        session.setMetadata(
            MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, now.title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, now.artist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, now.album)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, (now.duration * 1000).toLong())
                .putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, cover)
                .build(),
        )
        session.setPlaybackState(
            state(
                when {
                    now.waiting -> PlaybackStateCompat.STATE_BUFFERING
                    now.playing -> PlaybackStateCompat.STATE_PLAYING
                    else -> PlaybackStateCompat.STATE_PAUSED
                },
                now.position,
            ).build(),
        )
    }

    private fun show() {
        val now = current ?: Playing()

        paint(now)
        startForeground(NOTICE, draw(now), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        shown = true
        hands.removeCallbacksAndMessages(null)

        if (now.playing) {
            if (!awake.isHeld) {
                awake.acquire()
            }
        } else {
            sleep()
            // Long enough to answer a call. After that, it is a notice that nobody asked for
            hands.postDelayed({ rest() }, PATIENCE)
        }
    }

    private fun sleep() {
        if (awake.isHeld) {
            awake.release()
        }
    }

    /** Nothing plays. The car may still be looking, and then this is still here */
    private fun rest() {
        current = null
        shown = false
        hands.removeCallbacksAndMessages(null)
        sleep()
        session.setPlaybackState(state(PlaybackStateCompat.STATE_STOPPED).build())
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        Widgets.draw(this)
    }

    private fun draw(now: Playing): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.surco_player), NotificationManager.IMPORTANCE_LOW),
        )
        val open = packageManager.getLaunchIntentForPackage(packageName)

        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.surco_notice)
            .setLargeIcon(cover)
            .setContentTitle(now.title)
            .setContentText(now.artist)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(now.playing)
            .setStyle(
                Notification.MediaStyle()
                    .setMediaSession(session.sessionToken.token as MediaSession.Token)
                    .setShowActionsInCompactView(0, 1, 2),
            )
            .addAction(button(android.R.drawable.ic_media_previous, R.string.surco_previous, "previous"))
            .addAction(
                if (now.playing) {
                    button(android.R.drawable.ic_media_pause, R.string.surco_pause, "pause")
                } else {
                    button(android.R.drawable.ic_media_play, R.string.surco_play, "play")
                },
            )
            .addAction(button(android.R.drawable.ic_media_next, R.string.surco_next, "next"))
            .build()
    }

    /** Not to the service: any application can start it now, and these are only of this notice */
    private fun button(icon: Int, name: Int, action: String): Notification.Action {
        val intent = Intent(PRESSED + action).setPackage(packageName)
        val pending = PendingIntent.getBroadcast(this, 0, intent, PendingIntent.FLAG_IMMUTABLE)

        return Notification.Action.Builder(Icon.createWithResource(this, icon), getString(name), pending).build()
    }

    companion object {
        private const val CHANNEL = "player"
        private const val NOTICE = 3
        private const val PRESSED = "dev.xuty.surco.press."
        private const val PATIENCE = 10 * 60_000L

        /** ms until a page that was going to play something says that it plays */
        private const val SETTLING = 10_000L
        private val BUTTONS = listOf("previous", "play", "pause", "next")

        // The page knows them by these names: `src/ssr/app/car/car.store.ts`
        private const val ROOT = "surco"
        private const val SHUFFLED = "/*"
        private val TABS = listOf(
            Triple("home", R.string.surco_home, R.drawable.surco_home),
            Triple("list:favorites", R.string.surco_favorites, R.drawable.surco_favorites),
            Triple("lists", R.string.surco_lists, R.drawable.surco_lists),
            Triple("downloads", R.string.surco_downloaded, R.drawable.surco_downloaded),
        )

        private var current: Playing? = null
        private var running: PlayerService? = null
        private var cover: Bitmap? = null

        /** Who is told what was pressed, when there is a window */
        var onPress: (action: String, seconds: Double?) -> Unit = { _, _ -> }

        /** The page has to go on, although nobody sees it */
        val wanted get() = current != null
        val playing get() = current?.playing == true

        /** What the widgets show */
        val now get() = current
        val image get() = cover

        /** The last thing that the page said, for a widget that arrives later */
        var told: Playing? = null
            private set

        /** Nobody is inside anymore */
        fun forget() {
            cover = null
            told = null
        }

        /** It plays, it is going to, or the car is looking */
        val here get() = running != null || current != null

        private fun press(action: String, seconds: Double? = null) =
            if (Pages.inWindow) onPress(action, seconds) else Pages.press(action, seconds)

        /** In a widget, which is still there when nothing plays. Then it goes on with the last thing, or its neighbour */
        fun pressInWidget(context: Context, action: String) = when {
            current != null -> press(action)
            action == "pause" -> Widgets.draw(context)
            else -> start(context, JSONObject().put("type", "say").put("text", "").put("then", action.takeIf { it != "play" }))
        }

        /** What somebody has said. Without words, anything: the page goes on with the last thing that played */
        fun look(context: Context, text: String?, extras: Bundle?) {
            val words = text?.ifBlank { null } ?: WORDS.firstNotNullOfOrNull { extras?.getString(it)?.ifBlank { null } }

            start(context, JSONObject().put("type", "say").put("text", words.orEmpty()))
        }

        private val WORDS = listOf(
            MediaStore.EXTRA_MEDIA_TITLE,
            MediaStore.EXTRA_MEDIA_ALBUM,
            MediaStore.EXTRA_MEDIA_PLAYLIST,
            MediaStore.EXTRA_MEDIA_ARTIST,
        )

        /** The same thing, in another page. Until it is there, nothing has changed */
        fun goOn(context: Context) {
            current?.waiting = true
            look(context, null, null)
        }

        /**
         * The page has to play something. Android only lets this start for some seconds after somebody pressed it, and a
         * page that has to open needs more: the notice goes first
         */
        fun start(context: Context, question: JSONObject, title: String = "", artist: String = "") {
            if (!playing) {
                current = Playing().apply {
                    this.title = title
                    this.artist = artist
                    playing = true
                    waiting = true
                }
                Widgets.draw(context)

                try {
                    context.startForegroundService(Intent(context, PlayerService::class.java))
                } catch (_: IllegalStateException) {
                    // It was not somebody who pressed it
                    current = null
                    Widgets.draw(context)
                    return
                }
            }

            Pages.ask(context, question) { answer ->
                if (answer?.optBoolean("done") != true) {
                    Widgets.fail(context, answer)
                    running?.fail(answer)
                } else {
                    // What the page says of its sound comes by another way, and later: until then, it is still waiting
                    current?.takeIf { it.waiting }?.let { asked ->
                        Handler(Looper.getMainLooper()).postDelayed({ if (current === asked) stop() }, SETTLING)
                    }
                }
            }
        }

        /** What the page says that plays, or nothing */
        fun tell(context: Context, now: Playing?) {
            val service = running

            // It only comes with a new song. An empty one says that it has none
            now?.cover?.let { image ->
                val bytes = Base64.decode(image, Base64.DEFAULT)

                cover = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                Widgets.keep(context, bytes)
            }

            // One that has just opened says what it had. Somebody has asked for something else
            if (now?.playing != true && current?.waiting == true) {
                return
            }

            if (now == null) {
                stop()
                Widgets.draw(context)
                return
            }

            told = now
            Widgets.hear(context, now)

            // To pause before having played is nothing that the phone has to know. The car shows it
            if (!now.playing && service?.shown != true) {
                service?.paint(now)
                return
            }

            val starting = current != null && service?.shown != true

            current = now

            if (service?.shown == true) {
                service.show()
            } else if (!starting) {
                context.startForegroundService(Intent(context, PlayerService::class.java))
            }

            Widgets.draw(context)
        }

        /** There is a page again: what the car could not see may be there now */
        fun renew() {
            running?.takeIf { it.failed }?.run {
                failed = false
                TABS.forEach { (id) -> notifyChildrenChanged(id) }
            }
        }

        /** One that is still starting sees that there is nothing, and stops by itself */
        fun stop() {
            current = null
            running?.run {
                session.setMetadata(null)

                if (shown) {
                    rest()
                }
            }
        }
    }
}
