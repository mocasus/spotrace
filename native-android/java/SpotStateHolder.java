package id.spotrace.companion;

import android.content.Context;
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

    public static JSObject toJSObject(Context ctx) {
        JSObject obj = new JSObject();
        obj.put("serviceRunning", serviceRunning);
        obj.put("hasNotificationAccess", hasNotificationAccess(ctx));
        obj.put("isPlaying", isPlaying);
        obj.put("isOnline", isOnline);
        obj.put("trackTitle", trackTitle != null ? trackTitle : "");
        obj.put("trackArtist", trackArtist != null ? trackArtist : "");
        obj.put("trackAlbum", trackAlbum != null ? trackAlbum : "");
        obj.put("batteryPct", batteryPct);
        obj.put("batteryTempC", Math.round(batteryTempC * 10.0) / 10.0);
        obj.put("isCharging", isCharging);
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
