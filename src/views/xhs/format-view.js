import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { isImage } from '../../xhs/note-format.js';

/*
 * [전체 | 영상 | 图文] switch shared by the dashboard and the content list. The choice is remembered
 * (one key for both pages). Without any 图文 post there is nothing to switch: the pages stay the
 * video pages they always were.
 */

export const VIEWS = ['all', 'video', 'image'];
const KEY = 'xhs-format-view';

export function formatView(posts) {
  if (!posts.some(isImage)) return 'video';
  try {
    const v = localStorage.getItem(KEY);
    return VIEWS.includes(v) ? v : 'video';
  } catch {
    return 'video';
  }
}

export function saveFormatView(v) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* ignore */
  }
}

export const inView = (view) => (p) => view === 'all' || (view === 'image') === isImage(p);

export function formatPickerHtml(posts, view) {
  if (!posts.some(isImage)) return '';
  const n = { all: posts.length, image: posts.filter(isImage).length };
  n.video = n.all - n.image;
  const label = (v) => (v === 'all' ? t('nf.view.all') : t(`nf.${v}`));
  return `<div class="segmented segmented-3 !w-auto" role="tablist" aria-label="${esc(t('nf.viewPick'))}">${VIEWS.map((v) => `<button type="button" role="tab" class="seg px-4 ${v === view ? 'is-active' : ''}" aria-selected="${v === view}" data-format-view="${v}">${esc(label(v))} <span class="text-[11px] opacity-70">${n[v]}</span></button>`).join('')}</div>`;
}

/** Calls onPick(view) after remembering it; the page re-renders itself. */
export function bindFormatPicker(root, onPick) {
  root.addEventListener('click', (e) => {
    const v = e.target.closest('[data-format-view]')?.dataset.formatView;
    if (!v) return;
    saveFormatView(v);
    onPick(v);
  });
}
