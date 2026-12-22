import { APP_VERSION, APP_VERSION_CODE, GITHUB_REPO, RELEASE_APK_URL } from './appVersion';
import {
  downloadAndInstallNativeApk,
  getNativeAppInfo,
  isNativeAndroid,
  openExternalUrl,
  subscribeApkDownloadProgress
} from './nativeBridge';

function parseSemver(v) {
  const parts = String(v || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export async function getInstalledVersion() {
  if (isNativeAndroid()) {
    try {
      const info = await getNativeAppInfo();
      if (info?.versionName) {
        return {
          versionName: info.versionName,
          versionCode: Number(info.versionCode) || APP_VERSION_CODE
        };
      }
    } catch {
      // fallback to bundled constants
    }
  }
  return { versionName: APP_VERSION, versionCode: APP_VERSION_CODE };
}

export async function checkForApkUpdate() {
  const installed = await getInstalledVersion();
  const apiUrl = `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/android-latest`;
  const res = await fetch(apiUrl, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store'
  });
  if (res.status === 404) {
    throw new Error('Rilis belum dapat diakses (pastikan repo GitHub public untuk auto-update tanpa token).');
  }
  if (!res.ok) {
    throw new Error(`Tidak dapat memeriksa rilis (HTTP ${res.status}).`);
  }
  const data = await res.json();
  const body = String(data?.body || '');
  const markerMatch = body.match(/<!--\s*version:([\d.]+)\+(\d+)\s*-->/i);
  const titleMatch = String(data?.name || '').match(/v([\d.]+)/i);

  const remoteVersion = markerMatch?.[1] || titleMatch?.[1] || '';
  const remoteCode = markerMatch?.[2] ? Number(markerMatch[2]) : 0;

  const apkAsset = Array.isArray(data?.assets)
    ? data.assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.apk'))
    : null;
  const downloadUrl = apkAsset?.browser_download_url || RELEASE_APK_URL;

  let hasUpdate = false;
  if (remoteCode > 0 && installed.versionCode > 0) {
    hasUpdate = remoteCode > installed.versionCode;
  } else if (remoteVersion) {
    hasUpdate = compareSemver(remoteVersion, installed.versionName) > 0;
  }

  return {
    installedVersion: installed.versionName,
    installedCode: installed.versionCode,
    remoteVersion: remoteVersion || data?.tag_name || 'terbaru',
    remoteCode,
    hasUpdate,
    downloadUrl,
    publishedAt: apkAsset?.updated_at || data?.published_at || '',
    sizeBytes: Number(apkAsset?.size) || 0
  };
}

export async function openApkDownload(url) {
  const target = url || RELEASE_APK_URL;
  if (isNativeAndroid()) {
    await openExternalUrl(target);
    return;
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}

export { downloadAndInstallNativeApk, subscribeApkDownloadProgress, RELEASE_APK_URL };
