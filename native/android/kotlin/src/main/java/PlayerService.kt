package dev.xuty.surco.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Base64

/**
 * What is playing, for the lock screen and the headphones. The sound is of the page: this only tells Android that there
 * is some, and so it neither stops the app nor takes the network away from it
 */
class PlayerService : Service() {
    private val session by lazy { MediaSession(this, "Surco") }
    private val awake by lazy {
        getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "surco:player")
    }
    private val hands = Handler(Looper.getMainLooper())

    /** Android has to see the notice before this can be stopped */
    private var shown = false

    /** The headphones were taken off: nobody wants the rest of the bus to listen */
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = press("pause")
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        session.setCallback(
            object : MediaSession.Callback() {
                override fun onPlay() = press("play")
                override fun onPause() = press("pause")
                override fun onStop() = press("pause")
                override fun onSkipToNext() = press("next")
                override fun onSkipToPrevious() = press("previous")
                override fun onSeekTo(position: Long) = press("seek", position / 1000.0)
            },
        )
        session.isActive = true
        registerReceiver(unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), RECEIVER_NOT_EXPORTED)
        running = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        intent?.getStringExtra(PRESSED)?.let(::press)
        // Android wants the notice at once, whatever has happened since it was asked
        show()

        if (current == null) {
            stopSelf()
        }

        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = null
        hands.removeCallbacksAndMessages(null)
        unregisterReceiver(unplugged)
        session.release()

        if (awake.isHeld) {
            awake.release()
        }
    }

    /** Closing the app from the list of recent ones closes the page, and with it the sound */
    override fun onTaskRemoved(intent: Intent?) = stop()

    private fun show() {
        val now = current ?: Playing()

        session.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, now.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, now.artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, now.album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, (now.duration * 1000).toLong())
                .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover)
                .build(),
        )
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(
                    PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                        PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or
                        PlaybackState.ACTION_SEEK_TO,
                )
                .setState(
                    if (now.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                    (now.position * 1000).toLong(),
                    1f,
                )
                .build(),
        )
        startForeground(NOTICE, draw(now), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        shown = true
        hands.removeCallbacksAndMessages(null)

        if (now.playing) {
            if (!awake.isHeld) {
                awake.acquire()
            }
        } else {
            if (awake.isHeld) {
                awake.release()
            }

            // Long enough to answer a call. After that, it is a notice that nobody asked for
            hands.postDelayed({ stop() }, PATIENCE)
        }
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
                Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2),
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

    private fun button(icon: Int, name: Int, action: String): Notification.Action {
        val intent = Intent(this, PlayerService::class.java).setAction(action).putExtra(PRESSED, action)
        val pending = PendingIntent.getForegroundService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE)

        return Notification.Action.Builder(Icon.createWithResource(this, icon), getString(name), pending).build()
    }

    companion object {
        private const val CHANNEL = "player"
        private const val NOTICE = 3
        private const val PRESSED = "pressed"
        private const val PATIENCE = 10 * 60_000L

        private var current: Playing? = null
        private var running: PlayerService? = null
        private var cover: Bitmap? = null

        /** Who is told what was pressed */
        var onPress: (action: String, seconds: Double?) -> Unit = { _, _ -> }

        /** The page has to go on, although nobody sees it */
        val wanted get() = current != null

        private fun press(action: String, seconds: Double? = null) = onPress(action, seconds)

        fun tell(context: Context, now: Playing) {
            val service = running

            // It only comes with a new song. An empty one says that it has none
            now.cover?.let { image ->
                cover = Base64.decode(image, Base64.DEFAULT).let { BitmapFactory.decodeByteArray(it, 0, it.size) }
            }

            // To pause before having played is nothing that the phone has to know
            if (service == null && !now.playing) {
                return
            }

            val starting = current != null && service?.shown != true

            current = now

            if (service?.shown == true) {
                service.show()
            } else if (!starting) {
                context.startForegroundService(Intent(context, PlayerService::class.java))
            }
        }

        /** One that is still starting sees that there is nothing, and stops by itself */
        fun stop() {
            current = null
            running?.takeIf { it.shown }?.stopSelf()
        }
    }
}
