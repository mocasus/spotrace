import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Download, HelpCircle, LogOut, RefreshCw, Send, ShieldCheck, Target, X } from 'lucide-react';
import { checkForApkUpdate, getInstalledVersion, openApkDownload, RELEASE_APK_URL } from '../lib/appUpdate';
import { APP_VERSION } from '../lib/appVersion';
import {
  isNativeAndroid,
  openAppInfoSettings,
  openNotificationAccess,
  openSpotifyApp,
  requestBatteryOptimizationExemption,
  testTelegramAlert
} from '../lib/nativeBridge';

export function SettingsModal({
  open,
  onClose,
  alerts,
  onSaveAlerts,
  displayName,
  updateProgress = null,
  onInstallUpdate,
  onOpenTutorial,
  onLeaveRoom,
  onToast
}) {
  const [form, setForm] = useState(alerts);
  const [testing, setTesting] = useState(false);
  const [err, setErr] = useState('');
  const [installedVer, setInstalledVer] = useState(APP_VERSION);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateErr, setUpdateErr] = useState('');
  const nativeApp = isNativeAndroid();

  useEffect(() => {
    if (open) {
      setForm(alerts);
      setErr('');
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

  const handleTest = async () => {
    if (!form.botToken.trim() || !form.chatId.trim()) {
      setErr('Isi Bot Token dan Chat ID Telegram terlebih dahulu.');
      return;
    }
    setErr('');
    setTesting(true);
    try {
      await testTelegramAlert({
        botToken: form.botToken.trim(),
        chatId: form.chatId.trim(),
        displayName
      });
      onToast?.('Pesan tes berhasil dikirim ke Telegram!');
    } catch (e) {
      setErr(e?.message || 'Gagal kirim pesan tes ke Telegram.');
    } finally {
      setTesting(false);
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

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Bell size={15} color="#1db954" /> Alert Telegram Otomatis
            </strong>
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
              <label htmlFor="tgChat">Chat ID (dari @userinfobot)</label>
              <input
                id="tgChat"
                className="input mono"
                placeholder="987654321"
                value={form.chatId}
                onChange={(e) => setForm((f) => ({ ...f, chatId: e.target.value }))}
              />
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
