import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  BatteryMedium,
  Copy,
  Disc3,
  Download,
  Flame,
  Headphones,
  HelpCircle,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Settings,
  SkipBack,
  SkipForward,
  Square,
  Target,
  Thermometer,
  Trophy,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { Lobby } from './components/Lobby';
import { OledSaver } from './components/OledSaver';
import { OnboardingModal } from './components/OnboardingModal';
import { SettingsModal } from './components/SettingsModal';
import {
  checkForApkUpdate,
  downloadAndInstallNativeApk,
  openApkDownload,
  RELEASE_APK_URL,
  subscribeApkDownloadProgress
} from './lib/appUpdate';
import {
  dayKey,
  fmtClock,
  fmtMinutes,
  fmtRelative,
  isHeartbeatFresh,
  makeId,
  weekKey
} from './lib/format';
import {
  configureSpotAlerts,
  consumeOledLaunch,
  getSpotStatus,
  isNativeAndroid,
  openAppInfoSettings,
  openSpotifyApp,
  sendMediaControl,
  sendTelegramMessage,
  startSpotMonitorService,
  stopSpotMonitorService,
  subscribeSpotStatus
} from './lib/nativeBridge';
import {
  clearProfile,
  createOrJoinRoom,
  fetchRoomSnapshot,
  hasCompletedOnboarding,
  loadAlerts,
  loadDailyHistory,
  loadProfile,
  loadUptimeStats,
  markOnboardingCompleted,
  pushMemberHeartbeat,
  pushTrackLog,
  saveAlerts,
  saveDailyHistory,
  saveProfile,
  saveUptimeStats,
  subscribeRoom
} from './lib/roomSync';
import { isSupabaseConfigured } from './lib/supabase';

const DEFAULT_LIVE = {
  serviceRunning: false,
  hasNotificationAccess: false,
  hasBroadcastSignal: false,
  canMonitorSpotify: false,
  detectionSource: 'none',
  isPlaying: false,
  isOnline: true,
  trackTitle: '',
  trackArtist: '',
  trackAlbum: '',
  batteryPct: 100,
  batteryTempC: 32.0,
  isCharging: false,
  autoResumeCount: 0,
  pendingOledLaunch: false
};

export function App() {
  const nativeApp = isNativeAndroid();
  const [profile, setProfile] = useState(() => loadProfile());
  const [alerts, setAlerts] = useState(() => loadAlerts());
  const [live, setLive] = useState(DEFAULT_LIVE);
  const [members, setMembers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [range, setRange] = useState('today'); // today | week | total
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => !hasCompletedOnboarding());
  const [oledOpen, setOledOpen] = useState(false);
  const [simPlaying, setSimPlaying] = useState(false);
  const [toast, setToast] = useState('');
  const [dailyHistory, setDailyHistory] = useState(() => loadDailyHistory());
  const [uptime, setUptime] = useState(() => loadUptimeStats());
  const [apkUpdate, setApkUpdate] = useState(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(null);

  const profileRef = useRef(profile);
  const liveRef = useRef(live);
  const alertsRef = useRef(alerts);
  const prevRankRef = useRef(null);
  const lastOvertakeAlertRef = useRef(0);
  const prevPlayingRef = useRef(false);
  const lastTrackRef = useRef('');
  const lastTrackStartRef = useRef(0);
  const toastTimerRef = useRef(null);
  profileRef.current = profile;
  liveRef.current = live;
  alertsRef.current = alerts;

  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2600);
  }, []);

  const syncAlertsToNative = useCallback(
    async (nextAlerts, currentProfile) => {
      if (!nativeApp) return;
      await configureSpotAlerts({
        enabled: nextAlerts.enabled !== false,
        botToken: nextAlerts.botToken || '',
        chatId: nextAlerts.chatId || '',
        stopAlertSec: Number(nextAlerts.stopAlertSec) || 60,
        tempAlertC: Number(nextAlerts.tempAlertC) || 42,
        notifyRecovery: nextAlerts.notifyRecovery !== false,
        autoResumeEnabled: nextAlerts.autoResumeEnabled !== false,
        remoteControlEnabled: nextAlerts.remoteControlEnabled !== false,
        autoResumeDelaySec: Number(nextAlerts.autoResumeDelaySec) || 25,
        displayName: currentProfile?.displayName || 'SpotRace'
      }).catch(() => {});
    },
    [nativeApp]
  );

  const buildLocalMemberRow = useCallback((prof, liveState) => {
    if (!prof) return null;
    return {
      id: prof.memberId,
      room_code: prof.roomCode,
      display_name: prof.displayName,
      is_playing: !!liveState.isPlaying,
      is_online: liveState.isOnline !== false,
      track_title: liveState.trackTitle || '',
      track_artist: liveState.trackArtist || '',
      track_album: liveState.trackAlbum || '',
      battery_pct: Math.round(Number(liveState.batteryPct) || 0),
      battery_temp_c: Number(liveState.batteryTempC) || 0,
      is_charging: !!liveState.isCharging,
      minutes_today: Number(prof.minutesToday) || 0,
      minutes_week: Number(prof.minutesWeek) || 0,
      minutes_total: Number(prof.minutesTotal) || 0,
      streak_days: Number(prof.streakDays) || 1,
      today_key: prof.todayKey || dayKey(),
      week_key: prof.weekKey || weekKey(),
      last_heartbeat_at: new Date().toISOString()
    };
  }, []);

  const loadRoom = useCallback(async () => {
    const prof = profileRef.current;
    if (!prof) return;
    try {
      const localRow = buildLocalMemberRow(prof, liveRef.current);
      const snap = await fetchRoomSnapshot(prof.roomCode, localRow);
      setMembers(snap.members || []);
      setLogs(snap.logs || []);
    } catch {
      // keep existing UI state on transient offline error
    }
  }, [buildLocalMemberRow]);

  // Subscribe to Native Android SpotMonitor events & silent OTA update check
  useEffect(() => {
    if (!nativeApp) return undefined;
    const unsub = subscribeSpotStatus((data) => {
      if (!data) return;
      setLive((prev) => ({
        ...prev,
        ...data
      }));
      if (data.pendingOledLaunch) {
        consumeOledLaunch().catch(() => {});
        setOledOpen(true);
      }
    });
    const unsubDl = subscribeApkDownloadProgress((p) => {
      if (p?.phase === 'error') setUpdateProgress(null);
      else setUpdateProgress(p);
    });
    getSpotStatus()
      .then((data) => {
        if (data) setLive((prev) => ({ ...prev, ...data }));
      })
      .catch(() => {});

    let active = true;
    const timer = setTimeout(() => {
      checkForApkUpdate()
        .then((info) => {
          if (active && info?.hasUpdate) setApkUpdate(info);
        })
        .catch(() => {});
    }, 2800);

    return () => {
      active = false;
      clearTimeout(timer);
      unsub?.();
      unsubDl?.();
    };
  }, [nativeApp]);

  const handleInAppUpdate = useCallback(
    async (downloadUrl) => {
      const targetUrl = downloadUrl || RELEASE_APK_URL;
      if (!nativeApp) {
        openApkDownload(targetUrl).catch(() => {});
        return;
      }
      if (updateProgress?.phase === 'downloading') return;
      setUpdateProgress({ phase: 'downloading', percent: 0, downloadedBytes: 0, totalBytes: 0 });
      try {
        const res = await downloadAndInstallNativeApk(targetUrl);
        if (res?.needsPermission) {
          setUpdateProgress(null);
          showToast(res.message || 'Aktifkan izin instal aplikasi dari sumber ini, lalu coba lagi.');
          return;
        }
        setUpdateProgress(null);
        showToast('APK selesai diunduh — ketuk Update di pemasang Android.');
      } catch (err) {
        setUpdateProgress(null);
        showToast(err?.message || 'Gagal mengunduh update APK.');
      }
    },
    [nativeApp, updateProgress?.phase, showToast]
  );

  // When entering room on native Android, sync alert config & auto-start Foreground Service
  useEffect(() => {
    if (!profile) return;
    loadRoom();
    if (nativeApp) {
      syncAlertsToNative(alerts, profile);
      startSpotMonitorService().catch(() => {});
    }
  }, [profile?.roomCode, nativeApp, loadRoom, syncAlertsToNative]);

  // Supabase Realtime subscription
  useEffect(() => {
    if (!profile?.roomCode) return undefined;
    const unsub = subscribeRoom(profile.roomCode, {
      onMember: (row) => {
        setMembers((prev) => {
          const exists = prev.some((m) => m.id === row.id);
          return exists ? prev.map((m) => (m.id === row.id ? row : m)) : [...prev, row];
        });
      },
      onLog: (row) => {
        setLogs((prev) => {
          if (prev.some((l) => l.id === row.id)) return prev;
          return [row, ...prev].slice(0, 20);
        });
      }
    });
    return unsub;
  }, [profile?.roomCode]);

  // Count online playing minutes accurately & log tracks
  useEffect(() => {
    if (!profile) return undefined;
    const timer = setInterval(() => {
      const prof = profileRef.current;
      const st = liveRef.current;
      if (!prof) return;

      const tk = dayKey();
      const wk = weekKey();
      let nextProf = { ...prof };
      let changed = false;

      if (nextProf.todayKey !== tk) {
        nextProf.streakDays = nextProf.minutesToday >= 10 ? (nextProf.streakDays || 0) + 1 : 1;
        nextProf.minutesToday = 0;
        nextProf.todayKey = tk;
        changed = true;
      }
      if (nextProf.weekKey !== wk) {
        nextProf.minutesWeek = 0;
        nextProf.weekKey = wk;
        changed = true;
      }

      const online = typeof navigator !== 'undefined' ? navigator.onLine !== false && st.isOnline !== false : st.isOnline !== false;
      const activelyPlaying = st.isPlaying && online;

      // Update uptime & drop count
      setUptime((prev) => {
        const base = prev.todayKey === tk ? prev : { todayKey: tk, playingTicks: 0, totalTicks: 0, drops: 0 };
        const dropped = prevPlayingRef.current && !activelyPlaying;
        const nextUptime = {
          todayKey: tk,
          playingTicks: base.playingTicks + (activelyPlaying ? 1 : 0),
          totalTicks: base.totalTicks + 1,
          drops: base.drops + (dropped ? 1 : 0)
        };
        saveUptimeStats(nextUptime);
        return nextUptime;
      });
      prevPlayingRef.current = activelyPlaying;

      if (activelyPlaying) {
        const inc = 10 / 60; // 10-second tick
        nextProf.minutesToday = +(Number(nextProf.minutesToday || 0) + inc).toFixed(2);
        nextProf.minutesWeek = +(Number(nextProf.minutesWeek || 0) + inc).toFixed(2);
        nextProf.minutesTotal = +(Number(nextProf.minutesTotal || 0) + inc).toFixed(2);
        changed = true;

        setDailyHistory((prev) => {
          const nextMap = { ...prev, [tk]: nextProf.minutesToday };
          saveDailyHistory(nextMap);
          return nextMap;
        });

        const trackSig = `${st.trackTitle || ''}|${st.trackArtist || ''}`;
        if (st.trackTitle && trackSig !== lastTrackRef.current) {
          if (lastTrackRef.current && lastTrackStartRef.current > 0) {
            const [prevTitle, prevArtist] = lastTrackRef.current.split('|');
            const sec = Math.max(10, Math.round((Date.now() - lastTrackStartRef.current) / 1000));
            pushTrackLog({
              id: makeId('log'),
              room_code: nextProf.roomCode,
              member_id: nextProf.memberId,
              member_name: nextProf.displayName,
              track_title: prevTitle,
              track_artist: prevArtist || '',
              seconds_listened: sec,
              played_at_ms: Date.now()
            }).catch(() => {});
          }
          lastTrackRef.current = trackSig;
          lastTrackStartRef.current = Date.now();
        }
      }

      if (changed) {
        saveProfile(nextProf);
        setProfile(nextProf);
      }
    }, 10000);

    return () => clearInterval(timer);
  }, [profile?.roomCode]);

  // Heartbeat push every 30s (or when playing state changes)
  useEffect(() => {
    if (!profile) return undefined;
    const send = () => {
      const row = buildLocalMemberRow(profileRef.current, liveRef.current);
      if (!row) return;
      pushMemberHeartbeat(row).catch(() => {});
      setMembers((prev) => {
        const exists = prev.some((m) => m.id === row.id);
        return exists ? prev.map((m) => (m.id === row.id ? row : m)) : [row, ...prev];
      });
    };
    send();
    const id = setInterval(send, 30000);
    return () => clearInterval(id);
  }, [profile?.roomCode, live.isPlaying, live.trackTitle, live.isOnline, buildLocalMemberRow]);

  // Browser simulation mode (so users can test UI without APK right away)
  useEffect(() => {
    if (nativeApp) return;
    setLive((prev) => ({
      ...prev,
      isPlaying: simPlaying,
      isOnline: navigator.onLine !== false,
      trackTitle: simPlaying ? 'Lagu Simulasi (Desktop Preview)' : '',
      trackArtist: simPlaying ? 'Install Companion APK di HP untuk baca Spotify asli' : ''
    }));
  }, [simPlaying, nativeApp]);

  const handleEnterRoom = async (payload) => {
    const res = await createOrJoinRoom(payload);
    setProfile(res.profile);
    showToast(res.demo ? 'Masuk mode demo lokal!' : `Berhasil masuk room ${res.profile.roomCode}`);
  };

  const handleLeaveRoom = () => {
    if (nativeApp) stopSpotMonitorService().catch(() => {});
    clearProfile();
    setProfile(null);
    setSettingsOpen(false);
    setSimPlaying(false);
  };

  const handleSaveAlerts = (nextAlerts) => {
    saveAlerts(nextAlerts);
    setAlerts(nextAlerts);
    syncAlertsToNative(nextAlerts, profile);
    showToast('Pengaturan Guard & Telegram disimpan');
  };

  const handleCopyCode = async () => {
    if (!profile?.roomCode) return;
    try {
      await navigator.clipboard.writeText(profile.roomCode);
      showToast(`Kode room ${profile.roomCode} disalin`);
    } catch {
      showToast(`Kode room: ${profile.roomCode}`);
    }
  };

  const sortedMembers = useMemo(() => {
    const key = range === 'today' ? 'minutes_today' : range === 'week' ? 'minutes_week' : 'minutes_total';
    return [...members].sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0));
  }, [members, range]);

  // Overtake detection: alert when another friend passes your rank
  useEffect(() => {
    if (!profile || sortedMembers.length < 2) return;
    const myIdx = sortedMembers.findIndex((m) => m.id === profile.memberId);
    if (myIdx < 0) return;
    const myRank = myIdx + 1;
    const prevRank = prevRankRef.current;
    prevRankRef.current = myRank;

    if (prevRank !== null && myRank > prevRank && alertsRef.current.notifyOvertake !== false) {
      const now = Date.now();
      if (now - lastOvertakeAlertRef.current >= 10 * 60 * 1000) {
        lastOvertakeAlertRef.current = now;
        const overtaker = sortedMembers[myIdx - 1]?.display_name || 'Temanmu';
        showToast(`🚨 ${overtaker} baru saja menyalip posisimu ke #${myRank}!`);
        const cfg = alertsRef.current;
        if (cfg.botToken && cfg.chatId) {
          sendTelegramMessage({
            botToken: cfg.botToken,
            chatId: cfg.chatId,
            text: `🚨 [SpotRace] ${overtaker} baru saja menyalip ${profile.displayName} di room ${profile.roomCode}! Posisimu sekarang #${myRank}.`
          }).catch(() => {});
        }
      }
    }
  }, [sortedMembers, profile, showToast]);

  const maxScore = useMemo(() => {
    const key = range === 'today' ? 'minutes_today' : range === 'week' ? 'minutes_week' : 'minutes_total';
    return Math.max(60, ...sortedMembers.map((m) => Number(m[key]) || 0));
  }, [sortedMembers, range]);

  const closeTutorial = () => {
    markOnboardingCompleted();
    setTutorialOpen(false);
  };

  if (!profile) {
    return (
      <>
        <Lobby onEnterRoom={handleEnterRoom} />
        <OnboardingModal
          open={tutorialOpen}
          hasNotificationAccess={live.hasNotificationAccess}
          onClose={closeTutorial}
        />
      </>
    );
  }

  const tempWarn = live.batteryTempC >= (Number(alerts.tempAlertC) || 42);
  const myStatus = !live.isOnline ? 'offline' : live.isPlaying ? 'playing' : 'paused';
  const dailyGoal = Math.max(30, Number(alerts.dailyGoalMin) || 600);
  const goalPct = Math.min(100, Math.round(((Number(profile.minutesToday) || 0) / dailyGoal) * 100));
  const goalRemain = Math.max(0, Math.round(dailyGoal - (Number(profile.minutesToday) || 0)));
  const etaClock = goalRemain > 0 ? fmtClock(Date.now() + goalRemain * 60000) : null;
  const uptimePct = uptime.totalTicks > 0 ? Math.round((uptime.playingTicks / uptime.totalTicks) * 100) : 100;

  return (
    <div className={`app-shell ${myStatus === 'playing' ? 'is-live' : ''}`}>
      <div className="ambient-aurora" aria-hidden="true">
        <span className="aurora-blob a1" />
        <span className="aurora-blob a2" />
      </div>

      <header className="topbar anim-in" style={{ '--delay': '0ms' }}>
        <div className="brand">
          <div className="brand-mark">
            <Headphones size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h1>SpotRace</h1>
            <div className="brand-sub">
              <span>{profile.roomName}</span>
              <span>·</span>
              <span>{profile.displayName}</span>
            </div>
          </div>
        </div>

        <div className="topbar-actions">
          <button type="button" className="room-chip mono" onClick={handleCopyCode} title="Salin kode room">
            <Copy size={13} />
            {profile.roomCode}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setOledOpen(true)}>
            <Moon size={15} />
            Mode OLED
          </button>
          <button type="button" className="icon-btn" onClick={() => setTutorialOpen(true)} title="Panduan setup APK">
            <HelpCircle size={17} />
          </button>
          <button type="button" className="icon-btn" onClick={loadRoom} title="Muat ulang data">
            <RefreshCw size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setSettingsOpen(true)} title="Pengaturan Guard & Telegram">
            <Settings size={17} />
          </button>
        </div>
      </header>

      {apkUpdate?.hasUpdate && !updateBannerDismissed && (
        <div className="notice-bar update-banner" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 200 }}>
            <Download size={16} color="#1db954" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}>
              <span>
                {updateProgress?.phase === 'downloading'
                  ? `Mengunduh v${apkUpdate.remoteVersion}... ${updateProgress.percent >= 0 ? `${updateProgress.percent}%` : ''}`
                  : updateProgress?.phase === 'installing'
                    ? 'Membuka pemasang Android...'
                    : <>Update APK <strong>v{apkUpdate.remoteVersion}</strong> siap dipasang!</>}
              </span>
              {updateProgress?.phase === 'downloading' && (
                <div className="bar-track" style={{ height: 5 }}>
                  <div className="bar-fill" style={{ width: `${Math.max(4, updateProgress.percent || 0)}%` }} />
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn-primary"
              style={{ height: 32, padding: '0 12px', fontSize: 12 }}
              disabled={updateProgress?.phase === 'downloading'}
              onClick={() => handleInAppUpdate(apkUpdate.downloadUrl)}
            >
              {updateProgress?.phase === 'downloading' ? 'Unduh...' : 'Update'}
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 30, height: 30 }}
              aria-label="Tutup pemberitahuan update"
              onClick={() => setUpdateBannerDismissed(true)}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {!isSupabaseConfigured && (
        <div className="notice-bar info">
          <span>
            Mode Demo lokal aktif. Tambahkan <strong>VITE_SUPABASE_URL</strong> &amp; <strong>VITE_SUPABASE_ANON_KEY</strong> di Vercel agar leaderboard live bareng teman.
          </span>
        </div>
      )}

      {nativeApp && !live.hasNotificationAccess && !live.hasBroadcastSignal && (
        <div className="notice-bar anim-in" style={{ '--delay': '40ms' }}>
          <span>
            <strong>Cara termudah (tanpa &ldquo;Setelan Terbatas&rdquo;):</strong> buka Spotify → Pengaturan → Aplikasi &amp; Perangkat → aktifkan <strong>Status Siaran Perangkat</strong>. Atau buka <strong>Info Aplikasi → ⋮ → Izinkan setelan terbatas</strong>.
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn-primary" style={{ height: 32 }} onClick={() => openSpotifyApp()}>
              Buka Spotify
            </button>
            <button type="button" className="btn-secondary" style={{ height: 32 }} onClick={() => openAppInfoSettings()}>
              Info Aplikasi (⋮)
            </button>
          </div>
        </div>
      )}

      <main className="dashboard-grid">
        {/* Left: Status HP & Now Playing */}
        <section className={`card hero-card anim-in ${myStatus === 'playing' ? 'live-glow' : ''}`} style={{ '--delay': '80ms' }}>
          <div className="card-head">
            <h2 className="card-title">
              <Activity size={17} color="#1db954" />
              Status Perangkat Kamu
            </h2>
            <span className={`status-pill ${myStatus}`}>
              <span className={`dot ${myStatus === 'playing' ? 'pulse' : ''}`} />
              {myStatus === 'playing' ? 'Playing · Online' : myStatus === 'offline' ? 'Offline' : 'Paused / Idle'}
            </span>
          </div>

          <div className={`now-playing-box ${myStatus === 'playing' ? 'playing' : ''}`}>
            <div className={`disc ${myStatus === 'playing' ? 'spin-vinyl' : ''}`}>
              <Disc3 size={28} />
            </div>
            <div className="np-meta">
              <div className="np-title">{live.trackTitle || (live.isPlaying ? 'Spotify sedang memutar' : 'Belum ada lagu diputar')}</div>
              <div className="np-artist">
                {live.trackArtist || (nativeApp ? 'Putar lagu di app resmi Spotify HP ini' : 'Gunakan tombol simulasi di bawah untuk tes')}
              </div>
            </div>
            <div className={`eq-bars ${myStatus === 'playing' ? 'on' : ''}`} aria-hidden="true">
              <span /><span /><span /><span /><span />
            </div>
          </div>

          {nativeApp && (
            <div className="media-controls">
              <button
                type="button"
                className="media-btn"
                title="Lagu sebelumnya"
                onClick={() => sendMediaControl('prev').then(() => showToast('⏮ Sebelumnya'))}
              >
                <SkipBack size={16} />
              </button>
              <button
                type="button"
                className="media-btn primary"
                title={myStatus === 'playing' ? 'Pause' : 'Play / Resume'}
                onClick={() => {
                  const act = myStatus === 'playing' ? 'pause' : 'play';
                  sendMediaControl(act).then((r) =>
                    showToast(r?.ok ? (act === 'play' ? '▶ Mengirim Play...' : '⏸ Mengirim Pause...') : 'Buka Spotify dulu sekali')
                  );
                }}
              >
                {myStatus === 'playing' ? <Pause size={17} /> : <Play size={17} />}
                <span>{myStatus === 'playing' ? 'Pause' : 'Play / Resume'}</span>
              </button>
              <button
                type="button"
                className="media-btn"
                title="Lagu berikutnya"
                onClick={() => sendMediaControl('next').then(() => showToast('⏭ Berikutnya'))}
              >
                <SkipForward size={16} />
              </button>
            </div>
          )}

          <div className="metrics-row">
            <div className="metric-box">
              <span className="metric-label">Hari ini</span>
              <span className="metric-val brand num">{fmtMinutes(profile.minutesToday)}</span>
            </div>
            <div className="metric-box">
              <span className="metric-label">Minggu ini</span>
              <span className="metric-val num">{fmtMinutes(profile.minutesWeek)}</span>
            </div>
            <div className="metric-box">
              <span className="metric-label">Streak</span>
              <span className="metric-val num" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Flame size={16} color="#f59e0b" />
                {profile.streakDays || 1}h
              </span>
            </div>
          </div>

          <div className="pace-box">
            <div className="pace-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5 }}>
                <Target size={14} color="#1db954" />
                Target Harian: {fmtMinutes(dailyGoal)}
              </span>
              <span className="num" style={{ fontSize: 12, fontWeight: 800, color: goalPct >= 100 ? '#5ee98c' : 'var(--ink-soft)' }}>
                {goalPct}%
              </span>
            </div>
            <div className="bar-track" style={{ height: 8 }}>
              <div className={`bar-fill ${myStatus === 'playing' ? 'shimmer' : ''}`} style={{ width: `${goalPct}%` }} />
            </div>
            <div className="pace-foot num">
              <span>
                {goalPct >= 100
                  ? '🎉 Target harian tercapai!'
                  : `Kurang ${fmtMinutes(goalRemain)}${myStatus === 'playing' && etaClock ? ` · Estimasi selesai ${etaClock}` : ''}`}
              </span>
              <span>Uptime {uptimePct}% · {uptime.drops}× putus</span>
            </div>
          </div>

          <div className="device-health num">
            <span className="health-item">
              {live.isOnline ? <Wifi size={15} color="#1db954" /> : <WifiOff size={15} color="#ef4444" />}
              {live.isOnline ? 'Online' : 'Offline'}
            </span>
            <span className="health-item">
              {live.isCharging ? <BatteryCharging size={15} color="#38bdf8" /> : <BatteryMedium size={15} />}
              {live.batteryPct}%
            </span>
            <span className={`health-item ${tempWarn ? 'danger' : ''}`}>
              <Thermometer size={15} />
              {Number(live.batteryTempC || 0).toFixed(1)}°C
              {tempWarn && ' (Panas!)'}
            </span>
            {nativeApp && (
              <span className="small-pill brand">
                {live.serviceRunning
                  ? `Guard 24/7 (${live.hasNotificationAccess ? 'Notif' : live.hasBroadcastSignal ? 'Broadcast' : 'Fallback'})${live.autoResumeCount > 0 ? ` · ${live.autoResumeCount}×` : ''}`
                  : 'Guard Standby'}
              </span>
            )}
          </div>

          {!nativeApp && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
              <button
                type="button"
                className={simPlaying ? 'btn-danger' : 'btn-primary'}
                onClick={() => setSimPlaying((v) => !v)}
              >
                {simPlaying ? <Square size={14} /> : <Play size={14} />}
                {simPlaying ? 'Hentikan Simulasi' : 'Simulasi Playing (Demo)'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setSettingsOpen(true)}>
                Setup Telegram Alert
              </button>
            </div>
          )}
        </section>

        {/* Right: Live Leaderboard */}
        <section className="card anim-in" style={{ '--delay': '130ms' }}>
          <div className="card-head">
            <h2 className="card-title">
              <Trophy size={17} color="#f59e0b" />
              Leaderboard Room
            </h2>
            <div className="seg" role="group" aria-label="Rentang waktu leaderboard">
              <button type="button" aria-pressed={range === 'today'} onClick={() => setRange('today')}>
                Hari
              </button>
              <button type="button" aria-pressed={range === 'week'} onClick={() => setRange('week')}>
                Minggu
              </button>
              <button type="button" aria-pressed={range === 'total'} onClick={() => setRange('total')}>
                Total
              </button>
            </div>
          </div>

          <div className="lb-list">
            {sortedMembers.map((m, idx) => {
              const isMe = m.id === profile.memberId;
              const fresh = isMe || isHeartbeatFresh(m.last_heartbeat_at);
              const playing = fresh && m.is_playing && m.is_online;
              const score = Number(
                range === 'today' ? m.minutes_today : range === 'week' ? m.minutes_week : m.minutes_total
              ) || 0;
              const pct = Math.max(4, Math.min(100, (score / maxScore) * 100));

              return (
                <div key={m.id} className={`lb-row ${isMe ? 'me' : ''}`}>
                  <div className="lb-top">
                    <div className={`lb-rank ${idx === 0 ? 'r1 leader-pulse' : ''} num`}>#{idx + 1}</div>
                    <div className="lb-info">
                      <div className="lb-name">
                        <span>{m.display_name}</span>
                        {isMe && <span className="small-pill brand">Kamu</span>}
                        <span className={`status-pill ${playing ? 'playing' : !fresh || !m.is_online ? 'offline' : 'paused'}`} style={{ padding: '1px 7px', fontSize: 10.5 }}>
                          {playing ? (
                            <span className="eq-mini" aria-hidden="true"><i /><i /><i /></span>
                          ) : (
                            <span className="dot" />
                          )}
                          {playing ? 'Live' : !fresh ? 'Stale' : !m.is_online ? 'Offline' : 'Idle'}
                        </span>
                      </div>
                      <div className="lb-track">
                        {playing && m.track_title
                          ? `${m.track_title}${m.track_artist ? ` — ${m.track_artist}` : ''}`
                          : `Terakhir aktif: ${fmtRelative(m.last_heartbeat_at)} · ${m.battery_pct ?? '—'}% · ${Number(m.battery_temp_c || 0).toFixed(0)}°C`}
                      </div>
                    </div>
                    <div className="lb-score num">
                      <strong>{fmtMinutes(score)}</strong>
                      <span>🔥 {m.streak_days || 1}h</span>
                    </div>
                  </div>
                  <div className="bar-track">
                    <div className={`bar-fill ${isMe ? '' : 'other'} ${idx === 0 && playing ? 'shimmer' : ''}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
            {sortedMembers.length === 0 && (
              <p className="hint">Bagikan kode room <strong>{profile.roomCode}</strong> ke temanmu untuk mulai adu menit!</p>
            )}
          </div>
        </section>
      </main>

      {/* 7-day chart & Top Tracks/Artists */}
      <AnalyticsPanel
        dailyHistory={dailyHistory}
        minutesToday={profile.minutesToday}
        logs={logs}
      />

      {/* Activity Feed */}
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Riwayat Lagu Terakhir di Room</h2>
          <span className="hint num">{logs.length} rekaman terbaru</span>
        </div>
        <div className="log-list">
          {logs.map((l) => (
            <div key={l.id} className="log-row">
              <div className="log-left">
                <strong>{l.track_title}</strong>
                <span>{l.member_name} · {l.track_artist || 'Spotify'}</span>
              </div>
              <div className="log-right num">
                <div>{Math.max(1, Math.round((l.seconds_listened || 0) / 60))} mnt</div>
                <div>{fmtRelative(l.played_at_ms)}</div>
              </div>
            </div>
          ))}
          {logs.length === 0 && (
            <p className="hint">Belum ada riwayat lagu tercatat. Mulai putar Spotify untuk mengisi log otomatis.</p>
          )}
        </div>
      </section>

      <OledSaver
        open={oledOpen}
        onClose={() => setOledOpen(false)}
        minutesToday={profile.minutesToday}
        trackTitle={live.trackTitle}
        trackArtist={live.trackArtist}
        isPlaying={live.isPlaying}
        isOnline={live.isOnline}
        batteryPct={live.batteryPct}
        batteryTempC={live.batteryTempC}
        isCharging={live.isCharging}
        uptimePct={uptimePct}
        dimOpacity={alerts.oledDimOpacity}
      />

      <OnboardingModal
        open={tutorialOpen}
        hasNotificationAccess={live.hasNotificationAccess}
        onClose={closeTutorial}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        alerts={alerts}
        onSaveAlerts={handleSaveAlerts}
        displayName={profile.displayName}
        updateProgress={updateProgress}
        onInstallUpdate={handleInAppUpdate}
        onOpenTutorial={() => setTutorialOpen(true)}
        onLeaveRoom={handleLeaveRoom}
        onToast={showToast}
      />

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
export default App;
