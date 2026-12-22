import { useState } from 'react';
import { Headphones, RefreshCw } from 'lucide-react';
import { generateRoomCode } from '../lib/format';
import { isSupabaseConfigured } from '../lib/supabase';

export function Lobby({ onEnterRoom }) {
  const [mode, setMode] = useState('create');
  const [displayName, setDisplayName] = useState('');
  const [roomName, setRoomName] = useState('Adu Menit Spotify');
  const [roomCode, setRoomCode] = useState(() => generateRoomCode());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleMode = (next) => {
    setMode(next);
    setError('');
    if (next === 'create' && !roomCode) setRoomCode(generateRoomCode());
    if (next === 'join') setRoomCode('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onEnterRoom({
        mode,
        roomCode,
        roomName,
        displayName
      });
    } catch (err) {
      setError(err?.message || 'Gagal masuk ke room.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lobby-wrap">
      <form className="lobby-card" onSubmit={handleSubmit}>
        <div className="brand">
          <div className="brand-mark">
            <Headphones size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h1>SpotRace</h1>
            <div className="brand-sub">Live Spotify Minutes · Free &amp; Premium</div>
          </div>
        </div>

        <p className="hint">
          Pantau menit mendengarkan Spotify secara real-time bareng teman tanpa login OAuth ribet — cukup nama + kode room.
        </p>

        {!isSupabaseConfigured && (
          <div className="notice-bar info">
            Mode Demo lokal aktif (Supabase belum diset). Kamu tetap bisa tes semua fitur dashboard &amp; OLED saver!
          </div>
        )}

        <div className="seg" role="group" aria-label="Pilih mode room" style={{ width: '100%' }}>
          <button
            type="button"
            style={{ flex: 1 }}
            aria-pressed={mode === 'create'}
            onClick={() => handleMode('create')}
          >
            Buat Room
          </button>
          <button
            type="button"
            style={{ flex: 1 }}
            aria-pressed={mode === 'join'}
            onClick={() => handleMode('join')}
          >
            Gabung Room
          </button>
        </div>

        <div className="field">
          <label htmlFor="srName">Nama panggilan kamu</label>
          <input
            id="srName"
            className="input"
            maxLength={24}
            placeholder="Contoh: Bima"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        </div>

        {mode === 'create' && (
          <div className="field">
            <label htmlFor="srRoomName">Nama room</label>
            <input
              id="srRoomName"
              className="input"
              maxLength={32}
              placeholder="Contoh: Adu Menit Desember"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="srCode">Kode Room (4–6 huruf/angka)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="srCode"
              className="input mono"
              style={{ textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 700 }}
              maxLength={6}
              placeholder="AB12CD"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              required
            />
            {mode === 'create' && (
              <button
                type="button"
                className="icon-btn"
                style={{ width: 42, height: 42, flex: 'none' }}
                title="Acak kode room"
                onClick={() => setRoomCode(generateRoomCode())}
              >
                <RefreshCw size={16} />
              </button>
            )}
          </div>
        </div>

        {error && <p className="error-text">{error}</p>}

        <button type="submit" className="btn-primary" style={{ height: 44 }} disabled={busy}>
          {busy ? 'Menghubungkan...' : mode === 'create' ? 'Buat Room & Mulai' : 'Gabung Room'}
        </button>
      </form>
    </div>
  );
}
