const lyricsCache = new Map();

export function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return [];
  const lines = [];
  const re = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)/;

  for (const raw of lrcText.split(/\r?\n/)) {
    const match = raw.match(re);
    if (!match) continue;
    const min = parseInt(match[1], 10) || 0;
    const sec = parseInt(match[2], 10) || 0;
    const fracRaw = match[3] || '0';
    const ms =
      fracRaw.length === 1
        ? parseInt(fracRaw, 10) * 100
        : fracRaw.length === 2
          ? parseInt(fracRaw, 10) * 10
          : parseInt(fracRaw.slice(0, 3), 10);
    const timeMs = min * 60000 + sec * 1000 + ms;
    const text = match[4].trim();
    lines.push({ timeMs, text: text || '♪' });
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

export async function fetchLyrics({ title, artist }) {
  const cleanTitle = String(title || '').replace(/\s*\([^)]*(remaster|feat|ft|version|edit|live)[^)]*\)/gi, '').trim();
  const cleanArtist = String(artist || '').split(',')[0].trim();
  if (!cleanTitle) return null;

  const cacheKey = `${cleanTitle.toLowerCase()}|${cleanArtist.toLowerCase()}`;
  if (lyricsCache.has(cacheKey)) return lyricsCache.get(cacheKey);

  // 1. Exact lookup via LRCLIB (free, open, zero API key, CORS enabled)
  if (cleanArtist && cleanArtist.toLowerCase() !== 'spotify') {
    try {
      const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(cleanArtist)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data?.syncedLyrics || data?.plainLyrics) {
          const parsed = {
            synced: parseLrc(data.syncedLyrics),
            plain: String(data.plainLyrics || '').trim(),
            trackName: data.trackName || cleanTitle,
            artistName: data.artistName || cleanArtist,
            instrumental: !!data.instrumental
          };
          lyricsCache.set(cacheKey, parsed);
          return parsed;
        }
      }
    } catch {
      // fall through to search
    }
  }

  // 2. Fallback search
  try {
    const query = cleanArtist && cleanArtist.toLowerCase() !== 'spotify'
      ? `${cleanTitle} ${cleanArtist}`
      : cleanTitle;
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) {
      lyricsCache.set(cacheKey, null);
      return null;
    }
    const best = list.find((item) => item.syncedLyrics) || list.find((item) => item.plainLyrics) || list[0];
    const parsed = best
      ? {
          synced: parseLrc(best.syncedLyrics),
          plain: String(best.plainLyrics || '').trim(),
          trackName: best.trackName || cleanTitle,
          artistName: best.artistName || cleanArtist,
          instrumental: !!best.instrumental
        }
      : null;
    lyricsCache.set(cacheKey, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function getActiveLyricIndex(syncedLines, progressMs) {
  if (!Array.isArray(syncedLines) || !syncedLines.length) return -1;
  const t = Math.max(0, Number(progressMs) || 0);
  let active = 0;
  for (let i = 0; i < syncedLines.length; i += 1) {
    if (syncedLines[i].timeMs <= t + 300) active = i;
    else break;
  }
  return active;
}
