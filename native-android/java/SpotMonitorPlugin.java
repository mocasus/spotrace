package id.spotrace.companion;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "SpotMonitor")
public class SpotMonitorPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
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
        super.handleOnDestroy();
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
        ed.putString("displayName", call.getString("displayName", "SpotRace"));
        ed.apply();
        call.resolve();
    }

    @PluginMethod
    public void testTelegram(PluginCall call) {
        String botToken = call.getString("botToken", "").trim();
        String chatId = call.getString("chatId", "").trim();
        String displayName = call.getString("displayName", "SpotRace");
        if (botToken.isEmpty() || chatId.isEmpty()) {
            call.reject("Bot Token dan Chat ID wajib diisi.");
            return;
        }
        executor.execute(() -> {
            try {
                SpotMonitorService.sendTelegramSync(
                    botToken,
                    chatId,
                    "✅ Tes alert SpotRace berhasil untuk " + displayName + "! Notif akan masuk saat Spotify berhenti / HP offline / baterai panas."
                );
                JSObject res = new JSObject();
                res.put("ok", true);
                call.resolve(res);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Gagal mengirim Telegram.");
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
