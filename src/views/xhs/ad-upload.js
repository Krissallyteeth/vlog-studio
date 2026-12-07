import { t } from '../../i18n/index.js';
import { navigate } from '../../router.js';
import { esc, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';

export function adUploadHtml(choice) {
  const records = choice.performance;
  const missing = records.some((p) => p.status === 'wait');
  const title = missing ? t('coach.uploadReport') : t('coach.uploadRound', { n: records.length + 1 });
  return `<label class="drop-target mt-3 flex cursor-pointer flex-col items-center gap-1 rounded-[14px] border-2 border-dashed border-line p-4 text-center focus-within:ring-2" id="post-ad-drop">
    <span class="drop-overlay" aria-hidden="true">${icon('upload', 'size-6')}${esc(t('ocr.dropHere'))}</span>
    <span class="flex items-center gap-2 text-[14px] font-semibold">${icon('upload', 'size-4')}${esc(title)}</span>
    ${missing ? `<span class="text-[13px]">${esc(t('coach.reportNeeded'))}</span>` : ''}
    <span class="text-[12px] text-muted">${esc(t('coach.uploadHint'))}</span>
    <span class="btn btn-secondary btn-sm mt-1">${esc(t('ocr.pick'))}</span>
    <input class="sr-only" type="file" multiple accept="image/*" aria-label="${esc(title)}" />
  </label>`;
}

// Files live only on the originating view until the matching review screen consumes them.
export function bindAdUpload(root, id) {
  const drop = root.querySelector('#post-ad-drop');
  let batch = [];
  const open = (files) => {
    batch = Array.from(files ?? []).filter((f) => f.type.startsWith('image/'));
    if (!batch.length) return toast(t('coach.uploadInvalid'), { tone: 'error' });
    navigate(`/ocr-ad/${encodeURIComponent(id)}`);
  };
  drop.addEventListener('change', (e) => open(e.target.files));
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('is-dragging');
  });
  drop.addEventListener('dragleave', (e) => {
    if (!drop.contains(e.relatedTarget)) drop.classList.remove('is-dragging');
  });
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-dragging');
    open(e.dataTransfer.files);
  });
  return (target) => target === id ? batch.splice(0) : [];
}
