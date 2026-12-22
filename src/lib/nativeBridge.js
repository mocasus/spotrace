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

export async function sendTelegramMessage({ botToken, chatId, text }) {
  if (!botToken || !chatId) return { ok: false };
  const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || 'Gagal mengirim pesan Telegram. Cek Bot Token & Chat ID.');
  }
  return { ok: true };
}

export async function testTelegramAlert({ botToken, chatId, displayName }) {
  if (isNativeAndroid()) {
    return SpotMonitor.testTelegram({ botToken, chatId, displayName });
  }
  const text = `✅ Tes alert SpotRace berhasil untuk ${displayName || 'User'}! Notif akan masuk kalau Spotify berhenti / HP offline / suhu baterai tinggi / peringkat disalip.`;
  return sendTelegramMessage({ botToken, chatId, text });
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
