import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Copy, Download, HelpCircle, LogOut, Music2, RefreshCw, Send, ShieldCheck, Target, X } from 'lucide-react';
import { checkForApkUpdate, getInstalledVersion, openApkDownload, RELEASE_APK_URL } from '../lib/appUpdate';
import { APP_VERSION } from '../lib/appVersion';
import {
  detectTelegramChatId,
  isNativeAndroid,
  openAppInfoSettings,
  openNotificationAccess,
  openSpotifyApp,
  requestBatteryOptimizationExemption,
  testTelegramAlert
} from '../lib/nativeBridge';
import {
  disconnectSpotify,
  getEnvSpotifyClientId,
  getSpotifyRedirectUri,
  loadSpotifyAuth,
  startSpotifyLogin
} from '../lib/spotifyAuth';

export function SettingsModal({
  open,
  onClose,
  alerts,
  onSaveAlerts,
  displayName,
  tgStatus = 'idle',
  tgBotUsername = '',
  tgLastError = '',
  tgLastCommand = '',
  tgLastFromChat = '',
  tgPollCount = 0,
  spotifyConnected = false,
  onSpotifyDisconnected,
  updateProgress = null,
  onInstallUpdate,
  onOpenTutorial,
  onLeaveRoom,
  onToast
}) {
  const [form, setForm] = useState(alerts);
  const [testing, setTesting] = useState(false);
  const [detectingChat, setDetectingChat] = useState(false);
  const [err, setErr] = useState('');
  const [tgSuccessMsg, setTgSuccessMsg] = useState('');
  const [spClientId, setSpClientId] = useState(() => loadSpotifyAuth()?.clientId || getEnvSpotifyClientId());
  const [spBusy, setSpBusy] = useState(false);
  const [installedVer, setInstalledVer] = useState(APP_VERSION);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateErr, setUpdateErr] = useState('');
  const nativeApp = isNativeAndroid();
  const redirectUri = typeof window !== 'undefined' ? getSpotifyRedirectUri() : '';

  useEffect(() => {
    if (open) {
      setForm(alerts);
      setErr('');
      setTgSuccessMsg('');
      setUpdateErr('');
      getInstalledVersion().then((v) => setInstalledVer(v.versionName)).catch(() => {});
    }
  }, [open, alerts]);

  const handleCheckUpdate = async () => {
    setUpdateChecking(true);
    setUpdateErr('');
    try {
      const info = await checkForApkUpdate();
      setUpdateInfo(info);
      onToast?.(
        info.hasUpdate
          ? `Tersedia APK baru v${info.remoteVersion}!`
          : `Sudah versi terbaru (v${info.installedVersion})`
      );
    } catch (e) {
      setUpdateErr(e?.message || 'Gagal memeriksa update APK.');
    } finally {
      setUpdateChecking(false);
    }
  };

  if (!open) return null;

  const handleSave = () => {
    onSaveAlerts({
      ...form,
      botToken: form.botToken.trim(),
      chatId: form.chatId.trim(),
      stopAlertSec: Math.max(20, Math.min(900, Number(form.stopAlertSec) || 60)),
      tempAlertC: Math.max(36, Math.min(50, Number(form.tempAlertC) || 42)),
      autoResumeDelaySec: Math.max(15, Math.min(300, Number(form.autoResumeDelaySec) || 25)),
      dailyGoalMin: Math.max(30, Math.min(1440, Number(form.dailyGoalMin) || 600)),
      oledDimOpacity: Math.max(0.25, Math.min(1, Number(form.oledDimOpacity) || 0.72))
    });
    onClose();
  };

  const handleDetectChatId = async () => {
    const token = form.botToken.trim();
    if (!token) {
      setErr('Tempel Bot Token dari @BotFather dulu ya.');
      return;
    }
    setErr('');
    setTgSuccessMsg('');
    setDetectingChat(true);
    try {
      const info = await detectTelegramChatId(token);
      setForm((f) => ({ ...f, chatId: info.chatId }));
      setTgSuccessMsg(`Ketemu! Chat ID: ${info.chatId}${info.firstName ? ` (${info.firstName})` : ''} · Bot @${info.botUsername}`);
      onToast?.(`Chat ID otomatis terisi: ${info.chatId}`);
    } catch (e) {
      setErr(e?.message || 'Gagal mendeteksi Chat ID.');
    } finally {
      setDetectingChat(false);
    }
  };

  const handleTest = async () => {
    const token = form.botToken.trim();
    const cid = form.chatId.trim();
    if (!token || !cid) {
      setErr('Isi Bot Token dan Chat ID Telegram terlebih dahulu.');
      return;
    }
    setErr('');
    setTgSuccessMsg('');
    setTesting(true);
    try {
      const res = await testTelegramAlert({
        botToken: token,
        chatId: cid,
        displayName
      });
      const uname = res?.botUsername ? `@${res.botUsername}` : 'Bot';
      setTgSuccessMsg(`${uname} aktif & pesan tes terkirim!`);
      // Save immediately so user never forgets to click Simpan!
      onSaveAlerts({
        ...form,
        enabled: true,
        remoteControlEnabled: true,
        botToken: token,
        chatId: cid
      });
      onToast?.(`Tes berhasil! ${uname} aktif.`);
    } catch (e) {
      setErr(e?.message || 'Gagal kirim pesan tes ke Telegram.');
    } finally {
      setTesting(false);
    }
  };

  const handleSpotifyConnect = async () => {
    setErr('');
    setSpBusy(true);
    try {
      await startSpotifyLogin(spClientId);
    } catch (e) {
      setErr(e?.message || 'Gagal memulai login Spotify.');
      setSpBusy(false);
    }
  };

  const handleCopyRedirect = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      onToast?.('Redirect URI disalin!');
    } catch {
      onToast?.(redirectUri);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Pengaturan Alert & HP 24/7">
        <div className="modal-head">
          <h2>Pengaturan Guard &amp; Telegram</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <div className="update-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Download size={15} color="#1db954" /> Versi &amp; Update APK
              </strong>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="small-pill brand mono">v{installedVer}</span>
                {updateInfo?.hasUpdate && (
                  <span className="status-pill playing" style={{ padding: '2px 8px', fontSize: 10.5 }}>
                    Baru: v{updateInfo.remoteVersion}
                  </span>
                )}
                {updateInfo && !updateInfo.hasUpdate && (
                  <span className="small-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <CheckCircle2 size={11} color="#1db954" /> Terbaru
                  </span>
                )}
              </div>
            </div>
            {updateProgress?.phase === 'downloading' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#5ee98c', fontWeight: 700 }}>
                  <span>Mengunduh APK langsung...</span>
                  <span className="num">{updateProgress.percent >= 0 ? `${updateProgress.percent}%` : '...'}</span>
                </div>
                <div className="bar-track" style={{ height: 6 }}>
                  <div className="bar-fill" style={{ width: `${Math.max(4, updateProgress.percent || 0)}%` }} />
                </div>
              </div>
            )}
            {updateErr && <p className="error-text">{updateErr}</p>}
            <p className="hint">
              Update langsung menimpa versi lama (data room &amp; pengaturan Telegram tetap aman).
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={updateChecking || updateProgress?.phase === 'downloading'}
                onClick={handleCheckUpdate}
              >
                <RefreshCw size={14} className={updateChecking ? 'spin' : ''} />
                {updateChecking ? 'Memeriksa...' : 'Cek Update APK'}
              </button>
              <button
                type="button"
                className={updateInfo?.hasUpdate ? 'btn-primary' : 'btn-secondary'}
                disabled={updateProgress?.phase === 'downloading'}
                onClick={() => {
                  const target = updateInfo?.downloadUrl || RELEASE_APK_URL;
                  if (nativeApp && onInstallUpdate) onInstallUpdate(target);
                  else openApkDownload(target).catch(() => {});
                }}
              >
                <Download size={14} />
                {updateProgress?.phase === 'downloading'
                  ? `Unduh ${updateProgress.percent >= 0 ? `${updateProgress.percent}%` : '...'}`
                  : updateInfo?.hasUpdate
                    ? `Update ke v${updateInfo.remoteVersion}`
                    : nativeApp
                      ? 'Pasang Ulang APK'
                      : 'Unduh APK Terbaru'}
              </button>
              {onOpenTutorial && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    onClose?.();
                    onOpenTutorial();
                  }}
                >
                  <HelpCircle size={14} /> Panduan Setup
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Target size={15} color="#1db954" /> Target Harian &amp; Kompetisi
            </strong>
            <div className="field">
              <label htmlFor="dailyGoal">Target menit per hari ({Math.round((Number(form.dailyGoalMin) || 600) / 60 * 10) / 10} jam)</label>
              <input
                id="dailyGoal"
                className="input num"
                type="number"
                min={30}
                max={1440}
                step={30}
                value={form.dailyGoalMin ?? 600}
                onChange={(e) => setForm((f) => ({ ...f, dailyGoalMin: e.target.value }))}
              />
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.notifyOvertake !== false}
                onChange={(e) => setForm((f) => ({ ...f, notifyOvertake: e.target.checked }))}
              />
              Alert otomatis (app + Telegram) saat posisi saya disalip teman
            </label>
          </div>

          {nativeApp && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={15} color="#1db954" /> Izin Wajib HP Standby 24/7
              </strong>
              <p className="hint">
                Aktifkan akses notifikasi agar APK bisa membaca status Spotify Free (tanpa Premium &amp; tanpa root), dan matikan optimasi baterai agar tidak di-kill Android.
              </p>
              <p className="hint" style={{ color: '#5ee98c' }}>
                <strong>Solusi tanpa &ldquo;Setelan Terbatas&rdquo;:</strong> buka <strong>Spotify → Pengaturan → Aplikasi &amp; Perangkat → aktifkan Status Siaran Perangkat (Device Broadcast Status)</strong>. SpotRace otomatis membaca lagu tanpa butuh Akses Notifikasi!
              </p>
              <div className="perm-grid">
                <button type="button" className="btn-primary" onClick={() => openSpotifyApp()}>
                  Buka Spotify (Broadcast)
                </button>
                <button type="button" className="btn-secondary" onClick={() => openAppInfoSettings()}>
                  Info Aplikasi (⋮)
                </button>
                <button type="button" className="btn-secondary" onClick={() => openNotificationAccess()}>
                  Akses Notifikasi (Opsional)
                </button>
                <button type="button" className="btn-secondary" onClick={() => requestBatteryOptimizationExemption()}>
                  Bebas Optimasi Baterai
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <RefreshCw size={15} color="#1db954" /> Auto-Resume Guard 24/7
            </strong>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.autoResumeEnabled !== false}
                onChange={(e) => setForm((f) => ({ ...f, autoResumeEnabled: e.target.checked }))}
              />
              Otomatis kirim sinyal Play (MediaSession) saat lagu berhenti padahal online &amp; suhu aman
            </label>
            <div className="field">
              <label htmlFor="arDelay">Jeda sebelum auto-resume (detik)</label>
              <input
                id="arDelay"
                className="input num"
                type="number"
                min={15}
                max={300}
                value={form.autoResumeDelaySec ?? 25}
                onChange={(e) => setForm((f) => ({ ...f, autoResumeDelaySec: e.target.value }))}
              />
              <span className="hint">Cooldown aman 60 detik. Otomatis berhenti mencoba jika HP offline atau suhu baterai ≥ batas panas. Tidak mem-bypass iklan/DRM.</span>
            </div>
          </div>

          <div className="update-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Music2 size={15} color="#1db954" /> Sambungkan Akun Spotify
              </strong>
              <span className={`status-pill ${spotifyConnected ? 'playing' : 'paused'}`} style={{ padding: '2px 8px', fontSize: 10.5 }}>
                {spotifyConnected ? 'Aktif' : 'Belum'}
              </span>
            </div>
            <p className="hint">
              Biar <strong>judul lagu, cover, &amp; lirik muncul otomatis</strong> di web saat kamu play lagu dari HP/laptop mana pun:
            </p>
            {!spotifyConnected ? (
              <>
                {!getEnvSpotifyClientId() && (
                  <ol className="simple-steps">
                    <li>Buka <strong>developer.spotify.com/dashboard</strong> → login Spotify → klik <strong>Create app</strong>.</li>
                    <li>
                      Isi nama bebas (misal <code>SpotRace</code>), tempel alamat ini ke kotak <strong>Redirect URI</strong>, centang <strong>Web API</strong> → <strong>Save</strong>:
                      <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        <code className="mono redirect-pill">{redirectUri}</code>
                        <button type="button" className="btn-secondary" style={{ height: 28, padding: '0 9px', fontSize: 11.5 }} onClick={handleCopyRedirect}>
                          <Copy size={11} /> Salin
                        </button>
                      </div>
                    </li>
                    <li>Klik <strong>Settings</strong> → salin <strong>Client ID</strong> → tempel di bawah. <em>(Buat teman: daftarkan emailnya di menu <strong>User Management</strong>.)</em></li>
                    <li>Klik tombol hijau <strong>Login Spotify</strong> di bawah — beres!</li>
                  </ol>
                )}
                {!getEnvSpotifyClientId() && (
                  <div className="field">
                    <label htmlFor="spClientId">Client ID Spotify</label>
                    <input
                      id="spClientId"
                      className="input mono"
                      placeholder="Tempel Client ID di sini..."
                      value={spClientId}
                      onChange={(e) => setSpClientId(e.target.value)}
                    />
                  </div>
                )}
                <button type="button" className="btn-primary" disabled={spBusy} onClick={handleSpotifyConnect}>
                  <Music2 size={14} /> {spBusy ? 'Membuka Spotify...' : 'Login Spotify'}
                </button>
              </>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="hint" style={{ color: '#5ee98c', flex: 1 }}>
                  ✅ Tersambung — lagu &amp; lirik otomatis update setiap 10 detik.
                </span>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={() => {
                    disconnectSpotify();
                    onSpotifyDisconnected?.();
                    onToast?.('Koneksi Spotify diputus.');
                  }}
                >
                  Putuskan
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Bell size={15} color="#1db954" /> Alert &amp; Bot Telegram
              </strong>
              {(tgBotUsername || tgStatus === 'polling' || tgStatus === 'error') && (
                <span className={`status-pill ${tgStatus === 'error' ? 'offline' : 'playing'}`} style={{ padding: '2px 8px', fontSize: 10.5 }}>
                  {tgStatus === 'error' ? 'Error' : `${tgBotUsername ? `@${tgBotUsername} · ` : ''}Aktif`}
                </span>
              )}
            </div>
            {tgLastError && (tgStatus === 'error' || tgLastError.includes('bukan')) && (
              <p className="error-text">Status Bot: {tgLastError}</p>
            )}
            {nativeApp && tgStatus === 'polling' && (
              <p className="hint" style={{ color: '#5ee98c' }}>
                🟢 Bot aktif mendengarkan (cek #{tgPollCount})
                {tgLastCommand ? ` · Perintah terakhir: "${tgLastCommand}"` : ''}
                {tgLastFromChat ? ` · Dari: ${tgLastFromChat}` : ''}
              </p>
            )}
            {!nativeApp && (
              <p className="hint" style={{ color: '#fcd34d' }}>
                Penting: balasan perintah bot (<code>/play</code>, <code>/status</code>, <code>/oled</code>) <strong>hanya jalan dari Companion APK di HP Android</strong>, bukan dari tab Web/Vercel.
              </p>
            )}
            {tgSuccessMsg && (
              <p className="hint" style={{ color: '#5ee98c', fontWeight: 700 }}>
                ✅ {tgSuccessMsg}
              </p>
            )}
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.enabled !== false}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
              />
              Aktifkan alert otomatis saat Spotify berhenti / offline / panas
            </label>
            <div className="field">
              <label htmlFor="tgToken">Bot Token (dari @BotFather)</label>
              <input
                id="tgToken"
                className="input mono"
                type="password"
                placeholder="123456789:ABCdef..."
                value={form.botToken}
                onChange={(e) => setForm((f) => ({ ...f, botToken: e.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="tgChat">Chat ID (kirim /start ke bot kamu, lalu klik Deteksi Otomatis)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  id="tgChat"
                  className="input mono"
                  placeholder="Contoh: 987654321"
                  value={form.chatId}
                  onChange={(e) => setForm((f) => ({ ...f, chatId: e.target.value }))}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ flex: 'none', height: 42 }}
                  disabled={detectingChat}
                  onClick={handleDetectChatId}
                >
                  {detectingChat ? '...' : 'Deteksi'}
                </button>
              </div>
            </div>
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="stopSec">Alert jika berhenti (detik)</label>
                <input
                  id="stopSec"
                  className="input num"
                  type="number"
                  min={20}
                  max={900}
                  value={form.stopAlertSec}
                  onChange={(e) => setForm((f) => ({ ...f, stopAlertSec: e.target.value }))}
                />
              </div>
              <div className="field">
                <label htmlFor="tempC">Batas suhu baterai (°C)</label>
                <input
                  id="tempC"
                  className="input num"
                  type="number"
                  min={36}
                  max={50}
                  step="0.5"
                  value={form.tempAlertC}
                  onChange={(e) => setForm((f) => ({ ...f, tempAlertC: e.target.value }))}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="oledDim">Kecerahan OLED Saver ({Math.round((Number(form.oledDimOpacity) || 0.72) * 100)}%)</label>
              <input
                id="oledDim"
                type="range"
                min={0.25}
                max={1}
                step={0.05}
                value={form.oledDimOpacity}
                onChange={(e) => setForm((f) => ({ ...f, oledDimOpacity: Number(e.target.value) }))}
              />
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.notifyRecovery !== false}
                onChange={(e) => setForm((f) => ({ ...f, notifyRecovery: e.target.checked }))}
              />
              Kirim notif pemulihan saat Spotify mulai muter lagi
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.remoteControlEnabled !== false}
                onChange={(e) => setForm((f) => ({ ...f, remoteControlEnabled: e.target.checked }))}
              />
              Izinkan <strong>Remote Control HP via Bot Telegram</strong> (hanya dari Chat ID kamu)
            </label>
            <p className="hint">
              Perintah Bot Telegram: <code>/status</code>, <code>/play</code>, <code>/pause</code>, <code>/next</code>, <code>/prev</code>, <code>/spotify</code>, <code>/oled</code>, <code>/autoresume on|off</code>, <code>/help</code>.
              {!nativeApp && ' (Remote control 2-arah aktif saat Companion APK berjalan di HP Android.)'}
            </p>
            {err && <p className="error-text">{err}</p>}
            <div>
              <button type="button" className="btn-secondary" disabled={testing} onClick={handleTest}>
                <Send size={14} /> {testing ? 'Mengirim...' : 'Tes Kirim Telegram'}
              </button>
            </div>
          </div>

          <div style={{ paddingTop: 10, borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="hint">Ingin pindah room atau ganti nama?</span>
            <button type="button" className="btn-danger" onClick={onLeaveRoom}>
              <LogOut size={14} /> Keluar Room
            </button>
          </div>
        </div>

        <div className="modal-foot">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Batal
          </button>
          <button type="button" className="btn-primary" onClick={handleSave}>
            Simpan
          </button>
        </div>
      </div>
    </div>
  );
}
