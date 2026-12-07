/*
 * Which version of the app is running, and which one the server has. Every build writes
 * version.json (commit id + build time) next to index.html; the app never caches that file, so
 * asking for it shows whether a newer version has been deployed, even when the browser or the
 * installed app still runs an old copy.
 */

export const BUILD = __APP_BUILD__;

const pad = (n) => String(n).padStart(2, '0');

/** "2026-12-07 15:20" in this device's time zone; '' for a missing or bad date. */
export function builtText(iso) {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "f6b6bcc · 2026-12-07 15:20" */
export const versionText = (b = BUILD) => [b?.id, builtText(b?.built)].filter(Boolean).join(' · ');

/** The server's newest build, or null (offline, dev server without the file …). */
export async function latestBuild(base = import.meta.env?.BASE_URL ?? '/') {
  try {
    const res = await fetch(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const b = await res.json();
    return b && typeof b.id === 'string' ? b : null;
  } catch {
    return null;
  }
}

/** 'latest' | 'newer' (the server has a later build) | 'unknown' */
export function compareBuild(mine, server) {
  if (!server?.id || !mine?.id) return 'unknown';
  if (server.id === mine.id) return 'latest';
  const a = Date.parse(mine.built);
  const b = Date.parse(server.built);
  if (Number.isFinite(a) && Number.isFinite(b) && b <= a) return 'latest'; // this copy is newer (a local build)
  return 'newer';
}
