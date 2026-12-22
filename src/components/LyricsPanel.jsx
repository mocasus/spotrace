import { useEffect, useRef } from 'react';
import { Music2 } from 'lucide-react';
import { getActiveLyricIndex } from '../lib/lyrics';

export function LyricsPanel({
  trackTitle,
  trackArtist,
  lyricsData,
  loading = false,
  progressMs = 0,
  isPlaying = false
}) {
  const activeRef = useRef(null);
  const synced = lyricsData?.synced || [];
  const hasSynced = synced.length > 0;
  const activeIdx = hasSynced && progressMs > 0 ? getActiveLyricIndex(synced, progressMs) : -1;

  useEffect(() => {
    if (activeIdx >= 0 && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeIdx]);

  if (!trackTitle) {
    return (
      <div className="lyrics-empty">
        <Music2 size={28} color="var(--muted)" />
        <strong>Belum ada lagu yang terdeteksi</strong>
        <span>Putar lagu di Spotify (atau tempel link lagu) untuk menampilkan lirik otomatis di sini.</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="lyrics-empty">
        <div className="eq-bars on" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
        <span>Mencari lirik <strong>{trackTitle}</strong>...</span>
      </div>
    );
  }

  if (lyricsData?.instrumental) {
    return (
      <div className="lyrics-empty">
        <Music2 size={28} color="#1db954" />
        <strong>Lagu Instrumental</strong>
        <span>Nikmati musiknya — tidak ada lirik vokal untuk lagu ini.</span>
      </div>
    );
  }

  if (!lyricsData || (!hasSynced && !lyricsData.plain)) {
    return (
      <div className="lyrics-empty">
        <Music2 size={28} color="var(--muted)" />
        <strong>Lirik belum ditemukan</strong>
        <span>Lirik untuk &ldquo;{trackTitle}&rdquo; belum tersedia di database lirik gratis (LRCLIB).</span>
      </div>
    );
  }

  return (
    <div className="lyrics-wrap">
      <div className="lyrics-meta">
        <strong>{trackTitle}</strong>
        <span>
          {trackArtist || 'Spotify'}
          {hasSynced && progressMs > 0 && isPlaying ? ' · Tersinkron live' : hasSynced ? ' · Lirik lengkap' : ''}
        </span>
      </div>

      <div className="lyrics-scroll">
        {hasSynced ? (
          synced.map((line, i) => {
            const isActive = i === activeIdx;
            const isPast = activeIdx >= 0 && i < activeIdx;
            return (
              <p
                key={`${line.timeMs}-${i}`}
                ref={isActive ? activeRef : null}
                className={`lyric-line ${isActive ? 'active' : ''} ${isPast ? 'past' : ''}`}
              >
                {line.text}
              </p>
            );
          })
        ) : (
          <pre className="lyrics-plain">{lyricsData.plain}</pre>
        )}
      </div>
    </div>
  );
}
