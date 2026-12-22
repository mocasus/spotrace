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
import android.media.AudioManager;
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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class SpotMonitorService extends Service {
    public static final String PREFS_NAME = "spotrace_guard_prefs";
    private static final String CHANNEL_ID = "spotrace_guard_channel";
    private static final int NOTIF_ID = 7042;
    private static final String SPOTIFY_PKG = "com.spotify.music";
    private static final long TICK_MS = 10000L;
    private static final long ALERT_COOLDOWN_MS = 5 * 60 * 1000L;
    private static final long AUTO_RESUME_COOLDOWN_MS = 60 * 1000L;

    private static final String SPOTIFY_LITE_PKG = "com.spotify.lite";
    private static final String SPOTIFY_META_CHANGED = "com.spotify.music.metadatachanged";
    private static final String SPOTIFY_PLAYBACK_CHANGED = "com.spotify.music.playbackstatechanged";
    private static final String SPOTIFY_QUEUE_CHANGED = "com.spotify.music.queuechanged";
    private static final String ANDROID_META_CHANGED = "com.android.music.metachanged";
    private static final String ANDROID_PLAYSTATE_CHANGED = "com.android.music.playstatechanged";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService netExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService tgPollExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean serviceAlive = new AtomicBoolean(false);
    private PowerManager.WakeLock wakeLock;

    private long stoppedSinceMs = 0L;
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

    private final BroadcastReceiver spotifyBroadcastReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            String action = intent.getAction();
            String id = intent.getStringExtra("id");
            boolean isSpotifyAction = action.startsWith("com.spotify.");
            boolean isSpotifyId = id != null && id.toLowerCase(Locale.US).contains("spotify");
            if (!isSpotifyAction && !isSpotifyId) return;

            SpotStateHolder.lastBroadcastAtMs = System.currentTimeMillis();
            SpotStateHolder.detectionSource = "broadcast";

            if (SPOTIFY_META_CHANGED.equals(action) || ANDROID_META_CHANGED.equals(action)) {
                String track = intent.getStringExtra("track");
                String artist = intent.getStringExtra("artist");
                String album = intent.getStringExtra("album");
                if (track != null && !track.trim().isEmpty()) SpotStateHolder.trackTitle = track.trim();
                if (artist != null && !artist.trim().isEmpty()) SpotStateHolder.trackArtist = artist.trim();
                if (album != null && !album.trim().isEmpty()) SpotStateHolder.trackAlbum = album.trim();
            } else if (SPOTIFY_PLAYBACK_CHANGED.equals(action) || ANDROID_PLAYSTATE_CHANGED.equals(action)) {
                if (intent.hasExtra("playing")) {
                    boolean playing = intent.getBooleanExtra("playing", false);
                    SpotStateHolder.isPlaying = playing;
                    if (playing) SpotStateHolder.lastPlayingAtMs = System.currentTimeMillis();
                }
            }
            SpotStateHolder.notifyListeners(context);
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
        serviceAlive.set(true);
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

        IntentFilter spFilter = new IntentFilter();
        spFilter.addAction(SPOTIFY_META_CHANGED);
        spFilter.addAction(SPOTIFY_PLAYBACK_CHANGED);
        spFilter.addAction(SPOTIFY_QUEUE_CHANGED);
        spFilter.addAction(ANDROID_META_CHANGED);
        spFilter.addAction(ANDROID_PLAYSTATE_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(spotifyBroadcastReceiver, spFilter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(spotifyBroadcastReceiver, spFilter);
        }

        SpotStateHolder.serviceRunning = true;
        handler.post(ticker);
        startTelegramRemotePollLoop();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SpotStateHolder.serviceRunning = true;
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        serviceAlive.set(false);
        handler.removeCallbacksAndMessages(null);
        try {
            unregisterReceiver(batteryReceiver);
        } catch (Exception ignored) {
        }
        try {
            unregisterReceiver(spotifyBroadcastReceiver);
        } catch (Exception ignored) {
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        netExecutor.shutdownNow();
        tgPollExecutor.shutdownNow();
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

        if (SpotStateHolder.hasNotificationAccess(this)) {
            pollSpotifyMediaSession();
        } else if (!SpotStateHolder.hasBroadcastSignal()) {
            // Fixed coarse fallback: update BOTH true and false accurately!
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    boolean musicActive = am.isMusicActive();
                    SpotStateHolder.isPlaying = musicActive;
                    SpotStateHolder.detectionSource = "audio_fallback";
                    if (musicActive) {
                        SpotStateHolder.lastPlayingAtMs = System.currentTimeMillis();
                    }
                }
            } catch (Exception ignored) {
            }
        }

        SpotStateHolder.notifyListeners(this);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("enabled", true);
        String botToken = cleanBotToken(prefs.getString("botToken", ""));
        String chatId = prefs.getString("chatId", "").trim();
        int stopAlertSec = prefs.getInt("stopAlertSec", 60);
        double tempAlertC = prefs.getFloat("tempAlertC", 42f);
        boolean notifyRecovery = prefs.getBoolean("notifyRecovery", true);
        boolean autoResumeEnabled = prefs.getBoolean("autoResumeEnabled", true);
        int autoResumeDelaySec = Math.max(15, prefs.getInt("autoResumeDelaySec", 25));
        String displayName = prefs.getString("displayName", "SpotRace");

        long now = System.currentTimeMillis();

        // Safe MediaSession / MediaKey Auto-Resume Watchdog (works even WITHOUT NotificationListenerService!)
        if (autoResumeEnabled
            && online
            && !SpotStateHolder.isPlaying
            && SpotStateHolder.batteryTempC < tempAlertC) {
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

        String statusLine = !online
            ? "Offline · Menunggu koneksi"
            : SpotStateHolder.isPlaying
                ? "Playing: " + (SpotStateHolder.trackTitle.isEmpty() ? "Spotify" : SpotStateHolder.trackTitle)
                : "Paused / Standby";
        String fullText = statusLine + " · " + SpotStateHolder.batteryPct + "% · "
            + String.format(Locale.US, "%.1f°C", SpotStateHolder.batteryTempC);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIF_ID, buildNotification(fullText));

        if (!enabled || botToken.isEmpty() || chatId.isEmpty()) return;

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
                        + String.format(Locale.US, "%.1f°C", SpotStateHolder.batteryTempC) + ")\n"
                        + "Ketik /play untuk coba lanjutkan dari Telegram.",
                    false
                );
            }
        } else {
            if (alertedStop && notifyRecovery) {
                sendTelegramAsync(
                    botToken,
                    chatId,
                    "✅ [" + displayName + "] Spotify kembali PLAYING & Online!\n"
                        + "Lagu: " + (SpotStateHolder.trackTitle.isEmpty() ? "Spotify" : SpotStateHolder.trackTitle),
                    false
                );
            }
            stoppedSinceMs = 0L;
            alertedStop = false;
        }

        if (SpotStateHolder.batteryTempC >= tempAlertC && now - lastTempAlertMs >= ALERT_COOLDOWN_MS) {
            lastTempAlertMs = now;
            sendTelegramAsync(
                botToken,
                chatId,
                "🌡️ [" + displayName + "] Suhu baterai tinggi: "
                    + String.format(Locale.US, "%.1f°C", SpotStateHolder.batteryTempC)
                    + " (" + SpotStateHolder.batteryPct + "%). Lepas charger / dinginkan HP!\n"
                    + "Ketik /pause untuk jeda sementara.",
                false
            );
        }
    }

    private void pollSpotifyMediaSession() {
        try {
            MediaSessionManager mgr = (MediaSessionManager) getSystemService(Context.MEDIA_SESSION_SERVICE);
            if (mgr == null) return;
            ComponentName cn = new ComponentName(this, SpotMediaListenerService.class);
            List<MediaController> controllers = mgr.getActiveSessions(cn);
            boolean found = false;
            for (MediaController mc : controllers) {
                String pkg = mc.getPackageName();
                if (!SPOTIFY_PKG.equals(pkg) && !SPOTIFY_LITE_PKG.equals(pkg)) continue;
                found = true;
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
            if (!found && !SpotStateHolder.hasBroadcastSignal()) {
                SpotStateHolder.isPlaying = false;
            }
        } catch (Exception ignored) {
        }
    }

    private void startTelegramRemotePollLoop() {
        tgPollExecutor.execute(() -> {
            while (serviceAlive.get() && !Thread.currentThread().isInterrupted()) {
                try {
                    SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                    boolean remoteEnabled = prefs.getBoolean("remoteControlEnabled", true);
                    String botToken = cleanBotToken(prefs.getString("botToken", ""));
                    String chatId = prefs.getString("chatId", "").replaceAll("[^0-9-]", "");

                    if (!remoteEnabled || botToken.isEmpty() || chatId.isEmpty() || !isDeviceOnline()) {
                        SpotStateHolder.tgStatus = "idle";
                        Thread.sleep(6000L);
                        continue;
                    }

                    long offset = prefs.getLong("tgLastUpdateId", 0L);
                    String urlStr = "https://api.telegram.org/bot" + botToken + "/getUpdates?timeout=20&offset=" + offset;
                    HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(28000);

                    int code = conn.getResponseCode();
                    String body = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
                    conn.disconnect();

                    // Auto-clear conflicting webhook on HTTP 409 so long-polling works cleanly!
                    if (code == 409) {
                        SpotStateHolder.tgLastError = "Webhook lama terdeteksi — membersihkan otomatis...";
                        SpotStateHolder.notifyListeners(this);
                        deleteTelegramWebhookSync(botToken);
                        Thread.sleep(2000L);
                        continue;
                    }

                    if (code < 200 || code >= 300 || body.isEmpty()) {
                        SpotStateHolder.tgStatus = "error";
                        SpotStateHolder.tgLastError = parseTelegramError(body, code);
                        SpotStateHolder.notifyListeners(this);
                        Thread.sleep(6000L);
                        continue;
                    }

                    SpotStateHolder.tgStatus = "polling";
                    SpotStateHolder.tgLastError = "";
                    SpotStateHolder.tgPollCount += 1;

                    JSONObject root = new JSONObject(body);
                    if (!root.optBoolean("ok", false)) {
                        Thread.sleep(5000L);
                        continue;
                    }

                    JSONArray results = root.optJSONArray("result");
                    if (results != null && results.length() > 0) {
                        long nextOffset = offset;
                        for (int i = 0; i < results.length(); i++) {
                            JSONObject upd = results.optJSONObject(i);
                            if (upd == null) continue;
                            long uid = upd.optLong("update_id", 0L);
                            if (uid >= nextOffset) nextOffset = uid + 1;

                            JSONObject msg = upd.optJSONObject("message");
                            if (msg == null) continue;
                            JSONObject chat = msg.optJSONObject("chat");
                            String fromChatId = chat != null ? String.valueOf(chat.optLong("id", 0L)) : "";
                            if (fromChatId.equals("0") && chat != null) {
                                fromChatId = chat.optString("id", "").trim();
                            }

                            // Strict security: only accept commands from the configured owner Chat ID!
                            SpotStateHolder.tgLastFromChat = fromChatId;
                            if (!chatId.equals(fromChatId)) {
                                SpotStateHolder.tgLastError = "Pesan masuk dari Chat ID " + fromChatId + " (bukan " + chatId + ").";
                                SpotStateHolder.notifyListeners(this);
                                continue;
                            }

                            String text = msg.optString("text", "").trim();
                            if (!text.isEmpty()) {
                                SpotStateHolder.tgLastCommand = text;
                                SpotStateHolder.tgLastError = "";
                                SpotStateHolder.notifyListeners(this);
                                handleTelegramCommand(botToken, chatId, text, prefs);
                            }
                        }
                        prefs.edit().putLong("tgLastUpdateId", nextOffset).apply();
                    }
                } catch (InterruptedException e) {
                    break;
                } catch (Exception e) {
                    SpotStateHolder.tgStatus = "error";
                    SpotStateHolder.tgLastError = e.getMessage() != null ? e.getMessage() : "Koneksi Telegram terputus";
                    try {
                        Thread.sleep(5000L);
                    } catch (InterruptedException ie) {
                        break;
                    }
                }
            }
        });
    }

    private void handleTelegramCommand(String botToken, String chatId, String rawText, SharedPreferences prefs) {
        String cmd = rawText.toLowerCase(Locale.US).trim();
        // Strip @botusername suffix if sent in group
        int atIdx = cmd.indexOf('@');
        if (atIdx > 0) cmd = cmd.substring(0, atIdx).trim();
        String name = prefs.getString("displayName", "SpotRace");

        try {
            if (cmd.startsWith("/start") || cmd.startsWith("/help") || cmd.equals("help")) {
                sendTelegramSync(
                    botToken,
                    chatId,
                    "🎛️ Remote Control SpotRace (" + name + ")\n"
                        + "Pilih tombol di bawah atau ketik perintah:\n"
                        + "• /status — cek lagu, baterai, suhu\n"
                        + "• /play — putar / lanjutkan Spotify\n"
                        + "• /pause — jeda Spotify\n"
                        + "• /next — lagu berikutnya\n"
                        + "• /prev — lagu sebelumnya\n"
                        + "• /spotify — buka app Spotify\n"
                        + "• /oled — aktifkan Mode OLED\n"
                        + "• /autoresume on | off — atur watchdog 24/7",
                    true
                );
            } else if (cmd.startsWith("/status") || cmd.contains("status")) {
                boolean ar = prefs.getBoolean("autoResumeEnabled", true);
                String src = SpotStateHolder.hasNotificationAccess(this)
                    ? "Akses Notifikasi"
                    : SpotStateHolder.hasBroadcastSignal()
                        ? "Spotify Broadcast"
                        : "Media Fallback";
                String reply = "📊 Status HP " + name + "\n"
                    + "State: " + (SpotStateHolder.isPlaying ? "▶️ PLAYING" : "⏸ PAUSED / IDLE") + "\n"
                    + "Koneksi: " + (SpotStateHolder.isOnline ? "🌐 Online" : "⚠️ Offline") + "\n"
                    + "Lagu: " + (SpotStateHolder.trackTitle.isEmpty() ? "-" : SpotStateHolder.trackTitle)
                    + (SpotStateHolder.trackArtist.isEmpty() ? "" : " — " + SpotStateHolder.trackArtist) + "\n"
                    + "Baterai: " + SpotStateHolder.batteryPct + "%"
                    + (SpotStateHolder.isCharging ? " ⚡" : "") + " · "
                    + String.format(Locale.US, "%.1f°C", SpotStateHolder.batteryTempC) + "\n"
                    + "Auto-Resume: " + (ar ? "ON" : "OFF") + " (" + SpotStateHolder.autoResumeCount + "×)\n"
                    + "Sensor: " + src;
                sendTelegramSync(botToken, chatId, reply, true);
            } else if (cmd.startsWith("/play") || cmd.contains("▶️ play")) {
                boolean ok = SpotStateHolder.sendMediaAction(this, "play");
                sendTelegramSync(botToken, chatId, ok ? "▶️ Perintah PLAY dikirim ke Spotify!" : "⚠️ Gagal mengirim PLAY — coba /spotify dulu.", true);
            } else if (cmd.startsWith("/pause") || cmd.contains("⏸ pause")) {
                boolean ok = SpotStateHolder.sendMediaAction(this, "pause");
                sendTelegramSync(botToken, chatId, ok ? "⏸ Perintah PAUSE dikirim ke Spotify." : "⚠️ Gagal mengirim PAUSE.", true);
            } else if (cmd.startsWith("/next") || cmd.contains("⏭ next")) {
                boolean ok = SpotStateHolder.sendMediaAction(this, "next");
                sendTelegramSync(botToken, chatId, ok ? "⏭ Pindah ke lagu berikutnya!" : "⚠️ Gagal mengirim NEXT.", true);
            } else if (cmd.startsWith("/prev") || cmd.contains("⏮ prev")) {
                boolean ok = SpotStateHolder.sendMediaAction(this, "prev");
                sendTelegramSync(botToken, chatId, ok ? "⏮ Kembali ke lagu sebelumnya!" : "⚠️ Gagal mengirim PREV.", true);
            } else if (cmd.startsWith("/spotify") || cmd.contains("buka spotify")) {
                boolean ok = SpotStateHolder.launchSpotifyApp(this);
                sendTelegramSync(botToken, chatId, ok ? "🎵 Membuka app Spotify di HP!" : "⚠️ App Spotify tidak ditemukan di HP.", true);
            } else if (cmd.startsWith("/oled") || cmd.contains("mode oled")) {
                boolean ok = SpotStateHolder.launchSpotRaceOled(this);
                sendTelegramSync(botToken, chatId, ok ? "🌙 Mode OLED diaktifkan di layar HP!" : "⚠️ Gagal membuka Mode OLED.", true);
            } else if (cmd.startsWith("/autoresume off")) {
                prefs.edit().putBoolean("autoResumeEnabled", false).apply();
                sendTelegramSync(botToken, chatId, "🛑 Auto-Resume Guard dimatikan.", true);
            } else if (cmd.startsWith("/autoresume on") || cmd.startsWith("/autoresume")) {
                prefs.edit().putBoolean("autoResumeEnabled", true).apply();
                sendTelegramSync(botToken, chatId, "🔄 Auto-Resume Guard diaktifkan!", true);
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

    public static String cleanBotToken(String raw) {
        if (raw == null) return "";
        String s = raw.trim().replaceAll("\\s+", "");
        if (s.toLowerCase(Locale.US).startsWith("bot") && s.contains(":")) {
            s = s.substring(3);
        }
        return s;
    }

    private static String parseTelegramError(String resp, int code) {
        String desc = "Telegram HTTP " + code;
        try {
            JSONObject errJson = new JSONObject(resp);
            if (errJson.has("description")) desc = errJson.getString("description");
        } catch (Exception ignored) {
        }
        if (code == 401 || desc.toLowerCase(Locale.US).contains("unauthorized")) {
            return "Bot Token salah / dicabut (Unauthorized). Cek ulang dari @BotFather.";
        }
        if (desc.toLowerCase(Locale.US).contains("chat not found")) {
            return "Chat tidak ditemukan: buka bot di Telegram & tekan /start dulu, lalu cek Chat ID.";
        }
        if (desc.toLowerCase(Locale.US).contains("bot was blocked")) {
            return "Bot diblokir di Telegram — buka bot lalu Unblock / Restart.";
        }
        return desc;
    }

    public static void deleteTelegramWebhookSync(String rawToken) {
        String botToken = cleanBotToken(rawToken);
        if (botToken.isEmpty() || !botToken.contains(":")) return;
        try {
            String urlStr = "https://api.telegram.org/bot" + botToken + "/deleteWebhook?drop_pending_updates=false";
            HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.getResponseCode();
            conn.disconnect();
        } catch (Exception ignored) {
        }
    }

    public static String verifyTelegramBotMe(String rawToken) throws Exception {
        String botToken = cleanBotToken(rawToken);
        if (botToken.isEmpty() || !botToken.contains(":")) {
            throw new Exception("Format Bot Token salah (contoh: 123456789:ABCdef...).");
        }
        String urlStr = "https://api.telegram.org/bot" + botToken + "/getMe";
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        int code = conn.getResponseCode();
        String resp = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
        conn.disconnect();
        if (code < 200 || code >= 300) {
            throw new Exception(parseTelegramError(resp, code));
        }
        JSONObject json = new JSONObject(resp);
        JSONObject res = json.optJSONObject("result");
        return res != null ? res.optString("username", "") : "";
    }

    private void sendTelegramAsync(String botToken, String chatId, String message, boolean withKeyboard) {
        netExecutor.execute(() -> {
            try {
                sendTelegramSync(botToken, chatId, message, withKeyboard);
            } catch (Exception ignored) {
            }
        });
    }

    public static void sendTelegramSync(String rawToken, String rawChatId, String message) throws Exception {
        sendTelegramSync(rawToken, rawChatId, message, false);
    }

    public static void sendTelegramSync(String rawToken, String rawChatId, String message, boolean withKeyboard) throws Exception {
        String botToken = cleanBotToken(rawToken);
        String chatId = rawChatId != null ? rawChatId.trim() : "";
        if (botToken.isEmpty() || !botToken.contains(":")) {
            throw new Exception("Format Bot Token salah (harus seperti 123456:ABC...).");
        }
        if (chatId.isEmpty()) {
            throw new Exception("Chat ID Telegram wajib diisi.");
        }

        // CRITICAL FIX: DO NOT URL-encode ':' inside Bot Token!
        String urlStr = "https://api.telegram.org/bot" + botToken + "/sendMessage";
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(12000);
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");

        JSONObject body = new JSONObject();
        body.put("chat_id", chatId);
        body.put("text", message);

        if (withKeyboard) {
            JSONArray rows = new JSONArray();
            rows.put(new JSONArray().put("📊 Status").put("▶️ Play").put("⏸ Pause"));
            rows.put(new JSONArray().put("⏮ Prev").put("⏭ Next").put("🌙 Mode OLED"));
            rows.put(new JSONArray().put("🎵 Buka Spotify").put("/autoresume on").put("/autoresume off"));
            JSONObject kb = new JSONObject();
            kb.put("keyboard", rows);
            kb.put("resize_keyboard", true);
            body.put("reply_markup", kb);
        }

        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(bytes);
        }
        int code = conn.getResponseCode();
        String resp = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
        conn.disconnect();

        if (code < 200 || code >= 300) {
            throw new Exception(parseTelegramError(resp, code));
        }
    }

    private static String readStream(InputStream is) {
        if (is == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        } catch (Exception ignored) {
        }
        return sb.toString();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "SpotRace Guard 24/7",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Menjaga pemantauan status Spotify, suhu baterai, dan remote control Telegram.");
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
