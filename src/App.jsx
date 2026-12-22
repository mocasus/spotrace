import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BatteryCharging,
  BatteryMedium,
  Disc3,
  Download,
  Flame,
  Headphones,
  HelpCircle,
  Link2,
  Music2,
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
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { Lobby } from './components/Lobby';
import { LyricsPanel } from './components/LyricsPanel';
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
import { fetchLyrics, getActiveLyricIndex } from './lib/lyrics';
import {
  fetchSpotifyCurrentlyPlaying,
  handleSpotifyCallbackIfPresent,
  loadSpotifyAuth
} from './lib/spotifyAuth';
import { buildInviteUrl, fetchSpotifyTrackMeta } from './lib/spotifyLookup';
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
  trackThumb: '',
  batteryPct: 100,
  batteryTempC: 32.0,
  isCharging: false,
  autoResumeCount: 0,
  pendingOledLaunch: false,
  tgStatus: 'idle',
  tgBotUsername: '',
  tgLastError: '',
  tgLastCommand: '',
  tgLastFromChat: '',
  tgPollCount: 0,
  progressMs: 0,
  durationMs: 0,
  syncedAtMs: 0
};

export function App() {
  const nativeApp = isNativeAndroid();
  const [profile, setProfile] = useState(() => loadProfile());
  const [alerts, setAlerts] = useState(() => loadAlerts());
  const [live, setLive] = useState(DEFAULT_LIVE);
  const [members, setMembers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [range, setRange] = useState('today'); // today | week | total
  const [panelTab, setPanelTab] = useState('leaderboard'); // leaderboard | lyrics | analytics | history
  const [lyricsData, setLyricsData] = useState(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [liveProgressMs, setLiveProgressMs] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => isNativeAndroid() && !hasCompletedOnboarding());
  const [oledOpen, setOledOpen] = useState(false);
  const [webSessionOn, setWebSessionOn] = useState(false);
  const [spotifyConnected, setSpotifyConnected] = useState(() => !!loadSpotifyAuth()?.accessToken);
  const [webTrackInputOpen, setWebTrackInputOpen] = useState(false);
  const [spotifyLink, setSpotifyLink] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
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
      // ignore transient offline error
    }
  }, [buildLocalMemberRow]);

  useEffect(() => {
    if (!nativeApp) return undefined;
    const unsub = subscribeSpotStatus((data) => {
      if (!data) return;
      setLive((prev) => ({ ...prev, ...data }));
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

    const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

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

  useEffect(() => {
    if (!profile) return;
    loadRoom();
    if (nativeApp) {
      syncAlertsToNative(alerts, profile);
      startSpotMonitorService().catch(() => {});
    }
  }, [profile?.roomCode, nativeApp, loadRoom, syncAlertsToNative]);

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

  // Web online/offline tracking
  useEffect(() => {
    if (nativeApp) return undefined;
    const syncOnline = () => setLive((prev) => ({ ...prev, isOnline: navigator.onLine !== false }));
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

  return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, [nativeApp]);

  // Handle Spotify OAuth PKCE callback on load
  useEffect(() => {
    handleSpotifyCallbackIfPresent()
      .then((res) => {
        if (!res?.handled) return;
        if (res.error) {
          showToast(res.error);
        } else if (res.auth?.accessToken) {
          setSpotifyConnected(true);
          showToast('🎵 Spotify terhubung! Auto-detect aktif.');
        }
      })
      .catch(() => {});
  }, [showToast]);

  // Auto-detect currently playing song via Spotify Web API when OAuth connected (works on Web & APK!)
  useEffect(() => {
    if (!spotifyConnected) return undefined;
    let active = true;
    const poll = async () => {
      try {
        const res = await fetchSpotifyCurrentlyPlaying();
        if (!active) return;
        if (!res.connected) {
          setSpotifyConnected(false);
          if (res.error) showToast(res.error);
          return;
        }
        if (res.error) {
          return;
        }
        if (res.rateLimited) return;
        // Prefer native APK sensor if actively running & detecting, otherwise use Spotify Web API!
        if (!nativeApp) {
          setLive((prev) => ({
            ...prev,
            isPlaying: !!res.isPlaying,
            detectionSource: 'spotify_oauth',
            ...(res.trackTitle
              ? {
                  trackTitle: res.trackTitle,
                  trackArtist: res.trackArtist || 'Spotify',
                  trackAlbum: res.trackAlbum || '',
                  trackThumb: res.trackThumb || '',
                  progressMs: res.progressMs || 0,
                  durationMs: res.durationMs || 0,
                  syncedAtMs: res.syncedAtMs || Date.now()
                }
              : {
                  progressMs: res.progressMs || 0,
                  syncedAtMs: res.syncedAtMs || Date.now()
                })
          }));
        } else if (res.trackTitle && !liveRef.current.trackTitle) {
          setLive((prev) => ({
            ...prev,
            trackTitle: res.trackTitle,
            trackArtist: res.trackArtist || 'Spotify',
            trackThumb: res.trackThumb || prev.trackThumb
          }));
        }
      } catch {
        // ignore transient network error
      }
    };
    poll();
    const id = setInterval(poll, 10000);
    const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

  return () => {
      active = false;
      clearInterval(id);
    };
  }, [spotifyConnected, nativeApp, showToast]);

  // Web session state sync (only when Spotify OAuth is NOT connected)
  useEffect(() => {
    if (nativeApp || spotifyConnected) return;
    setLive((prev) => ({
      ...prev,
      isPlaying: webSessionOn,
      detectionSource: webSessionOn ? 'web_session' : 'none'
    }));
  }, [webSessionOn, nativeApp, spotifyConnected]);

  // Fetch lyrics automatically whenever song title/artist changes
  useEffect(() => {
    const title = (live.trackTitle || '').trim();
    if (!title) {
      setLyricsData(null);
      return undefined;
    }
    let active = true;
    setLyricsLoading(true);
    fetchLyrics({ title, artist: live.trackArtist })
      .then((data) => {
        if (active) setLyricsData(data);
      })
      .catch(() => {
        if (active) setLyricsData(null);
      })
      .finally(() => {
        if (active) setLyricsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [live.trackTitle, live.trackArtist]);

  // Smooth 1s lyric progress ticker when synced Spotify API progress is available
  useEffect(() => {
    if (!live.isPlaying || !live.syncedAtMs) {
      setLiveProgressMs(live.progressMs || 0);
      return undefined;
    }
    const update = () => {
      const elapsed = Math.max(0, Date.now() - live.syncedAtMs);
      setLiveProgressMs((live.progressMs || 0) + elapsed);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [live.isPlaying, live.progressMs, live.syncedAtMs]);

  // 10s online-only minute counter & uptime tracker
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

      const online =
        typeof navigator !== 'undefined'
          ? navigator.onLine !== false && st.isOnline !== false
          : st.isOnline !== false;
      const activelyPlaying = st.isPlaying && online;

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
        const inc = 10 / 60;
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

    const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

  return () => clearInterval(timer);
  }, [profile?.roomCode]);

  // Heartbeat sync every 30s or state change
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
    const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

  return () => clearInterval(id);
  }, [profile?.roomCode, live.isPlaying, live.trackTitle, live.isOnline, buildLocalMemberRow]);

  const handleLookupSpotifyLink = async (e) => {
    e?.preventDefault();
    if (!spotifyLink.trim()) return;
    setLookingUp(true);
    try {
      const meta = await fetchSpotifyTrackMeta(spotifyLink);
      setLive((prev) => ({
        ...prev,
        trackTitle: meta.title,
        trackArtist: meta.artist,
        trackThumb: meta.thumbnailUrl || ''
      }));
      setSpotifyLink('');
      setWebTrackInputOpen(false);
      if (!webSessionOn) setWebSessionOn(true);
      showToast(`🎵 Terdeteksi: ${meta.title}`);
    } catch (err) {
      showToast(err?.message || 'Gagal mendeteksi link Spotify.');
    } finally {
      setLookingUp(false);
    }
  };

  const handleEnterRoom = async (payload) => {
    const res = await createOrJoinRoom(payload);
    setProfile(res.profile);
    showToast(res.demo ? 'Masuk mode demo lokal!' : `Bergabung ke room ${res.profile.roomCode}`);
  };

  const handleLeaveRoom = () => {
    if (nativeApp) stopSpotMonitorService().catch(() => {});
    clearProfile();
    setProfile(null);
    setSettingsOpen(false);
    setWebSessionOn(false);
  };

  const handleSaveAlerts = (nextAlerts) => {
    saveAlerts(nextAlerts);
    setAlerts(nextAlerts);
    syncAlertsToNative(nextAlerts, profile);
    showToast('Pengaturan disimpan');
  };

  const handleCopyInvite = async () => {
    if (!profile?.roomCode) return;
    const inviteUrl = buildInviteUrl(profile.roomCode);
    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast(`Link undangan room ${profile.roomCode} disalin!`);
    } catch {
      showToast(`Kode room: ${profile.roomCode}`);
    }
  };

  const sortedMembers = useMemo(() => {
    const key = range === 'today' ? 'minutes_today' : range === 'week' ? 'minutes_week' : 'minutes_total';
    return [...members].sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0));
  }, [members, range]);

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
        showToast(`🚨 ${overtaker} baru menyalip posisimu ke #${myRank}!`);
        const cfg = alertsRef.current;
        if (cfg.botToken && cfg.chatId) {
          sendTelegramMessage({
            botToken: cfg.botToken,
            chatId: cfg.chatId,
            text: `🚨 [SpotRace] ${overtaker} baru menyalip ${profile.displayName} di room ${profile.roomCode}! Posisimu sekarang #${myRank}.`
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
    const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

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

  const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

  return (
    <div className={`app-shell ${myStatus === 'playing' ? 'is-live' : ''}`}>
      <div className="ambient-aurora" aria-hidden="true">
        <span className="aurora-blob a1" />
        <span className="aurora-blob a2" />
      </div>

      {/* Minimal single-row topbar */}
      <header className="topbar anim-in" style={{ '--delay': '0ms' }}>
        <div className="brand">
          <div className="brand-mark">
            <Headphones size={18} strokeWidth={2.3} />
          </div>
          <div>
            <h1>SpotRace</h1>
            <div className="brand-sub">{profile.roomName} · {profile.displayName}</div>
          </div>
        </div>

        <div className="topbar-actions">
          <button type="button" className="room-chip mono" onClick={handleCopyInvite} title="Salin link ajak teman">
            <Link2 size={13} />
            {profile.roomCode}
          </button>
          <button type="button" className="icon-btn" onClick={() => setOledOpen(true)} title="Mode OLED">
            <Moon size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setTutorialOpen(true)} title="Panduan setup">
            <HelpCircle size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setSettingsOpen(true)} title="Pengaturan">
            <Settings size={16} />
          </button>
        </div>
      </header>

      {apkUpdate?.hasUpdate && !updateBannerDismissed && (
        <div className="notice-bar update-banner anim-in" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 180 }}>
            <Download size={15} color="#1db954" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
              <span>
                {updateProgress?.phase === 'downloading'
                  ? `Mengunduh v${apkUpdate.remoteVersion}... ${updateProgress.percent >= 0 ? `${updateProgress.percent}%` : ''}`
                  : <>Update <strong>v{apkUpdate.remoteVersion}</strong> tersedia</>}
              </span>
              {updateProgress?.phase === 'downloading' && (
                <div className="bar-track" style={{ height: 4 }}>
                  <div className="bar-fill" style={{ width: `${Math.max(4, updateProgress.percent || 0)}%` }} />
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn-primary"
              style={{ height: 30, padding: '0 11px', fontSize: 12 }}
              disabled={updateProgress?.phase === 'downloading'}
              onClick={() => handleInAppUpdate(apkUpdate.downloadUrl)}
            >
              {updateProgress?.phase === 'downloading' ? 'Unduh...' : 'Update'}
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              aria-label="Tutup"
              onClick={() => setUpdateBannerDismissed(true)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {nativeApp && !live.hasNotificationAccess && !live.hasBroadcastSignal && (
        <div className="notice-bar anim-in" style={{ '--delay': '30ms' }}>
          <span>
            Aktifkan <strong>Status Siaran Perangkat</strong> di Spotify (tanpa perlu Setelan Terbatas) agar judul lagu terdeteksi otomatis.
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn-primary" style={{ height: 30, padding: '0 11px', fontSize: 12 }} onClick={() => openSpotifyApp()}>
              Buka Spotify
            </button>
            <button type="button" className="btn-secondary" style={{ height: 30, padding: '0 10px', fontSize: 12 }} onClick={() => openAppInfoSettings()}>
              Info (⋮)
            </button>
          </div>
        </div>
      )}

      <main className="dashboard-grid minimal">
        {/* Left: Clean Hero Control Card */}
        <section className={`card hero-card anim-in ${myStatus === 'playing' ? 'live-glow' : ''}`} style={{ '--delay': '60ms' }}>
          <div className="card-head">
            <span className={`status-pill ${myStatus}`}>
              <span className={`dot ${myStatus === 'playing' ? 'pulse' : ''}`} />
              {myStatus === 'playing' ? 'Live · Online' : myStatus === 'offline' ? 'Offline' : 'Standby'}
            </span>
            <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={loadRoom} title="Refresh">
              <RefreshCw size={14} />
            </button>
          </div>

          <div className={`now-playing-box ${myStatus === 'playing' ? 'playing' : ''}`}>
            {live.trackThumb ? (
              <img src={live.trackThumb} alt="" className="np-cover" />
            ) : (
              <div className={`disc ${myStatus === 'playing' ? 'spin-vinyl' : ''}`}>
                <Disc3 size={26} />
              </div>
            )}
            <div className="np-meta">
              <div className="np-title">
                {live.trackTitle || (myStatus === 'playing' ? 'Mendengarkan Spotify' : 'Siap memutar')}
              </div>
              <div className="np-artist">
                {live.trackArtist || (nativeApp ? 'Buka Spotify & tekan Play' : 'Tempel link lagu Spotify atau mulai sesi')}
              </div>
            </div>
            <div className={`eq-bars ${myStatus === 'playing' ? 'on' : ''}`} aria-hidden="true">
              <span /><span /><span /><span /><span />
            </div>
          </div>

          {activeLyricLine && (
            <button
              type="button"
              className="lyric-preview-btn"
              onClick={() => setPanelTab('lyrics')}
              title="Buka lirik lengkap"
            >
              <span>♪</span>
              <span className="lyric-preview-text">{activeLyricLine}</span>
            </button>
          )}

          {/* Primary Controls */}
          {nativeApp ? (
            <div className="media-controls">
              <button
                type="button"
                className="media-btn"
                aria-label="Sebelumnya"
                onClick={() => sendMediaControl('prev').then(() => showToast('⏮ Sebelumnya'))}
              >
                <SkipBack size={16} />
              </button>
              <button
                type="button"
                className="media-btn primary"
                onClick={() => {
                  const act = myStatus === 'playing' ? 'pause' : 'play';
                  sendMediaControl(act).then((r) =>
                    showToast(r?.ok ? (act === 'play' ? '▶ Play dikirim' : '⏸ Pause dikirim') : 'Buka Spotify dulu sekali')
                  );
                }}
              >
                {myStatus === 'playing' ? <Pause size={16} /> : <Play size={16} />}
                <span>{myStatus === 'playing' ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                className="media-btn"
                aria-label="Berikutnya"
                onClick={() => sendMediaControl('next').then(() => showToast('⏭ Berikutnya'))}
              >
                <SkipForward size={16} />
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="media-controls">
                {spotifyConnected ? (
                  <button
                    type="button"
                    className="media-btn primary"
                    onClick={() => setSettingsOpen(true)}
                  >
                    <Music2 size={15} />
                    <span>Spotify Auto-Detect Aktif</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="media-btn primary"
                      onClick={() => setSettingsOpen(true)}
                      title="Hubungkan akun Spotify agar lagu terdeteksi otomatis di web"
                    >
                      <Music2 size={15} />
                      <span>Hubungkan Spotify</span>
                    </button>
                    <button
                      type="button"
                      className={`media-btn ${webSessionOn ? 'stop' : ''}`}
                      onClick={() => setWebSessionOn((v) => !v)}
                    >
                      {webSessionOn ? <Square size={14} /> : <Play size={15} />}
                      <span>{webSessionOn ? 'Stop' : 'Manual'}</span>
                    </button>
                    <button
                      type="button"
                      className="media-btn"
                      onClick={() => setWebTrackInputOpen((v) => !v)}
                      title="Tempel link lagu Spotify"
                    >
                      <Link2 size={15} />
                    </button>
                  </>
                )}
              </div>
              {webTrackInputOpen && (
                <form className="link-detect-form" onSubmit={handleLookupSpotifyLink}>
                  <input
                    className="input"
                    style={{ height: 36, fontSize: 12.5 }}
                    placeholder="Tempel link https://open.spotify.com/track/..."
                    value={spotifyLink}
                    onChange={(e) => setSpotifyLink(e.target.value)}
                  />
                  <button type="submit" className="btn-primary" style={{ height: 36, padding: '0 12px', fontSize: 12 }} disabled={lookingUp}>
                    {lookingUp ? '...' : 'Deteksi'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Compact 3-stat strip */}
          <div className="metrics-row">
            <div className="metric-box">
              <span className="metric-label">Hari ini</span>
              <span className="metric-val brand num">{fmtMinutes(profile.minutesToday)}</span>
            </div>
            <div className="metric-box">
              <span className="metric-label">Minggu</span>
              <span className="metric-val num">{fmtMinutes(profile.minutesWeek)}</span>
            </div>
            <div className="metric-box">
              <span className="metric-label">Streak</span>
              <span className="metric-val num" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Flame size={15} color="#f59e0b" />
                {profile.streakDays || 1}h
              </span>
            </div>
          </div>

          {/* Slim Daily Goal Bar */}
          <div className="pace-slim">
            <div className="pace-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--ink-soft)' }}>
                <Target size={13} color="#1db954" />
                Target {fmtMinutes(dailyGoal)}
              </span>
              <span className="num" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                {goalPct >= 100
                  ? 'Tercapai!'
                  : `${goalPct}%${myStatus === 'playing' && etaClock ? ` · ETA ${etaClock}` : ''}`}
              </span>
            </div>
            <div className="bar-track" style={{ height: 6 }}>
              <div className={`bar-fill ${myStatus === 'playing' ? 'shimmer' : ''}`} style={{ width: `${goalPct}%` }} />
            </div>
          </div>

          {/* Minimal 1-line device meta */}
          <div className="health-strip num">
            <span className="health-item">
              {live.isOnline ? <Wifi size={13} color="#1db954" /> : <WifiOff size={13} color="#ef4444" />}
              {live.isOnline ? 'Online' : 'Offline'}
            </span>
            {nativeApp && (
              <>
                <span className="health-item">
                  {live.isCharging ? <BatteryCharging size={13} color="#38bdf8" /> : <BatteryMedium size={13} />}
                  {live.batteryPct}%
                </span>
                <span className={`health-item ${tempWarn ? 'danger' : ''}`}>
                  <Thermometer size={13} />
                  {Number(live.batteryTempC || 0).toFixed(0)}°C
                </span>
                <span className="health-item muted">
                  {live.hasNotificationAccess ? 'Notif' : live.hasBroadcastSignal ? 'Broadcast' : 'Fallback'}
                </span>
              </>
            )}
            <span className="health-item muted">Uptime {uptimePct}%</span>
          </div>
        </section>

        {/* Right: Clean Tabbed Panel (Leaderboard / Analitik / Riwayat) */}
        <section className="card anim-in" style={{ '--delay': '110ms' }}>
          <div className="card-head">
            <div className="seg" role="tablist" aria-label="Panel room">
              <button type="button" role="tab" aria-pressed={panelTab === 'leaderboard'} onClick={() => setPanelTab('leaderboard')}>
                Rank
              </button>
              <button type="button" role="tab" aria-pressed={panelTab === 'lyrics'} onClick={() => setPanelTab('lyrics')}>
                Lirik
              </button>
              <button type="button" role="tab" aria-pressed={panelTab === 'analytics'} onClick={() => setPanelTab('analytics')}>
                Grafik
              </button>
              <button type="button" role="tab" aria-pressed={panelTab === 'history'} onClick={() => setPanelTab('history')}>
                Log
              </button>
            </div>

            {panelTab === 'leaderboard' && (
              <div className="seg subtle" role="group" aria-label="Rentang">
                <button type="button" aria-pressed={range === 'today'} onClick={() => setRange('today')}>Hari</button>
                <button type="button" aria-pressed={range === 'week'} onClick={() => setRange('week')}>Mgg</button>
                <button type="button" aria-pressed={range === 'total'} onClick={() => setRange('total')}>All</button>
              </div>
            )}
          </div>

          {panelTab === 'leaderboard' && (
            <div className="lb-list">
              {sortedMembers.map((m, idx) => {
                const isMe = m.id === profile.memberId;
                const fresh = isMe || isHeartbeatFresh(m.last_heartbeat_at);
                const playing = fresh && m.is_playing && m.is_online;
                const score =
                  Number(range === 'today' ? m.minutes_today : range === 'week' ? m.minutes_week : m.minutes_total) || 0;
                const pct = Math.max(4, Math.min(100, (score / maxScore) * 100));

                const activeLyricIdx = lyricsData?.synced?.length && liveProgressMs > 0
    ? getActiveLyricIndex(lyricsData.synced, liveProgressMs)
    : -1;
  const activeLyricLine = activeLyricIdx >= 0
    ? lyricsData.synced[activeLyricIdx]?.text
    : lyricsData?.plain
      ? lyricsData.plain.split(/\r?\n/).find((l) => l.trim()) || ''
      : '';

  return (
                  <div key={m.id} className={`lb-row ${isMe ? 'me' : ''}`}>
                    <div className="lb-top">
                      <div className={`lb-rank ${idx === 0 ? 'r1 leader-pulse' : ''} num`}>#{idx + 1}</div>
                      <div className="lb-info">
                        <div className="lb-name">
                          <span>{m.display_name}</span>
                          {isMe && <span className="small-pill brand">Kamu</span>}
                          <span className={`status-pill ${playing ? 'playing' : !fresh || !m.is_online ? 'offline' : 'paused'}`} style={{ padding: '1px 7px', fontSize: 10 }}>
                            {playing ? <span className="eq-mini" aria-hidden="true"><i /><i /><i /></span> : <span className="dot" />}
                            {playing ? 'Live' : !fresh ? 'Stale' : !m.is_online ? 'Off' : 'Idle'}
                          </span>
                        </div>
                        <div className="lb-track">
                          {playing && m.track_title
                            ? `${m.track_title}${m.track_artist ? ` — ${m.track_artist}` : ''}`
                            : fmtRelative(m.last_heartbeat_at)}
                        </div>
                      </div>
                      <div className="lb-score num">
                        <strong>{fmtMinutes(score)}</strong>
                        <span>🔥 {m.streak_days || 1}h</span>
                      </div>
                    </div>
                    <div className="bar-track" style={{ height: 6 }}>
                      <div className={`bar-fill ${isMe ? '' : 'other'} ${idx === 0 && playing ? 'shimmer' : ''}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
              {sortedMembers.length <= 1 && (
                <button type="button" className="invite-empty-btn" onClick={handleCopyInvite}>
                  <Link2 size={14} /> Salin link undangan untuk ajak teman masuk room
                </button>
              )}
            </div>
          )}

          {panelTab === 'lyrics' && (
            <LyricsPanel
              trackTitle={live.trackTitle}
              trackArtist={live.trackArtist}
              lyricsData={lyricsData}
              loading={lyricsLoading}
              progressMs={liveProgressMs}
              isPlaying={live.isPlaying}
            />
          )}

          {panelTab === 'analytics' && (
            <AnalyticsPanel
              compact
              dailyHistory={dailyHistory}
              minutesToday={profile.minutesToday}
              logs={logs}
            />
          )}

          {panelTab === 'history' && (
            <div className="log-list">
              {logs.map((l) => (
                <div key={l.id} className="log-row">
                  <div className="log-left">
                    <strong>{l.track_title}</strong>
                    <span>{l.member_name} · {l.track_artist || 'Spotify'}</span>
                  </div>
                  <div className="log-right num">
                    <div>{Math.max(1, Math.round((l.seconds_listened || 0) / 60))}m</div>
                    <div>{fmtRelative(l.played_at_ms)}</div>
                  </div>
                </div>
              ))}
              {logs.length === 0 && (
                <p className="hint" style={{ textAlign: 'center', padding: '18px 0' }}>
                  Belum ada riwayat lagu tercatat.
                </p>
              )}
            </div>
          )}
        </section>
      </main>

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
        tgStatus={live.tgStatus}
        tgBotUsername={live.tgBotUsername}
        tgLastError={live.tgLastError}
        tgLastCommand={live.tgLastCommand}
        tgLastFromChat={live.tgLastFromChat}
        tgPollCount={live.tgPollCount}
        spotifyConnected={spotifyConnected}
        onSpotifyDisconnected={() => {
          setSpotifyConnected(false);
          setLive((prev) => ({ ...prev, isPlaying: false, trackTitle: '', trackArtist: '', trackThumb: '' }));
        }}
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
