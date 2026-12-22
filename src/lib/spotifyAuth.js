const SPOTIFY_AUTH_KEY = 'spotrace.spotifyAuth.v1';
const SPOTIFY_PKCE_KEY = 'spotrace.spotifyPkce.v1';

const SCOPES = 'user-read-currently-playing user-read-playback-state user-read-recently-played';

export function getEnvSpotifyClientId() {
  return (import.meta.env.VITE_SPOTIFY_CLIENT_ID || '').trim();
}

export function getSpotifyRedirectUri() {
  return `${window.location.origin}${window.location.pathname}`;
}

export function loadSpotifyAuth() {
  try {
    const raw = localStorage.getItem(SPOTIFY_AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSpotifyAuth(auth) {
  try {
    localStorage.setItem(SPOTIFY_AUTH_KEY, JSON.stringify(auth));
  } catch {
    // ignore
  }
}

export function disconnectSpotify() {
  localStorage.removeItem(SPOTIFY_AUTH_KEY);
  localStorage.removeItem(SPOTIFY_PKCE_KEY);
}

function base64UrlEncode(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(len = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

export async function startSpotifyLogin(customClientId) {
  const clientId = (customClientId || getEnvSpotifyClientId()).trim();
  if (!clientId) {
    throw new Error('Masukkan Spotify Client ID terlebih dahulu (gratis dari developer.spotify.com).');
  }
  const verifier = randomString(64);
  const state = randomString(16);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(digest);
  const redirectUri = getSpotifyRedirectUri();

  localStorage.setItem(
    SPOTIFY_PKCE_KEY,
    JSON.stringify({ clientId, verifier, state, redirectUri })
  );

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES,
    redirect_uri: redirectUri,
    state,
    code_challenge_method: 'S256',
    code_challenge: challenge
  });

  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
}

export async function handleSpotifyCallbackIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const errParam = params.get('error');
  const state = params.get('state');

  if (!code && !errParam) return { handled: false };

  // Clean URL immediately
  if (window.history?.replaceState) {
    window.history.replaceState({}, '', window.location.pathname);
  }

  if (errParam) {
    localStorage.removeItem(SPOTIFY_PKCE_KEY);
    return { handled: true, error: `Login Spotify dibatalkan: ${errParam}` };
  }

  const rawPkce = localStorage.getItem(SPOTIFY_PKCE_KEY);
  localStorage.removeItem(SPOTIFY_PKCE_KEY);
  if (!rawPkce) {
    return { handled: true, error: 'Sesi login Spotify kadaluarsa, silakan coba lagi.' };
  }

  const pkce = JSON.parse(rawPkce);
  if (state && pkce.state && state !== pkce.state) {
    return { handled: true, error: 'State OAuth tidak cocok. Silakan ulangi login.' };
  }

  const body = new URLSearchParams({
    client_id: pkce.clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: pkce.redirectUri,
    code_verifier: pkce.verifier
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    return {
      handled: true,
      error: data.error_description || data.error || 'Gagal menukar kode login Spotify.'
    };
  }

  const auth = {
    clientId: pkce.clientId,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000
  };
  saveSpotifyAuth(auth);
  return { handled: true, auth };
}

async function refreshSpotifyToken(auth) {
  if (!auth?.refreshToken || !auth?.clientId) return null;
  const body = new URLSearchParams({
    client_id: auth.clientId,
    grant_type: 'refresh_token',
    refresh_token: auth.refreshToken
  });
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) return null;
  const next = {
    ...auth,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || auth.refreshToken,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000
  };
  saveSpotifyAuth(next);
  return next;
}

async function getValidToken() {
  let auth = loadSpotifyAuth();
  if (!auth?.accessToken) return null;
  if (Date.now() >= (auth.expiresAt || 0) - 60000) {
    auth = await refreshSpotifyToken(auth);
  }
  return auth?.accessToken || null;
}

export async function fetchSpotifyCurrentlyPlaying() {
  let token = await getValidToken();
  if (!token) return { connected: false, isPlaying: false };

  let res = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });

  if (res.status === 401) {
    const refreshed = await refreshSpotifyToken(loadSpotifyAuth());
    if (!refreshed?.accessToken) {
      disconnectSpotify();
      return { connected: false, isPlaying: false, error: 'Sesi Spotify berakhir. Silakan hubungkan ulang.' };
    }
    token = refreshed.accessToken;
    res = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store'
    });
  }

  if (res.status === 204) {
    return { connected: true, isPlaying: false };
  }

  if (res.status === 403) {
    return {
      connected: true,
      isPlaying: false,
      error: 'Akses ditolak (403): pastikan email Spotify kamu sudah ditambahkan di User Management pada developer.spotify.com.'
    };
  }

  if (res.status === 429) {
    return { connected: true, isPlaying: false, rateLimited: true };
  }

  if (!res.ok) {
    return { connected: true, isPlaying: false, error: `Spotify API HTTP ${res.status}` };
  }

  const data = await res.json().catch(() => null);
  if (!data || !data.item) {
    return { connected: true, isPlaying: !!data?.is_playing };
  }

  const artists = Array.isArray(data.item.artists)
    ? data.item.artists.map((a) => a.name).filter(Boolean).join(', ')
    : '';
  const images = Array.isArray(data.item.album?.images) ? data.item.album.images : [];
  const thumb = images[1]?.url || images[0]?.url || '';

  return {
    connected: true,
    isPlaying: !!data.is_playing,
    trackTitle: data.item.name || '',
    trackArtist: artists || 'Spotify',
    trackAlbum: data.item.album?.name || '',
    trackThumb: thumb,
    progressMs: Number(data.progress_ms) || 0,
    durationMs: Number(data.item.duration_ms) || 0,
    syncedAtMs: Date.now()
  };
}
