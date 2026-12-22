// Auto-detect track metadata from any Spotify URL using official public oEmbed (zero API key!)
export async function fetchSpotifyTrackMeta(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) throw new Error('Tempel link lagu/album/playlist Spotify terlebih dahulu.');
  if (!/open\.spotify\.com\//i.test(input)) {
    throw new Error('Link harus berasal dari open.spotify.com (contoh: https://open.spotify.com/track/...).');
  }
  const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(input)}`;
  const res = await fetch(oembedUrl);
  if (!res.ok) {
    throw new Error('Lagu Spotify tidak ditemukan. Pastikan link publik & valid.');
  }
  const data = await res.json();
  const rawTitle = String(data?.title || '').trim();
  let title = rawTitle;
  let artist = 'Spotify';

  // Spotify oEmbed sometimes formats as "Track - song and lyrics by Artist | Spotify" or plain title
  if (rawTitle.includes(' by ')) {
    const [left, right] = rawTitle.split(' by ');
    title = left.replace(/\s*-\s*song.*$/i, '').trim();
    artist = right.replace(/\s*\|\s*Spotify.*$/i, '').trim() || 'Spotify';
  }

  return {
    title: title || 'Lagu Spotify',
    artist,
    thumbnailUrl: data?.thumbnail_url || ''
  };
}

export function buildInviteUrl(roomCode) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', roomCode);
  return url.toString();
}
