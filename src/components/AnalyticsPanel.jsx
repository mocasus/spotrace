import { useMemo, useState } from 'react';
import { BarChart3, Disc3, Mic2 } from 'lucide-react';
import { dayKey, fmtMinutes } from '../lib/format';

function getLast7Days() {
  const days = [];
  const labelFmt = new Intl.DateTimeFormat('id-ID', { weekday: 'short' });
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push({
      key: dayKey(d),
      label: i === 0 ? 'Hari' : labelFmt.format(d).slice(0, 3)
    });
  }
  return days;
}

export function AnalyticsPanel({ dailyHistory = {}, minutesToday = 0, logs = [], compact = false }) {
  const [tab, setTab] = useState('tracks'); // tracks | artists

  const chartDays = useMemo(() => {
    const todayKey = dayKey();
    const raw = getLast7Days().map((d) => ({
      ...d,
      minutes: d.key === todayKey ? Math.max(Number(dailyHistory[d.key]) || 0, Number(minutesToday) || 0) : Number(dailyHistory[d.key]) || 0,
      isToday: d.key === todayKey
    }));
    const maxMin = Math.max(60, ...raw.map((r) => r.minutes));
    return { raw, maxMin };
  }, [dailyHistory, minutesToday]);

  const topTracks = useMemo(() => {
    const map = new Map();
    logs.forEach((l) => {
      const title = String(l.track_title || '').trim();
      if (!title) return;
      const artist = String(l.track_artist || 'Spotify').trim();
      const k = `${title.toLowerCase()}|${artist.toLowerCase()}`;
      const cur = map.get(k) || { title, artist, seconds: 0, plays: 0 };
      cur.seconds += Number(l.seconds_listened) || 60;
      cur.plays += 1;
      map.set(k, cur);
    });
    return [...map.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 5);
  }, [logs]);

  const topArtists = useMemo(() => {
    const map = new Map();
    logs.forEach((l) => {
      const artist = String(l.track_artist || '').trim();
      if (!artist) return;
      const k = artist.toLowerCase();
      const cur = map.get(k) || { artist, seconds: 0, plays: 0 };
      cur.seconds += Number(l.seconds_listened) || 60;
      cur.plays += 1;
      map.set(k, cur);
    });
    return [...map.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 5);
  }, [logs]);

  const weekTotal = chartDays.raw.reduce((sum, d) => sum + d.minutes, 0);

  return (
    <div className={compact ? 'analytics-stack' : 'analytics-grid'}>
      {/* 7-day bar chart */}
      <div className="card">
        <div className="card-head">
          <h2 className="card-title">
            <BarChart3 size={17} color="#1db954" />
            Grafik Menit 7 Hari
          </h2>
          <span className="small-pill brand num">Total {fmtMinutes(weekTotal)}</span>
        </div>

        <div className="chart-7d" role="img" aria-label="Grafik menit mendengarkan 7 hari terakhir">
          {chartDays.raw.map((d) => {
            const pct = d.minutes > 0 ? Math.max(8, Math.round((d.minutes / chartDays.maxMin) * 100)) : 4;
            return (
              <div key={d.key} className="chart-col">
                <span className="chart-val num">{d.minutes > 0 ? fmtMinutes(d.minutes) : '·'}</span>
                <div className="chart-bar-wrap">
                  <div
                    className={`chart-bar ${d.isToday ? 'today' : ''} ${d.minutes > 0 ? '' : 'empty'}`}
                    style={{ height: `${pct}%` }}
                    title={`${d.label}: ${fmtMinutes(d.minutes)}`}
                  />
                </div>
                <span className={`chart-day ${d.isToday ? 'today' : ''}`}>{d.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Songs / Top Artists */}
      <div className="card">
        <div className="card-head">
          <h2 className="card-title">
            {tab === 'tracks' ? <Disc3 size={17} color="#38bdf8" /> : <Mic2 size={17} color="#f59e0b" />}
            Top {tab === 'tracks' ? 'Lagu' : 'Artis'} Room
          </h2>
          <div className="seg" role="group" aria-label="Filter top">
            <button type="button" aria-pressed={tab === 'tracks'} onClick={() => setTab('tracks')}>
              Lagu
            </button>
            <button type="button" aria-pressed={tab === 'artists'} onClick={() => setTab('artists')}>
              Artis
            </button>
          </div>
        </div>

        <div className="log-list">
          {tab === 'tracks' ? (
            topTracks.length > 0 ? (
              topTracks.map((t, i) => (
                <div key={`${t.title}-${t.artist}`} className="top-row">
                  <span className={`lb-rank ${i === 0 ? 'r1' : ''} num`} style={{ width: 24, height: 24, fontSize: 11 }}>
                    {i + 1}
                  </span>
                  <div className="log-left" style={{ flex: 1 }}>
                    <strong>{t.title}</strong>
                    <span>{t.artist}</span>
                  </div>
                  <div className="log-right num">
                    <strong style={{ color: 'var(--brand)' }}>{Math.max(1, Math.round(t.seconds / 60))}m</strong>
                    <div>{t.plays}× putar</div>
                  </div>
                </div>
              ))
            ) : (
              <p className="hint">Belum cukup data lagu. Putar Spotify beberapa saat agar ranking muncul otomatis.</p>
            )
          ) : topArtists.length > 0 ? (
            topArtists.map((a, i) => (
              <div key={a.artist} className="top-row">
                <span className={`lb-rank ${i === 0 ? 'r1' : ''} num`} style={{ width: 24, height: 24, fontSize: 11 }}>
                  {i + 1}
                </span>
                <div className="log-left" style={{ flex: 1 }}>
                  <strong>{a.artist}</strong>
                  <span>{a.plays}× diputar di room</span>
                </div>
                <div className="log-right num">
                  <strong style={{ color: '#f59e0b' }}>{Math.max(1, Math.round(a.seconds / 60))}m</strong>
                </div>
              </div>
            ))
          ) : (
            <p className="hint">Belum cukup data artis. Putar Spotify untuk mengisi ranking artis favorit room!</p>
          )}
        </div>
      </div>
    </div>
  );
}
