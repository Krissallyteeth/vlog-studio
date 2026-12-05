import { registerSW } from 'virtual:pwa-register';
import { flushAll } from './data/autosave.js';
import { toast } from './ui/dom.js';
import { t } from './i18n/index.js';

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

function showBanner() {
  if (document.getElementById('update-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'update-banner';
  bar.className = 'update-banner';
  bar.innerHTML = `<span class="flex-1">${t('pwa.update')}</span>
    <button type="button" class="btn btn-primary btn-sm">${t('pwa.updateBtn')}</button>`;
  bar.querySelector('button').addEventListener('click', applyUpdate);
  document.body.append(bar);
}

/** Asks the server for a newer app version (the browser otherwise looks only on a fresh start). */
function lookForUpdate(force = false) {
  if (!registration || (!force && Date.now() - lastCheck < RECHECK_MS)) return Promise.resolve();
  lastCheck = Date.now();
  return registration.update().catch(() => {});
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
