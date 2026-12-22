import { useEffect, useState } from 'react';
import { Bell, LogOut, Send, ShieldCheck, X } from 'lucide-react';
import {
  isNativeAndroid,
  openNotificationAccess,
  requestBatteryOptimizationExemption,
  testTelegramAlert
} from '../lib/nativeBridge';

export function SettingsModal({ open, onClose, alerts, onSaveAlerts, displayName, onLeaveRoom, onToast }) {
  const [form, setForm] = useState(alerts);
  const [testing, setTesting] = useState(false);
  const [err, setErr] = useState('');
  const nativeApp = isNativeAndroid();

  useEffect(() => {
    if (open) {
      setForm(alerts);
      setErr('');
    }
  }, [open, alerts]);

  if (!open) return null;

  const handleSave = () => {
    onSaveAlerts({
      ...form,
      botToken: form.botToken.trim(),
      chatId: form.chatId.trim(),
      stopAlertSec: Math.max(20, Math.min(900, Number(form.stopAlertSec) || 60)),
      tempAlertC: Math.max(36, Math.min(50, Number(form.tempAlertC) || 42)),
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
          {nativeApp && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={15} color="#1db954" /> Izin Wajib HP Standby 24/7
              </strong>
              <p className="hint">
                Aktifkan akses notifikasi agar APK bisa membaca status Spotify Free (tanpa Premium &amp; tanpa root), dan matikan optimasi baterai agar tidak di-kill Android.
              </p>
              <div className="perm-grid">
                <button type="button" className="btn-secondary" onClick={() => openNotificationAccess()}>
                  Izin Akses Notifikasi
                </button>
                <button type="button" className="btn-secondary" onClick={() => requestBatteryOptimizationExemption()}>
                  Bebas Optimasi Baterai
                </button>
              </div>
            </div>
          )}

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
