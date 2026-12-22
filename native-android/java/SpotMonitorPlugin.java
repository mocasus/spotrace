package id.spotrace.companion;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "SpotMonitor")
public class SpotMonitorPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean isDownloadingApk = new AtomicBoolean(false);
    private SpotStateHolder.Listener stateListener;

    @Override
    public void load() {
        super.load();
        stateListener = snapshot -> notifyListeners("spotStatusChanged", snapshot);
        SpotStateHolder.addListener(stateListener);
    }

    @Override
    protected void handleOnDestroy() {
        if (stateListener != null) SpotStateHolder.removeListener(stateListener);
        executor.shutdownNow();
        downloadExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            ret.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
            ret.put("versionCode", code);
            ret.put("packageName", getContext().getPackageName());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Gagal membaca versi aplikasi.");
        }
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            call.reject("URL tidak valid.");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Tidak dapat membuka tautan di perangkat ini.");
        }
    }

    private void emitApkProgress(String phase, int percent, long downloadedBytes, long totalBytes) {
        JSObject evt = new JSObject();
        evt.put("phase", phase);
        evt.put("percent", percent);
        evt.put("downloadedBytes", downloadedBytes);
        evt.put("totalBytes", totalBytes);
        notifyListeners("apkDownloadProgress", evt);
    }

    private HttpURLConnection openFollowedConnection(String startUrl, int maxRedirects) throws IOException {
        String current = startUrl;
        for (int i = 0; i <= maxRedirects; i++) {
            URL url = new URL(current);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new IOException("Hanya HTTPS yang diizinkan.");
            }
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "SpotRace-Android");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IOException("Redirect tanpa tujuan.");
                }
                current = new URL(url, loc).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("Terlalu banyak redirect.");
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        final String urlStr = call.getString("url");
        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("URL unduhan APK tidak valid.");
            return;
        }
        String lower = urlStr.toLowerCase();
        if (!lower.contains("github.com") && !lower.contains("githubusercontent.com")) {
            call.reject("Sumber unduhan APK tidak diizinkan.");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                if (!getContext().getPackageManager().canRequestPackageInstalls()) {
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                    );
                    permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(permIntent);
                    JSObject ret = new JSObject();
                    ret.put("ok", false);
                    ret.put("needsPermission", true);
                    ret.put("message", "Aktifkan izin 'Instal aplikasi dari sumber ini', lalu tekan Update lagi.");
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {
            }
        }

        if (!isDownloadingApk.compareAndSet(false, true)) {
            call.reject("Unduhan APK sedang berjalan.");
            return;
        }

        downloadExecutor.execute(() -> {
            HttpURLConnection conn = null;
            InputStream in = null;
            FileOutputStream fos = null;
            try {
                emitApkProgress("downloading", 0, 0, 0);
                conn = openFollowedConnection(urlStr, 6);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    throw new IOException("Server menolak unduhan (HTTP " + code + ").");
                }

                long totalBytes = conn.getContentLengthLong();
                File updatesDir = new File(getContext().getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IOException("Gagal menyiapkan folder cache update.");
                }
                File tempFile = new File(updatesDir, "SpotRace.apk.part");
                File apkFile = new File(updatesDir, "SpotRace.apk");
                if (tempFile.exists()) tempFile.delete();

                in = conn.getInputStream();
                fos = new FileOutputStream(tempFile);
                byte[] buffer = new byte[16 * 1024];
                long downloaded = 0;
                int lastPercent = -1;
                long lastEmitMs = 0;
                int read;
                while ((read = in.read(buffer)) != -1) {
                    fos.write(buffer, 0, read);
                    downloaded += read;
                    long now = System.currentTimeMillis();
                    int pct = totalBytes > 0 ? (int) Math.min(100, (downloaded * 100L) / totalBytes) : -1;
                    if (pct != lastPercent || now - lastEmitMs >= 180) {
                        lastPercent = pct;
                        lastEmitMs = now;
                        emitApkProgress("downloading", pct, downloaded, totalBytes);
                    }
                }
                fos.flush();
                fos.close();
                fos = null;
                in.close();
                in = null;

                if (tempFile.length() < 10240) {
                    tempFile.delete();
                    throw new IOException("File APK yang diunduh terlalu kecil / rusak.");
                }
                try (FileInputStream check = new FileInputStream(tempFile)) {
                    int b0 = check.read();
                    int b1 = check.read();
                    if (b0 != 0x50 || b1 != 0x4B) {
                        tempFile.delete();
                        throw new IOException("File yang diunduh bukan APK valid.");
                    }
                }

                if (apkFile.exists()) apkFile.delete();
                if (!tempFile.renameTo(apkFile)) {
                    throw new IOException("Gagal memindahkan file APK update.");
                }

                emitApkProgress("installing", 100, downloaded, totalBytes > 0 ? totalBytes : downloaded);
                Uri apkUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(installIntent);

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("bytes", apkFile.length());
                call.resolve(ret);
            } catch (Exception e) {
                emitApkProgress("error", 0, 0, 0);
                String msg = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
                call.reject("Gagal mengunduh update APK: " + msg);
            } finally {
                isDownloadingApk.set(false);
                if (in != null) {
                    try { in.close(); } catch (IOException ignored) {}
                }
                if (fos != null) {
                    try { fos.close(); } catch (IOException ignored) {}
                }
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(SpotStateHolder.toJSObject(getContext()));
    }

    @PluginMethod
    public void startService(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, SpotMonitorService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(intent);
        } else {
            ctx.startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void stopService(PluginCall call) {
        Context ctx = getContext();
        ctx.stopService(new Intent(ctx, SpotMonitorService.class));
        call.resolve();
    }

    @PluginMethod
    public void configureAlerts(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(SpotMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();
        ed.putBoolean("enabled", call.getBoolean("enabled", true));
        ed.putString("botToken", call.getString("botToken", ""));
        ed.putString("chatId", call.getString("chatId", ""));
        ed.putInt("stopAlertSec", call.getInt("stopAlertSec", 60));
        ed.putFloat("tempAlertC", call.getDouble("tempAlertC", 42.0).floatValue());
        ed.putBoolean("notifyRecovery", call.getBoolean("notifyRecovery", true));
        ed.putBoolean("autoResumeEnabled", call.getBoolean("autoResumeEnabled", true));
        ed.putBoolean("remoteControlEnabled", call.getBoolean("remoteControlEnabled", true));
        ed.putInt("autoResumeDelaySec", Math.max(15, Math.min(300, call.getInt("autoResumeDelaySec", 25))));
        ed.putString("displayName", call.getString("displayName", "SpotRace"));
        ed.apply();
        call.resolve();
    }

    @PluginMethod
    public void consumeOledLaunch(PluginCall call) {
        boolean shouldOpen = SpotStateHolder.pendingOledLaunch;
        SpotStateHolder.pendingOledLaunch = false;
        JSObject res = new JSObject();
        res.put("open", shouldOpen);
        call.resolve(res);
    }

    @PluginMethod
    public void openSpotifyApp(PluginCall call) {
        boolean ok = SpotStateHolder.launchSpotifyApp(getContext());
        JSObject res = new JSObject();
        res.put("ok", ok);
        call.resolve(res);
    }

    @PluginMethod
    public void mediaControl(PluginCall call) {
        String action = call.getString("action", "play");
        boolean ok = SpotStateHolder.sendMediaAction(getContext(), action);
        JSObject res = new JSObject();
        res.put("ok", ok);
        call.resolve(res);
    }

    @PluginMethod
    public void openAppInfoSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void testTelegram(PluginCall call) {
        String botToken = SpotMonitorService.cleanBotToken(call.getString("botToken", ""));
        String chatId = call.getString("chatId", "").replaceAll("[^0-9-]", "");
        String displayName = call.getString("displayName", "SpotRace");
        if (botToken.isEmpty() || chatId.isEmpty()) {
            call.reject("Bot Token dan Chat ID (angka) wajib diisi.");
            return;
        }
        // Ensure foreground guard service is actively running so 2-way Telegram polling works!
        Context ctx = getContext();
        Intent svcIntent = new Intent(ctx, SpotMonitorService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(svcIntent);
            } else {
                ctx.startService(svcIntent);
            }
        } catch (Exception ignored) {
        }
        executor.execute(() -> {
            try {
                String username = SpotMonitorService.verifyTelegramBotMe(botToken);
                SpotMonitorService.deleteTelegramWebhookSync(botToken);
                SpotMonitorService.sendTelegramSync(
                    botToken,
                    chatId,
                    "✅ Tes alert SpotRace berhasil untuk " + displayName + "!\nBot @" + username
                        + " siap — ketik /help atau tekan tombol di bawah untuk mengontrol HP dari Telegram.",
                    true
                );
                // Persist immediately so remote control starts right away even before pressing Save
                SharedPreferences prefs = getContext().getSharedPreferences(SpotMonitorService.PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit()
                    .putBoolean("enabled", true)
                    .putBoolean("remoteControlEnabled", true)
                    .putString("botToken", botToken)
                    .putString("chatId", chatId)
                    .putString("displayName", displayName)
                    .apply();

                SpotStateHolder.tgBotUsername = username;
                SpotStateHolder.tgStatus = "polling";
                SpotStateHolder.tgLastError = "";
                SpotStateHolder.notifyListeners(getContext());

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("botUsername", username);
                call.resolve(res);
            } catch (Exception e) {
                SpotStateHolder.tgStatus = "error";
                String msg = e.getMessage() != null ? e.getMessage() : "Gagal mengirim Telegram.";
                SpotStateHolder.tgLastError = msg;
                SpotStateHolder.notifyListeners(getContext());
                call.reject(msg);
            }
        });
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                if (enabled) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
        call.resolve();
    }
}
