import { supabase } from './supabase';
import { dayKey, makeId, weekKey } from './format';

const LOCAL_PROFILE_KEY = 'spotrace.profile.v1';
const LOCAL_ALERTS_KEY = 'spotrace.alerts.v1';
const LOCAL_DEMO_KEY = 'spotrace.demoRoom.v1';
const LOCAL_HISTORY_KEY = 'spotrace.history.v1';
const LOCAL_UPTIME_KEY = 'spotrace.uptime.v1';
const LOCAL_ONBOARDED_KEY = 'spotrace.onboarded.v1';

export const DEFAULT_ALERTS = {
  enabled: true,
  botToken: '',
  chatId: '',
  stopAlertSec: 60,
  tempAlertC: 42,
  notifyRecovery: true,
  notifyOvertake: true,
  autoResumeEnabled: true,
  remoteControlEnabled: true,
  autoResumeDelaySec: 25,
  dailyGoalMin: 600,
  oledDimOpacity: 0.72
};

export function hasCompletedOnboarding() {
  try {
    return localStorage.getItem(LOCAL_ONBOARDED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted() {
  try {
    localStorage.setItem(LOCAL_ONBOARDED_KEY, '1');
  } catch {
    // ignore
  }
}

export function loadDailyHistory() {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveDailyHistory(map) {
  try {
    const keys = Object.keys(map).sort().slice(-30);
    const trimmed = {};
    keys.forEach((k) => {
      trimmed[k] = map[k];
    });
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

export function loadUptimeStats() {
  const tk = dayKey();
  try {
    const raw = localStorage.getItem(LOCAL_UPTIME_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.todayKey === tk) return parsed;
  } catch {
    // ignore
  }
  return { todayKey: tk, playingTicks: 0, totalTicks: 0, drops: 0 };
}

export function saveUptimeStats(stats) {
  try {
    localStorage.setItem(LOCAL_UPTIME_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveProfile(profile) {
  localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile));
}

export function clearProfile() {
  localStorage.removeItem(LOCAL_PROFILE_KEY);
}

export function loadAlerts() {
  try {
    const raw = localStorage.getItem(LOCAL_ALERTS_KEY);
    return raw ? { ...DEFAULT_ALERTS, ...JSON.parse(raw) } : { ...DEFAULT_ALERTS };
  } catch {
    return { ...DEFAULT_ALERTS };
  }
}

export function saveAlerts(alerts) {
  localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(alerts));
}

function loadDemoRoom() {
  try {
    const raw = localStorage.getItem(LOCAL_DEMO_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const now = Date.now();
  const tk = dayKey(now);
  const wk = weekKey(now);
  return {
    members: [
      {
        id: 'demo_friend_1',
        room_code: 'DEMO24',
        display_name: 'Raka',
        is_playing: true,
        is_online: true,
        track_title: 'Evaluasi',
        track_artist: 'Hindia',
        track_album: 'Menari dengan Bayangan',
        battery_pct: 84,
        battery_temp_c: 34.2,
        is_charging: true,
        minutes_today: 312,
        minutes_week: 1480,
        minutes_total: 4920,
        streak_days: 9,
        today_key: tk,
        week_key: wk,
        last_heartbeat_at: new Date(now).toISOString()
      }
    ],
    logs: [
      {
        id: 'log_d1',
        room_code: 'DEMO24',
        member_id: 'demo_friend_1',
        member_name: 'Raka',
        track_title: 'Evaluasi',
        track_artist: 'Hindia',
        seconds_listened: 194,
        played_at_ms: now - 120000
      },
      {
        id: 'log_d2',
        room_code: 'DEMO24',
        member_id: 'demo_friend_1',
        member_name: 'Raka',
        track_title: 'Bertaut',
        track_artist: 'Nadin Amizah',
        seconds_listened: 316,
        played_at_ms: now - 480000
      }
    ]
  };
}

function saveDemoRoom(data) {
  try {
    localStorage.setItem(LOCAL_DEMO_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export async function createOrJoinRoom({ mode, roomCode, roomName, displayName, existingMemberId }) {
  const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const cleanName = displayName.trim().slice(0, 24);
  if (!cleanCode || cleanCode.length < 4) throw new Error('Kode room minimal 4 karakter.');
  if (!cleanName) throw new Error('Nama panggilan wajib diisi.');

  const memberId = existingMemberId || makeId('mem');
  const now = new Date();
  const profile = {
    memberId,
    roomCode: cleanCode,
    roomName: (roomName || `Room ${cleanCode}`).trim().slice(0, 32),
    displayName: cleanName,
    minutesToday: 0,
    minutesWeek: 0,
    minutesTotal: 0,
    streakDays: 1,
    todayKey: dayKey(now),
    weekKey: weekKey(now)
  };

  if (!supabase) {
    saveProfile(profile);
    return { profile, demo: true };
  }

  if (mode === 'create') {
    const { error: roomErr } = await supabase
      .from('rooms')
      .upsert({ code: cleanCode, name: profile.roomName });
    if (roomErr) throw new Error(roomErr.message || 'Gagal membuat room.');
  } else {
    const { data: roomData, error: findErr } = await supabase
      .from('rooms')
      .select('code, name')
      .eq('code', cleanCode)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message || 'Gagal memeriksa kode room.');
    if (!roomData) throw new Error(`Room "${cleanCode}" tidak ditemukan. Cek kode dari temanmu.`);
    profile.roomName = roomData.name || profile.roomName;
  }

  const { error: memErr } = await supabase.from('members').upsert({
    id: memberId,
    room_code: cleanCode,
    display_name: cleanName,
    is_playing: false,
    is_online: true,
    today_key: profile.todayKey,
    week_key: profile.weekKey,
    last_heartbeat_at: now.toISOString(),
    updated_at: now.toISOString()
  });
  if (memErr) throw new Error(memErr.message || 'Gagal bergabung ke room.');

  saveProfile(profile);
  return { profile, demo: false };
}

export async function fetchRoomSnapshot(roomCode, localMember) {
  if (!supabase) {
    const demo = loadDemoRoom();
    const list = [...demo.members.filter((m) => m.id !== localMember?.id)];
    if (localMember) list.unshift(localMember);
    return { members: list, logs: demo.logs };
  }

  const [memRes, logRes] = await Promise.all([
    supabase
      .from('members')
      .select('*')
      .eq('room_code', roomCode)
      .order('minutes_week', { ascending: false }),
    supabase
      .from('track_logs')
      .select('*')
      .eq('room_code', roomCode)
      .order('played_at_ms', { ascending: false })
      .limit(20)
  ]);

  if (memRes.error) throw new Error(memRes.error.message);
  return {
    members: memRes.data || [],
    logs: logRes.data || []
  };
}

export async function pushMemberHeartbeat(member) {
  if (!member?.id || !member?.room_code) return;
  const payload = {
    ...member,
    last_heartbeat_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  if (!supabase) {
    const demo = loadDemoRoom();
    const idx = demo.members.findIndex((m) => m.id === member.id);
    if (idx >= 0) demo.members[idx] = payload;
    else demo.members.unshift(payload);
    saveDemoRoom(demo);
    return;
  }

  await supabase.from('members').upsert(payload);
}

export async function pushTrackLog(entry) {
  if (!entry?.room_code || !entry?.track_title) return;
  if (!supabase) {
    const demo = loadDemoRoom();
    demo.logs = [entry, ...demo.logs].slice(0, 20);
    saveDemoRoom(demo);
    return;
  }
  await supabase.from('track_logs').upsert(entry);
}

export function subscribeRoom(roomCode, { onMember, onLog }) {
  if (!supabase || !roomCode) return () => {};
  const channel = supabase
    .channel(`spotrace:${roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'members', filter: `room_code=eq.${roomCode}` },
      (payload) => {
        if (payload.new) onMember?.(payload.new);
      }
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'track_logs', filter: `room_code=eq.${roomCode}` },
      (payload) => {
        if (payload.new) onLog?.(payload.new);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
