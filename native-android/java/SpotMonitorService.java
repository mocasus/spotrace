package id.spotrace.companion;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class SpotMonitorService extends Service {
    public static final String PREFS_NAME = "spotrace_guard_prefs";
    private static final String CHANNEL_ID = "spotrace_guard_channel";
    private static final int NOTIF_ID = 7042;
    private static final String SPOTIFY_PKG = "com.spotify.music";
    private static final long TICK_MS = 10000L;
    private static final long ALERT_COOLDOWN_MS = 5 * 60 * 1000L;
    private static final long AUTO_RESUME_COOLDOWN_MS = 60 * 1000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService netExecutor = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock wakeLock;

    private long stoppedSinceMs = 0L;
    private long offlineSinceMs = 0L;
    private long lastStopAlertMs = 0L;
    private long lastTempAlertMs = 0L;
    private boolean alertedStop = false;

    private final BroadcastReceiver batteryReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
            int tempTenths = intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 300);
            int status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            if (level >= 0 && scale > 0) {
                SpotStateHolder.batteryPct = Math.round((level * 100f) / scale);
            }
            SpotStateHolder.batteryTempC = tempTenths / 10.0;
            SpotStateHolder.isCharging =
                status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL;
        }
    };

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            pollStateAndEvaluateAlerts();
            handler.postDelayed(this, TICK_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        Notification notif = buildNotification("Memulai pemantauan Spotify 24/7...");
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIF_ID, notif);
        }

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SpotRace::GuardWakeLock");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire();
        }

        registerReceiver(batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        SpotStateHolder.serviceRunning = true;
        handler.post(ticker);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SpotStateHolder.serviceRunning = true;
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        try {
            unregisterReceiver(batteryReceiver);
        } catch (Exception ignored) {
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        netExecutor.shutdownNow();
        SpotStateHolder.serviceRunning = false;
        SpotStateHolder.notifyListeners(this);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void pollStateAndEvaluateAlerts() {
        boolean online = isDeviceOnline();
        SpotStateHolder.isOnline = online;
        pollSpotifyMediaSession();
        SpotStateHolder.notifyListeners(this);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("enabled", true);
        String botToken = prefs.getString("botToken", "").trim();
        String chatId = prefs.getString("chatId", "").trim();
        int stopAlertSec = prefs.getInt("stopAlertSec", 60);
        double tempAlertC = prefs.getFloat("tempAlertC", 42f);
        boolean notifyRecovery = prefs.getBoolean("notifyRecovery", true);
        boolean autoResumeEnabled = prefs.getBoolean("autoResumeEnabled", true);
        int autoResumeDelaySec = Math.max(15, prefs.getInt("autoResumeDelaySec", 25));
        String displayName = prefs.getString("displayName", "SpotRace");

        long now = System.currentTimeMillis();

        // Safe MediaSession Auto-Resume Watchdog (standard Bluetooth-style PLAY key; online & cool temp only)
        if (autoResumeEnabled
            && online
            && !SpotStateHolder.isPlaying
            && SpotStateHolder.batteryTempC < tempAlertC
            && SpotStateHolder.hasNotificationAccess(this)) {
            if (stoppedSinceMs == 0L) stoppedSinceMs = now;
            long downSec = (now - stoppedSinceMs) / 1000L;
            if (downSec >= autoResumeDelaySec && now - SpotStateHolder.lastAutoResumeAtMs >= AUTO_RESUME_COOLDOWN_MS) {
                boolean sent = SpotStateHolder.sendMediaAction(this, "play");
                if (sent) {
                    SpotStateHolder.autoResumeCount += 1;
                    SpotStateHolder.lastAutoResumeAtMs = now;
                    SpotStateHolder.notifyListeners(this);
                }
            }
        }

        // Notification status line
        String statusLine = !online
            ? "Offline · Menunggu koneksi"
            : SpotStateHolder.isPlaying
                ? "Playing: " + (SpotStateHolder.trackTitle.isEmpty() ? "Spotify" : SpotStateHolder.trackTitle)
                : "Paused / Standby";
        String fullText = statusLine + " · " + SpotStateHolder.batteryPct + "% · "
            + String.format(java.util.Locale.US, "%.1f°C", SpotStateHolder.batteryTempC);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIF_ID, buildNotification(fullText));

        if (!enabled || botToken.isEmpty() || chatId.isEmpty()) return;

        // Track stopped / offline alerts
        if (!online) {
            if (offlineSinceMs == 0L) offlineSinceMs = now;
        } else {
            offlineSinceMs = 0L;
        }

        if (!SpotStateHolder.isPlaying || !online) {
            if (stoppedSinceMs == 0L) stoppedSinceMs = now;
            long downSec = (now - stoppedSinceMs) / 1000L;
            if (downSec >= stopAlertSec && (!alertedStop || now - lastStopAlertMs >= ALERT_COOLDOWN_MS)) {
                alertedStop = true;
                lastStopAlertMs = now;
                String reason = !online ? "HP OFFLINE" : "Spotify BERHENTI / PAUSE";
                sendTelegramAsync(
                    botToken,
                    chatId,
                    "⚠️ [" + displayName + "] " + reason + " selama " + downSec + " detik.\n"
                        + "Lagu terakhir: " + (SpotStateHolder.trackTitle.isEmpty() ? "-" : SpotStateHolder.trackTitle) + "\n"
                        + "Baterai: " + SpotStateHolder.batteryPct + "% ("
                        + String.format(java.util.Locale.US, "%.1f°C", SpotStateHolder.batteryTempC) + ")"
                );
            }
        } else {
            if (alertedStop && notifyRecovery) {
                sendTelegramAsync(
                    botToken,
                    chatId,
                    "✅ [" + displayName + "] Spotify kembali PLAYING & Online!\n"
                        + "Lagu: " + (SpotStateHolder.trackTitle.isEmpty() ? "Spotify" : SpotStateHolder.trackTitle)
                );
            }
            stoppedSinceMs = 0L;
            alertedStop = false;
        }

        // Overheat safety alert
        if (SpotStateHolder.batteryTempC >= tempAlertC && now - lastTempAlertMs >= ALERT_COOLDOWN_MS) {
            lastTempAlertMs = now;
            sendTelegramAsync(
                botToken,
                chatId,
                "🌡️ [" + displayName + "] Peringatan suhu baterai tinggi: "
                    + String.format(java.util.Locale.US, "%.1f°C", SpotStateHolder.batteryTempC)
                    + " (" + SpotStateHolder.batteryPct + "%). Sebaiknya lepas charger / dinginkan HP!"
            );
        }
    }

    private void pollSpotifyMediaSession() {
        try {
            if (!SpotStateHolder.hasNotificationAccess(this)) return;
            MediaSessionManager mgr = (MediaSessionManager) getSystemService(Context.MEDIA_SESSION_SERVICE);
            if (mgr == null) return;
            ComponentName cn = new ComponentName(this, SpotMediaListenerService.class);
            List<MediaController> controllers = mgr.getActiveSessions(cn);
            boolean found = false;
            for (MediaController mc : controllers) {
                if (!SPOTIFY_PKG.equals(mc.getPackageName())) continue;
                found = true;
                SpotStateHolder.spotifyToken = mc.getSessionToken();
                PlaybackState ps = mc.getPlaybackState();
                boolean playing = ps != null && ps.getState() == PlaybackState.STATE_PLAYING;
                SpotStateHolder.isPlaying = playing;
                if (playing) SpotStateHolder.lastPlayingAtMs = System.currentTimeMillis();
                MediaMetadata meta = mc.getMetadata();
                if (meta != null) {
                    String title = meta.getString(MediaMetadata.METADATA_KEY_TITLE);
                    String artist = meta.getString(MediaMetadata.METADATA_KEY_ARTIST);
                    String album = meta.getString(MediaMetadata.METADATA_KEY_ALBUM);
                    if (title != null) SpotStateHolder.trackTitle = title;
                    if (artist != null) SpotStateHolder.trackArtist = artist;
                    if (album != null) SpotStateHolder.trackAlbum = album;
                }
                break;
            }
            if (!found) {
                SpotStateHolder.isPlaying = false;
            }
        } catch (Exception ignored) {
        }
    }

    private boolean isDeviceOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) {
            return false;
        }
    }

    private void sendTelegramAsync(String botToken, String chatId, String message) {
        netExecutor.execute(() -> {
            try {
                sendTelegramSync(botToken, chatId, message);
            } catch (Exception ignored) {
            }
        });
    }

    public static void sendTelegramSync(String botToken, String chatId, String message) throws Exception {
        String urlStr = "https://api.telegram.org/bot" + URLEncoder.encode(botToken, "UTF-8") + "/sendMessage";
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

        JSONObject body = new JSONObject();
        body.put("chat_id", chatId);
        body.put("text", message);

        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(bytes);
        }
        int code = conn.getResponseCode();
        conn.disconnect();
        if (code < 200 || code >= 300) {
            throw new Exception("Telegram HTTP " + code);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "SpotRace Guard 24/7",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Menjaga pemantauan status Spotify, suhu baterai, dan alert Telegram.");
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, flags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        return builder
            .setContentTitle("SpotRace Guard 24/7")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(true)
            .setContentIntent(pi)
            .build();
    }
}
