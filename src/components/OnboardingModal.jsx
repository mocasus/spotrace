import { useState } from 'react';
import {
  BatteryCharging,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Moon,
  ShieldCheck,
  Thermometer,
  X
} from 'lucide-react';
import {
  isNativeAndroid,
  openAppInfoSettings,
  openNotificationAccess,
  openSpotifyApp,
  requestBatteryOptimizationExemption
} from '../lib/nativeBridge';

export function OnboardingModal({
  open,
  hasNotificationAccess = false,
  onClose,
  onOpenSettings
}) {
  const [step, setStep] = useState(0);
  const nativeApp = isNativeAndroid();

  if (!open) return null;

  const steps = [
    {
      icon: <Headphones size={26} />,
      title: 'Selamat Datang di SpotRace!',
      badge: 'Langkah 1 dari 4',
      content: (
        <div className="onb-stack">
          <p className="onb-lead">
            Adu menit mendengarkan Spotify bareng teman <strong>tanpa membebani laptop</strong> — jalan di Spotify <strong>Free maupun Premium</strong>!
          </p>
          <div className="onb-list">
            <div className="onb-item">
              <span className="onb-dot" />
              <div>
                <strong>Spotify Resmi Tetap Pemutarnya</strong>
                <span>Putar lagu seperti biasa di app Spotify HP ini — 100% aman, tanpa bypass DRM/iklan.</span>
              </div>
            </div>
            <div className="onb-item">
              <span className="onb-dot" />
              <div>
                <strong>SpotRace Guard Menghitung Real-Time</strong>
                <span>Menit hanya bertambah saat lagu <em>PLAYING</em> &amp; HP tersambung internet.</span>
              </div>
            </div>
            <div className="onb-item">
              <span className="onb-dot" />
              <div>
                <strong>Leaderboard &amp; Notif Disalip!</strong>
                <span>Bagikan kode room 6 huruf ke teman, pantau posisi #1 langsung dari HP/laptop lewat Vercel.</span>
              </div>
            </div>
          </div>
        </div>
      )
    },
    {
      icon: <ShieldCheck size={26} />,
      title: 'Aktifkan 2 Izin Wajib Android',
      badge: 'Langkah 2 dari 4',
      content: (
        <div className="onb-stack">
          <p className="onb-lead">
            {nativeApp
              ? 'Supaya APK bisa membaca lagu Spotify Free dan tetap hidup 24/7 tanpa dimatikan Android, aktifkan dua izin ini:'
              : 'Jika kamu memasang APK di HP Android nanti, aktifkan dua izin wajib ini di HP:'}
          </p>
          <div className="onb-perm-card" style={{ borderColor: 'rgba(29, 185, 84, 0.42)', background: 'rgba(29, 185, 84, 0.08)' }}>
            <div className="onb-perm-top">
              <div>
                <strong>Cara Termudah — Tanpa &ldquo;Setelan Terbatas&rdquo;! ✅</strong>
                <span>
                  1. Buka app <strong>Spotify</strong> → <strong>Pengaturan &amp; Privasi</strong><br />
                  2. Masuk <strong>Aplikasi &amp; Perangkat</strong> → aktifkan <strong>Status Siaran Perangkat</strong> (<em>Device Broadcast Status</em>)<br />
                  3. Selesai! SpotRace otomatis membaca judul lagu &amp; status Play/Pause tanpa izin Akses Notifikasi!
                </span>
              </div>
            </div>
            {nativeApp && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => openSpotifyApp()}
              >
                Buka Spotify Sekarang
              </button>
            )}
          </div>

          <div className="onb-perm-card restricted-tip">
            <div className="onb-perm-top">
              <div>
                <strong>Opsi Cadangan: Akses Notifikasi (Jika &ldquo;Setelan Terbatas&rdquo;)</strong>
                <span>
                  • Tekan dulu toggle yang terkunci 1× agar Android memunculkan opsinya<br />
                  • Lalu <strong>Info Aplikasi → ⋮ → Izinkan setelan terbatas</strong><br />
                  • Di HP Xiaomi/Realme/Oppo: buka lewat <strong>Setelan → Aplikasi → Kelola aplikasi → SpotRace → ⋮</strong>
                </span>
              </div>
              {nativeApp && (
                <span className={`status-pill ${hasNotificationAccess ? 'playing' : 'paused'}`}>
                  {hasNotificationAccess ? (
                    <>
                      <CheckCircle2 size={12} /> Aktif
                    </>
                  ) : (
                    'Opsional'
                  )}
                </span>
              )}
            </div>
            {nativeApp && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" onClick={() => openAppInfoSettings()}>
                  Info Aplikasi (⋮)
                </button>
                <button type="button" className="btn-secondary" onClick={() => openNotificationAccess()}>
                  Akses Notifikasi
                </button>
              </div>
            )}
          </div>

          <div className="onb-perm-card">
            <div className="onb-perm-top">
              <div>
                <strong>Bebas Optimasi Baterai (Wajib 24/7)</strong>
                <span>Ubah ke <em>Tidak dibatasi / Unrestricted</em> agar monitoring &amp; Bot Telegram tidak mati saat layar gelap.</span>
              </div>
            </div>
            {nativeApp && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => requestBatteryOptimizationExemption()}
              >
                Matikan Optimasi Baterai
              </button>
            )}
          </div>
        </div>
      )
    },
    {
      icon: <Bell size={26} />,
      title: 'Setup Alert Telegram (Opsional)',
      badge: 'Langkah 3 dari 4',
      content: (
        <div className="onb-stack">
          <p className="onb-lead">
            Dapat notif otomatis ke Telegram HP utama saat <strong>Spotify berhenti/offline</strong>, <strong>baterai panas</strong>, atau <strong>peringkat #1 disalip teman!</strong>
          </p>
          <div className="onb-list">
            <div className="onb-item">
              <span className="onb-num num">1</span>
              <div>
                <strong>Buat Bot di @BotFather</strong>
                <span>Ketik <code>/newbot</code>, lalu salin <strong>Bot Token</strong>.</span>
              </div>
            </div>
            <div className="onb-item">
              <span className="onb-num num">2</span>
              <div>
                <strong>Ambil Chat ID di @userinfobot</strong>
                <span>Kirim pesan apa saja ke bot baru kamu (klik <code>/start</code>), lalu catat <strong>Chat ID</strong>.</span>
              </div>
            </div>
            <div className="onb-item">
              <span className="onb-num num">3</span>
              <div>
                <strong>Tempel di Pengaturan Guard</strong>
                <span>Tekan tombol <em>Tes Kirim Telegram</em> untuk memastikan alert masuk.</span>
              </div>
            </div>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              className="btn-secondary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                onClose?.();
                onOpenSettings();
              }}
            >
              Buka Pengaturan Telegram
            </button>
          )}
        </div>
      )
    },
    {
      icon: <Moon size={26} />,
      title: 'Tips HP Standby 24/7 Aman & Adem',
      badge: 'Langkah 4 dari 4',
      content: (
        <div className="onb-stack">
          <p className="onb-lead">
            Ikuti 3 kebiasaan ini supaya HP nganggur tetap awet, dingin, dan uptime tetap maksimal:
          </p>
          <div className="onb-tips-grid">
            <div className="onb-tip">
              <Moon size={18} color="#1db954" />
              <strong>Pakai Mode OLED</strong>
              <span>Layar hitam murni + auto pixel shift mencegah burn-in &amp; hemat daya.</span>
            </div>
            <div className="onb-tip">
              <BatteryCharging size={18} color="#38bdf8" />
              <strong>Charger Stabil</strong>
              <span>Pakai charger 5V 1A–2A atau aktifkan batas cas 80% bawaan HP.</span>
            </div>
            <div className="onb-tip">
              <Thermometer size={18} color="#f59e0b" />
              <strong>Thermal Guard</strong>
              <span>Otomatis meredupkan layar saat suhu ≥ 39°C &amp; beri alert jika ≥ 42°C.</span>
            </div>
          </div>
          <p className="hint" style={{ textAlign: 'center' }}>
            Panduan ini bisa dibuka lagi kapan saja lewat tombol <strong>?</strong> di pojok kanan atas.
          </p>
        </div>
      )
    }
  ];

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 140 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="modal-card onb-modal" role="dialog" aria-modal="true" aria-label="Panduan Setup SpotRace">
        <div className="modal-head">
          <span className="small-pill brand">{current.badge}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Lewati panduan">
            <X size={17} />
          </button>
        </div>

        <div className="modal-body onb-body">
          <div className="onb-hero-icon">{current.icon}</div>
          <h2 className="onb-title">{current.title}</h2>
          {current.content}
        </div>

        <div className="onb-foot">
          <div className="onb-dots" aria-hidden="true">
            {steps.map((_, i) => (
              <button
                key={i}
                type="button"
                className={`onb-dot-ind ${i === step ? 'active' : ''}`}
                onClick={() => setStep(i)}
                aria-label={`Langkah ${i + 1}`}
              />
            ))}
          </div>

          <div className="onb-nav">
            {step > 0 ? (
              <button type="button" className="btn-secondary" onClick={() => setStep((s) => s - 1)}>
                <ChevronLeft size={15} /> Kembali
              </button>
            ) : (
              <button type="button" className="btn-secondary" onClick={onClose}>
                Lewati
              </button>
            )}
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                if (isLast) onClose?.();
                else setStep((s) => s + 1);
              }}
            >
              {isLast ? 'Mulai Sekarang!' : 'Lanjut'}
              {!isLast && <ChevronRight size={15} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
