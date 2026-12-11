import { registerSW } from 'virtual:pwa-register';
import { flushAll } from './data/autosave.js';
import { toast } from './ui/dom.js';
import { t } from './i18n/index.js';
import { BUILD, compareBuild, latestBuild } from './version.js';

// The service worker only caches app files. Project data lives in IndexedDB,
// which an app update never touches.

const RECHECK_MS = 60000;
let registration = null;
let updateSW = null;
let waiting = false;
let lastCheck = -Infinity;
let checking = null;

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
  bar.setAttribute('role', 'status');
  bar.innerHTML = `<span class="flex-1">${t('pwa.update')}</span>
    <button type="button" class="btn btn-primary btn-sm">${t('pwa.updateBtn')}</button>`;
  const button = bar.querySelector('button');
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = t('pwa.checking');
    try {
      const result = await checkForUpdate();
      if (result === 'updating') return;
      if (result === 'latest') bar.remove();
      else toast(t('pwa.serverUnknown'));
    } finally {
      button.disabled = false;
      button.textContent = t('pwa.updateBtn');
    }
  });
  document.body.append(bar);
}

/** Asks the server for a newer app version (the browser otherwise looks only on a fresh start). */
async function lookForUpdate(force = false) {
  if (checking) return checking;
  if (!force && (document.visibilityState === 'hidden' || Date.now() - lastCheck < RECHECK_MS)) return;
  lastCheck = Date.now();
  checking = (async () => {
    const server = await latestBuild();
    const state = compareBuild(BUILD, server);
    document.dispatchEvent(new CustomEvent('app-version-checked', { detail: server }));
    if (state === 'newer' || registration?.waiting) showBanner();
    if ((state === 'newer' || force) && registration && !registration.waiting && !registration.installing) {
      await registration.update().catch(() => {});
    }
    return state;
  })();
  try {
    return await checking;
  } finally {
    checking = null;
  }
}

export function setupPWA() {
  // Check the deployed build even when service worker registration is delayed or unavailable.
  const check = () => lookForUpdate();
  check();
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('online', () => { if (document.visibilityState === 'visible') lookForUpdate(true); });
  setInterval(check, RECHECK_MS);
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
      if (registration?.waiting) showBanner();
    },
  });
}

/**
 * The "check for a new version" button: installs and reloads into a newer version when there is
 * one. Returns 'updating' | 'latest' | 'unsupported'.
 */
export async function checkForUpdate() {
  if (!waiting && !registration?.waiting) {
    const state = await lookForUpdate(true);
    for (let i = 0; i < 40 && !waiting && !registration?.waiting && registration?.installing; i++) await new Promise((r) => setTimeout(r, 250));
    if (!waiting && !registration?.waiting) {
      if (state !== 'newer') return state === 'latest' ? 'latest' : 'unsupported';
      await hardReload();
      return 'updating';
    }
  }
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
  const scope = new URL(import.meta.env.BASE_URL, location.origin).href;
  try {
    const reg = await navigator.serviceWorker?.getRegistration(scope);
    if (reg?.scope === scope) await reg.unregister();
  } catch {
    /* ignore */
  }
  try {
    const keys = (await globalThis.caches?.keys?.()) ?? [];
    await Promise.all(keys.filter(k => k.startsWith('workbox-') && k.endsWith('-'+scope)).map(k => caches.delete(k)));
  } catch {
    /* ignore */
  }
  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
}
