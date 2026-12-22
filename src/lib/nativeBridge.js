import { Capacitor, registerPlugin } from '@capacitor/core';

const SpotMonitor = registerPlugin('SpotMonitor');

export function isNativeAndroid() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function getSpotStatus() {
  if (!isNativeAndroid()) return null;
  return SpotMonitor.getStatus();
}

export async function startSpotMonitorService() {
  if (!isNativeAndroid()) return false;
  await SpotMonitor.startService();
  return true;
}

export async function stopSpotMonitorService() {
  if (!isNativeAndroid()) return false;
  await SpotMonitor.stopService();
  return true;
}

export async function configureSpotAlerts(config) {
  if (!isNativeAndroid()) return false;
  await SpotMonitor.configureAlerts(config);
  return true;
}

function cleanBotToken(raw) {
  let s = String(raw || '').trim().replace(/\s+/g, '');
  if (s.toLowerCase().startsWith('bot') && s.includes(':')) s = s.slice(3);
  return s;
}

export async function sendTelegramMessage({ botToken, chatId, text, withKeyboard = false }) {
  const token = cleanBotToken(botToken);
  const cid = String(chatId || '').trim();
  if (!token || !token.includes(':') || !cid) {
    throw new Error('Format Bot Token (123456:ABC...) atau Chat ID belum valid.');
  }
  const payload = { chat_id: cid, text };
  if (withKeyboard) {
    payload.reply_markup = {
      keyboard: [
        ['📊 Status', '▶️ Play', '⏸ Pause'],
        ['⏮ Prev', '⏭ Next', '🌙 Mode OLED'],
        ['🎵 Buka Spotify', '/autoresume on', '/autoresume off']
      ],
      resize_keyboard: true
    };
  }
  // CRITICAL: Do NOT encodeURIComponent(token) because ':' must remain literal!
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Gagal mengirim pesan Telegram (HTTP ${res.status}).`);
  }
  return { ok: true };
}

export async function testTelegramAlert({ botToken, chatId, displayName }) {
  if (isNativeAndroid()) {
    return SpotMonitor.testTelegram({ botToken, chatId, displayName });
  }
  const text = `✅ Tes alert SpotRace berhasil untuk ${displayName || 'User'}!\nBot remote control aktif — ketik /help atau tekan tombol di bawah untuk mengontrol HP dari Telegram.`;
  return sendTelegramMessage({ botToken, chatId, text, withKeyboard: true });
}

export async function consumeOledLaunch() {
  if (!isNativeAndroid()) return false;
  const res = await SpotMonitor.consumeOledLaunch();
  return !!res?.open;
}

export async function openSpotifyApp() {
  if (!isNativeAndroid()) return false;
  const res = await SpotMonitor.openSpotifyApp();
  return !!res?.ok;
}

export async function openNotificationAccess() {
  if (!isNativeAndroid()) return;
  await SpotMonitor.openNotificationAccessSettings();
}

export async function openAppInfoSettings() {
  if (!isNativeAndroid()) return;
  await SpotMonitor.openAppInfoSettings();
}

export async function sendMediaControl(action) {
  if (!isNativeAndroid()) return { ok: false };
  return SpotMonitor.mediaControl({ action });
}

export async function requestBatteryOptimizationExemption() {
  if (!isNativeAndroid()) return;
  await SpotMonitor.requestIgnoreBatteryOptimizations();
}

export async function setKeepScreenOn(enabled) {
  if (!isNativeAndroid()) return;
  await SpotMonitor.setKeepScreenOn({ enabled: !!enabled });
}

export async function getNativeAppInfo() {
  if (!isNativeAndroid()) return null;
  return SpotMonitor.getAppInfo();
}

export async function openExternalUrl(url) {
  if (!isNativeAndroid()) return;
  await SpotMonitor.openUrl({ url });
}

export async function downloadAndInstallNativeApk(url) {
  if (!isNativeAndroid()) {
    throw new Error('Auto-install APK hanya tersedia di aplikasi Android.');
  }
  return SpotMonitor.downloadAndInstallApk({ url });
}

export function subscribeApkDownloadProgress(callback) {
  if (!isNativeAndroid()) return () => {};
  let handle = null;
  SpotMonitor.addListener('apkDownloadProgress', (data) => callback(data))
    .then((h) => {
      handle = h;
    })
    .catch(() => {});
  return () => {
    handle?.remove?.();
  };
}

export function subscribeSpotStatus(callback) {
  if (!isNativeAndroid()) return () => {};
  let handle = null;
  SpotMonitor.addListener('spotStatusChanged', (data) => callback(data))
    .then((h) => {
      handle = h;
    })
    .catch(() => {});
  return () => {
    handle?.remove?.();
  };
}
