import { getSyncState, onSyncState, syncNow } from '../../data/sync.js';
import { getOutbox } from '../../xhs/db.js';
import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { HOME_NAV, bottomNav, mount } from '../../ui/layout.js';

/**
 * The header line: the real sync state, not a fixed label. An error shows how many changes are
 * still waiting on this device and a "sync now" button; signed out sends to the settings.
 */
function syncLineHtml(st, waiting) {
  if (!st.email) return `小红书 · <a class="link-btn" href="#/settings">${esc(t('xhs.deviceOnly'))}</a>`;
  if (st.status === 'error') return `<span class="text-danger">小红书 · ${esc(t('xhs.syncError', { n: waiting }))}</span> <button type="button" class="link-btn" data-sync-now>${esc(t('sync.now'))}</button>`;
  if (st.status === 'syncing') return `小红书 · ${esc(t('sync.syncingLong'))}`;
  if (st.status === 'offline') return `小红书 · ${esc(t('xhs.syncOffline', { n: waiting }))}`;
  return `小红书 · ${esc(waiting ? t('xhs.syncWaiting', { n: waiting }) : t('xhs.synced'))}`;
}
async function drawSyncLines(st = getSyncState()) {
  if (typeof document === 'undefined') return;
  const lines = document.querySelectorAll('[data-sync-line]');
  if (!lines.length) return;
  const waiting = (await getOutbox().catch(() => [])).length;
  lines.forEach((el) => (el.innerHTML = syncLineHtml(st, waiting)));
}
let watching = false;
function watchSync() {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  onSyncState(drawSyncLines);
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-sync-now]')) syncNow();
  });
}

/** Page frame for the 小红书 screens: header, optional back link, body, bottom menu. */
export function xhsPage({ nav, title, sub = '', back = '', actions = '', body, wide = false }) {
  watchSync();
  const root = mount(`
    <div class="view ${wide ? 'view-wide' : ''}">
      <header class="page-header flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1 basis-[260px]">
          ${back ? `<a href="${back}" class="link-btn inline-flex items-center gap-1 text-[13px]">${icon('chevronLeft', 'size-4')}${esc(t('common.back'))}</a>` : `<p class="eyebrow" data-sync-line>${syncLineHtml(getSyncState(), 0)}</p>`}
          <h1 class="page-title mt-1">${esc(title)}</h1>
          ${sub ? `<p class="mt-1 text-[14px] text-muted">${esc(sub)}</p>` : ''}
        </div>
        <div class="flex shrink-0 items-center gap-1.5">${actions}</div>
      </header>
      <main class="page-main">${body}</main>
      ${bottomNav(HOME_NAV, nav)}
    </div>`);
  drawSyncLines(); // with the count of changes still waiting on this device
  return root;
}

/** Small "personal comparison, not a platform benchmark" note used next to every colour scale. */
export const relativeNote = () => `<p class="text-[12px] text-muted">${esc(t('xhs.relativeNote'))}</p>`;
