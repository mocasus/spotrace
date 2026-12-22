# SpotRace — 24/7 Spotify Minutes Guard & Live Leaderboard

Sistem pemantau menit mendengarkan Spotify (**Free maupun Premium**) tanpa membebani laptop:
- **Pemutar asli**: aplikasi resmi **Spotify** di HP Android nganggur (0% beban laptop, aman DRM/Widevine, koneksi online natural).
- **SpotRace Companion APK** (Capacitor + Native Android Foreground Service):
  - Membaca status playback resmi Spotify lewat `NotificationListenerService` + `MediaSessionManager` (**tidak butuh Premium & tidak butuh root**).
  - **Hitungan menit akurat & online-only**: menit hanya bertambah ketika Spotify berstatus `PLAYING` **dan** HP memiliki koneksi internet aktif.
  - **Guard 24/7 & Telegram Alert**: mengirim peringatan otomatis ke Telegram bila lagu berhenti/pause atau HP offline melebihi batas detik yang diatur, plus peringatan overheat suhu baterai (dan notif pemulihan saat lagu kembali `PLAYING`).
  - **Mode OLED Black Saver**: layar hitam penuh `#000000` dengan *pixel shift* tiap 45 detik agar HP standby tetap dingin & minim burn-in (ketuk 2× untuk keluar).
- **Dashboard & Leaderboard di Vercel + Supabase**:
  - Sistem **Room Code** 4–6 karakter (tanpa ribet OAuth Spotify Developer Mode).
  - Leaderboard real-time **Harian / Mingguan / Total**, bar aduan head-to-head, status live (`Live` / `Idle` / `Offline` / `Stale`), suhu & baterai perangkat, streak, serta riwayat lagu terakhir.

---

## Arsitektur & Logic

```text
[HP Android Nganggur]
  ├── App Resmi Spotify (Free / Premium, online)
  └── SpotRace Companion APK
        ├── SpotMediaListenerService  ── baca MediaSession com.spotify.music
        ├── SpotMonitorService (FG)   ── cek internet, baterai & suhu tiap 10 dtk
        │     └── Alert Telegram      ── saat berhenti/offline > N dtk atau suhu >= T°C (cooldown 5 mnt)
        └── Heartbeat tiap 30 dtk ───► [Supabase (Postgres + Realtime)]
                                              ▲
                                              │ realtime subscription
                                              ▼
                                 [Vercel Web Dashboard / Leaderboard]
                                 (pantau dari laptop / HP utama bareng teman)
```

> **Catatan keamanan & ToS**: SpotRace **tidak** mem-bypass DRM, iklan, atau membuat stream palsu. Semua pemutaran tetap melalui aplikasi resmi Spotify.

---

## Cara Setup Cepat

### 1. Supabase (Gratis, 1 menit)
1. Buat project baru di Supabase.
2. Buka **SQL Editor** → tempel & jalankan isi file `supabase/schema.sql`.
3. Ambil `Project URL` dan `anon public key`.

### 2. Deploy Dashboard ke Vercel
1. Push folder `spotrace` ini ke GitHub.
2. Import repo di **Vercel**.
3. Tambahkan Environment Variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy — selesai! Bagikan link Vercel + **Kode Room** ke temanmu.

### 3. Build Companion APK (via GitHub Actions)
1. Tambahkan secret `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` di repo GitHub → **Settings → Secrets → Actions**.
2. Jalankan workflow **Build SpotRace Companion APK** (otomatis jalan saat push ke `main` atau manual lewat `workflow_dispatch`).
3. Download artifact `SpotRace-Companion-APK` lalu install di HP Android nganggur.
4. Di dalam app: **Pengaturan Guard →** aktifkan **Izin Akses Notifikasi** & **Bebas Optimasi Baterai**, lalu masukkan Bot Token (`@BotFather`) & Chat ID (`@userinfobot`) untuk alert Telegram.

### 4. Tips HP Android Standby 24/7
- Aktifkan **Mode OLED** di dalam SpotRace saat HP standby.
- Gunakan charger berkualitas rendah/stabil (5V 1A–2A) atau fitur *Battery Protect / Batas 80%* bawaan HP supaya baterai tidak kembung & tetap dingin.
- Letakkan HP di permukaan yang ada sirkulasi udara (bukan di bawah bantal).

---

## Mode Demo Lokal
Jalankan lokal tanpa Supabase sekalipun:
```bash
npm install
npm run dev
```
Dashboard otomatis berjalan dalam **Mode Demo lokal** lengkap dengan tombol simulasi `Playing`, OLED Saver, dan tes pengiriman Telegram.
