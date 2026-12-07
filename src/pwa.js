import { registerSW } from 'virtual:pwa-register';
import { flushAll } from './data/autosave.js';
import { toast } from './ui/dom.js';
import { t } from './i18n/index.js';
import { BUILD, compareBuild, latestBuild } from './version.js';

// The service worker only caches app files. Project data lives in IndexedDB,
// which an app update never touches.

const RECHECK_MS = 10 * 60 * 1000; // at most one automatic check per 10 minutes
let registration = null;
let updateSW = null;
let waiting = false;
let lastCheck = 0;

async function applyUpdate() {
  await flushAll().catch(() => {});
  // Reload once the new version takes over (the plugin does too, but only after its own prompt).
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  updateSW?.(true);
}

function showBanner(hard = false) {
  if (document.getElementById('update-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'update-banner';
  bar.className = 'update-banner';
  bar.innerHTML = `<span class="flex-1">${t('pwa.update')}</span>
    <button type="button" class="btn btn-primary btn-sm">${t('pwa.updateBtn')}</button>`;
  // hard: the server has a newer build that the service worker has not picked up.
  bar.querySelector('button').addEventListener('click', () => (hard && !waiting ? hardReload() : applyUpdate()));
  document.body.append(bar);
}

/** Asks the server for a newer app version (the browser otherwise looks only on a fresh start). */
function lookForUpdate(force = false) {
  if (!registration || (!force && Date.now() - lastCheck < RECHECK_MS)) return Promise.resolve();
  lastCheck = Date.now();
  return registration
    .update()
    .catch(() => {})
    .then(serverCheck);
}

/** The server says a newer build is out, yet no new version is waiting: offer to reload it. */
async function serverCheck() {
  if (waiting) return;
  if (compareBuild(BUILD, await latestBuild()) !== 'newer') return;
  // A new service worker may still be downloading; give it a moment before the fallback.
  for (let i = 0; i < 40 && !waiting && (registration?.installing || registration?.waiting); i++) await new Promise((r) => setTimeout(r, 250));
  if (registration?.waiting) waiting = true;
  showBanner(!waiting);
}

export function setupPWA() {
  if (!('serviceWorker' in navigator)) return;
  updateSW = registerSW({
    onNeedRefresh() {
      waiting = true;
      showBanner();
    },
    onOfflineReady() {
      toast(t('pwa.offlineReady'));
    },
    onRegisteredSW(_url, r) {
      registration = r ?? null;
      lastCheck = Date.now();
      serverCheck();
      // An installed app is often left open for days: look again when it comes back to the
      // screen, and every hour while it stays open.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') lookForUpdate();
      });
      setInterval(() => lookForUpdate(true), 60 * 60 * 1000);
    },
  });
}

/**
 * The "check for a new version" button: installs and reloads into a newer version when there is
 * one. Returns 'updating' | 'latest' | 'unsupported'.
 */
export async function checkForUpdate() {
  if (!registration || !updateSW) return 'unsupported';
  if (!waiting) {
    await lookForUpdate(true);
    // A newer version found is downloaded first; wait for it a little.
    for (let i = 0; i < 40 && !waiting && (registration.installing || registration.waiting); i++) await new Promise((r) => setTimeout(r, 250));
    if (registration.waiting) waiting = true;
  }
  if (!waiting) return 'latest';
  await applyUpdate();
  return 'updating';
}

/**
 * Last resort when the normal update does not come through (an old service worker or a stale
 * cache): drop the app's cached files and its service worker, then load the page from the
 * server. Records live in IndexedDB and are not touched.
 */
export async function hardReload() {
  await flushAll().catch(() => {});
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {
    /* ignore */
  }
  try {
    const keys = (await globalThis.caches?.keys?.()) ?? [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch {
    /* ignore */
  }
  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
}
