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

export async function clearTelegramWebhook(botToken) {
  const token = cleanBotToken(botToken);
  if (!token || !token.includes(':')) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/deleteWebhook?drop_pending_updates=false`, {
      method: 'POST'
    });
  } catch {
    // ignore
  }
}

export async function getTelegramBotMe(botToken) {
  const token = cleanBotToken(botToken);
  if (!token || !token.includes(':')) {
    throw new Error('Format Bot Token salah (contoh: 123456789:ABCdef...).');
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const desc = data.description || `HTTP ${res.status}`;
    if (res.status === 401 || /unauthorized/i.test(desc)) {
      throw new Error('Bot Token salah / dicabut (Unauthorized). Cek ulang dari @BotFather.');
    }
    throw new Error(desc);
  }
  return data.result;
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
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const desc = data.description || `HTTP ${res.status}`;
    if (/chat not found/i.test(desc)) {
      throw new Error('Chat tidak ditemukan: buka bot kamu di Telegram & tekan /start dulu, lalu cek Chat ID!');
    }
    if (/bot was blocked/i.test(desc)) {
      throw new Error('Bot diblokir di Telegram kamu — buka bot & tekan Unblock / Restart.');
    }
    throw new Error(desc);
  }
  return { ok: true };
}

export async function detectTelegramChatId(botToken) {
  const token = cleanBotToken(botToken);
  if (!token || !token.includes(':')) {
    throw new Error('Isi Bot Token dari @BotFather dulu (contoh: 123456789:ABCdef...).');
  }
  const me = await getTelegramBotMe(token);
  await clearTelegramWebhook(token);
  const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=20`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Gagal membaca pesan bot (HTTP ${res.status}).`);
  }
  const list = Array.isArray(data.result) ? data.result : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const msg = list[i]?.message || list[i]?.channel_post;
    if (msg?.chat?.id !== undefined && msg?.chat?.id !== null) {
      return {
        chatId: String(msg.chat.id),
        firstName: msg.chat.first_name || msg.chat.title || '',
        username: msg.chat.username || '',
        botUsername: me.username
      };
    }
  }
  throw new Error(`Belum ada pesan masuk ke @${me.username}! Buka Telegram → cari @${me.username} → tekan Start (/start), lalu klik tombol Deteksi lagi.`);
}

export async function testTelegramAlert({ botToken, chatId, displayName }) {
  if (isNativeAndroid()) {
    return SpotMonitor.testTelegram({ botToken, chatId, displayName });
  }
  const me = await getTelegramBotMe(botToken);
  await clearTelegramWebhook(botToken);
  const text = `✅ Tes alert SpotRace berhasil untuk ${displayName || 'User'}!\nBot @${me.username} siap.\n\nCatatan: Remote Control 2-arah (/play, /status, /oled) aktif saat Companion APK berjalan di HP Android.`;
  await sendTelegramMessage({ botToken, chatId, text, withKeyboard: true });
  return { ok: true, botUsername: me.username };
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
