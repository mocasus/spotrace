package id.spotrace.companion;

import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.session.MediaController;
import android.media.session.MediaSession;
import android.view.KeyEvent;

import com.getcapacitor.JSObject;

import java.util.concurrent.CopyOnWriteArraySet;

public final class SpotStateHolder {
    public interface Listener {
        void onChanged(JSObject snapshot);
    }

    private static final CopyOnWriteArraySet<Listener> LISTENERS = new CopyOnWriteArraySet<>();

    public static volatile boolean serviceRunning = false;
    public static volatile boolean isPlaying = false;
    public static volatile boolean isOnline = true;
    public static volatile String trackTitle = "";
    public static volatile String trackArtist = "";
    public static volatile String trackAlbum = "";
    public static volatile int batteryPct = 100;
    public static volatile double batteryTempC = 30.0;
    public static volatile boolean isCharging = false;
    public static volatile long lastPlayingAtMs = 0L;
    public static volatile long lastBroadcastAtMs = 0L;
    public static volatile String detectionSource = "none"; // media_session | broadcast | none
    public static volatile MediaSession.Token spotifyToken = null;
    public static volatile int autoResumeCount = 0;
    public static volatile long lastAutoResumeAtMs = 0L;
    public static volatile boolean pendingOledLaunch = false;
    public static volatile String tgStatus = "idle"; // idle | polling | error
    public static volatile String tgBotUsername = "";
    public static volatile String tgLastError = "";
    public static volatile String tgLastCommand = "";
    public static volatile String tgLastFromChat = "";
    public static volatile int tgPollCount = 0;

    private SpotStateHolder() {}

    public static void addListener(Listener listener) {
        if (listener != null) LISTENERS.add(listener);
    }

    public static void removeListener(Listener listener) {
        if (listener != null) LISTENERS.remove(listener);
    }

    public static boolean hasNotificationAccess(Context ctx) {
        if (ctx == null) return false;
        String pkg = ctx.getPackageName();
        String enabled = android.provider.Settings.Secure.getString(
            ctx.getContentResolver(),
            "enabled_notification_listeners"
        );
        return enabled != null && enabled.contains(pkg);
    }

    public static boolean hasBroadcastSignal() {
        return lastBroadcastAtMs > 0L && (System.currentTimeMillis() - lastBroadcastAtMs) < 12 * 60 * 60 * 1000L;
    }

    public static boolean canMonitorSpotify(Context ctx) {
        return hasNotificationAccess(ctx) || hasBroadcastSignal();
    }

    public static boolean launchSpotifyApp(Context ctx) {
        if (ctx == null) return false;
        try {
            Intent intent = ctx.getPackageManager().getLaunchIntentForPackage("com.spotify.music");
            if (intent == null) return false;
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean launchSpotRaceOled(Context ctx) {
        if (ctx == null) return false;
        try {
            pendingOledLaunch = true;
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.putExtra("open_oled", true);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            ctx.startActivity(intent);
            notifyListeners(ctx);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean sendMediaAction(Context ctx, String action) {
        if (ctx == null || action == null) return false;
        try {
            MediaSession.Token tok = spotifyToken;
            if (tok != null) {
                MediaController mc = new MediaController(ctx, tok);
                MediaController.TransportControls tc = mc.getTransportControls();
                switch (action) {
                    case "play":
                        tc.play();
                        return true;
                    case "pause":
                        tc.pause();
                        return true;
                    case "next":
                        tc.skipToNext();
                        return true;
                    case "prev":
                        tc.skipToPrevious();
                        return true;
                    default:
                        break;
                }
            }
        } catch (Exception ignored) {
        }

        // Fallback: standard Android Bluetooth-style media key event (works even WITHOUT NotificationListenerService!)
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            int keyCode;
            switch (action) {
                case "play":
                    keyCode = KeyEvent.KEYCODE_MEDIA_PLAY;
                    break;
                case "pause":
                    keyCode = KeyEvent.KEYCODE_MEDIA_PAUSE;
                    break;
                case "next":
                    keyCode = KeyEvent.KEYCODE_MEDIA_NEXT;
                    break;
                case "prev":
                    keyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
                    break;
                default:
                    return false;
            }
            am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
            am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyCode));
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static JSObject toJSObject(Context ctx) {
        JSObject obj = new JSObject();
        obj.put("serviceRunning", serviceRunning);
        obj.put("hasNotificationAccess", hasNotificationAccess(ctx));
        obj.put("hasBroadcastSignal", hasBroadcastSignal());
        obj.put("canMonitorSpotify", canMonitorSpotify(ctx));
        obj.put("detectionSource", detectionSource);
        obj.put("isPlaying", isPlaying);
        obj.put("isOnline", isOnline);
        obj.put("trackTitle", trackTitle != null ? trackTitle : "");
        obj.put("trackArtist", trackArtist != null ? trackArtist : "");
        obj.put("trackAlbum", trackAlbum != null ? trackAlbum : "");
        obj.put("batteryPct", batteryPct);
        obj.put("batteryTempC", Math.round(batteryTempC * 10.0) / 10.0);
        obj.put("isCharging", isCharging);
        obj.put("autoResumeCount", autoResumeCount);
        obj.put("lastAutoResumeAtMs", lastAutoResumeAtMs);
        obj.put("pendingOledLaunch", pendingOledLaunch);
        obj.put("tgStatus", tgStatus != null ? tgStatus : "idle");
        obj.put("tgBotUsername", tgBotUsername != null ? tgBotUsername : "");
        obj.put("tgLastError", tgLastError != null ? tgLastError : "");
        obj.put("tgLastCommand", tgLastCommand != null ? tgLastCommand : "");
        obj.put("tgLastFromChat", tgLastFromChat != null ? tgLastFromChat : "");
        obj.put("tgPollCount", tgPollCount);
        return obj;
    }

    public static void notifyListeners(Context ctx) {
        JSObject snap = toJSObject(ctx);
        for (Listener listener : LISTENERS) {
            try {
                listener.onChanged(snap);
            } catch (Exception ignored) {
            }
        }
    }
}
