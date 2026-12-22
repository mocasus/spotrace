package id.spotrace.companion;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.List;

public class SpotMediaListenerService extends NotificationListenerService {
    private static final String SPOTIFY_PKG = "com.spotify.music";

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        refreshFromSessions();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !SPOTIFY_PKG.equals(sbn.getPackageName())) return;

        // Also capture MediaSession.Token from Notification.EXTRA_MEDIA_SESSION when available
        Bundle extras = sbn.getNotification() != null ? sbn.getNotification().extras : null;
        if (extras != null) {
            try {
                MediaSession.Token token = Build.VERSION.SDK_INT >= 33
                    ? extras.getParcelable(Notification.EXTRA_MEDIA_SESSION, MediaSession.Token.class)
                    : extras.getParcelable(Notification.EXTRA_MEDIA_SESSION);
                if (token != null) {
                    SpotStateHolder.spotifyToken = token;
                }
            } catch (Exception ignored) {
            }
        }

        if (!refreshFromSessions() && extras != null) {
            CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence text = extras.getCharSequence(Notification.EXTRA_TEXT);
            if (title != null) SpotStateHolder.trackTitle = title.toString();
            if (text != null) SpotStateHolder.trackArtist = text.toString();
            SpotStateHolder.notifyListeners(this);
        }
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (sbn == null || !SPOTIFY_PKG.equals(sbn.getPackageName())) return;
        refreshFromSessions();
    }

    public boolean refreshFromSessions() {
        try {
            MediaSessionManager mgr = (MediaSessionManager) getSystemService(Context.MEDIA_SESSION_SERVICE);
            if (mgr == null) return false;
            ComponentName cn = new ComponentName(this, SpotMediaListenerService.class);
            List<MediaController> controllers = mgr.getActiveSessions(cn);
            boolean foundSpotify = false;

            for (MediaController mc : controllers) {
                String pkg = mc.getPackageName();
                if (!SPOTIFY_PKG.equals(pkg) && !"com.spotify.lite".equals(pkg)) continue;
                foundSpotify = true;
                SpotStateHolder.spotifyToken = mc.getSessionToken();
                SpotStateHolder.detectionSource = "media_session";

                PlaybackState ps = mc.getPlaybackState();
                boolean playing = ps != null && (
                    ps.getState() == PlaybackState.STATE_PLAYING
                    || ps.getState() == PlaybackState.STATE_BUFFERING
                );
                SpotStateHolder.isPlaying = playing;
                if (playing) SpotStateHolder.lastPlayingAtMs = System.currentTimeMillis();

                MediaMetadata meta = mc.getMetadata();
                if (meta != null) {
                    String title = meta.getString(MediaMetadata.METADATA_KEY_TITLE);
                    if (title == null || title.trim().isEmpty()) {
                        title = meta.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE);
                    }
                    String artist = meta.getString(MediaMetadata.METADATA_KEY_ARTIST);
                    if (artist == null || artist.trim().isEmpty()) {
                        artist = meta.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST);
                    }
                    if (artist == null || artist.trim().isEmpty()) {
                        artist = meta.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE);
                    }
                    String album = meta.getString(MediaMetadata.METADATA_KEY_ALBUM);
                    if (title != null && !title.trim().isEmpty()) SpotStateHolder.trackTitle = title.trim();
                    if (artist != null && !artist.trim().isEmpty()) SpotStateHolder.trackArtist = artist.trim();
                    if (album != null && !album.trim().isEmpty()) SpotStateHolder.trackAlbum = album.trim();
                }
                break;
            }

            if (!foundSpotify) {
                SpotStateHolder.isPlaying = false;
            }
            SpotStateHolder.notifyListeners(this);
            return foundSpotify;
        } catch (SecurityException ignored) {
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }
}
