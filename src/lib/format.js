export function dayKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function weekKey(ts = Date.now()) {
  const d = new Date(ts);
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function makeId(prefix = 'm') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function fmtMinutes(mins) {
  const total = Math.max(0, Math.floor(Number(mins) || 0));
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h}j ${m}m` : `${h}j`;
}

export function fmtMinutesFull(mins) {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
    Math.max(0, Number(mins) || 0)
  );
}

export function fmtClock(ts = Date.now()) {
  return new Date(ts)
    .toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    .replace(/\./g, ':');
}

export function fmtRelative(ts) {
  if (!ts) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
  if (diffSec < 15) return 'baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  return `${Math.floor(diffHr / 24)} hr lalu`;
}

export function isHeartbeatFresh(heartbeatAt, maxAgeMs = 95000) {
  if (!heartbeatAt) return false;
  return Date.now() - new Date(heartbeatAt).getTime() <= maxAgeMs;
}
