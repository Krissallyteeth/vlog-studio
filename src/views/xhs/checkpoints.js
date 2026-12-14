import { compressImage } from '../../data/media.js';
import { t } from '../../i18n/index.js';
import { now, uid } from '../../lib/ids.js';
import { esc, toast } from '../../ui/dom.js';
import { counts, fields, normalizePoints, percents, pointKey, pointsTrend } from '../../xhs/checkpoints.js';
import { putCheckpoint } from '../../xhs/db.js';
import { normalizePost, notifyChanged, stageFromDates } from '../../xhs/store.js';
import { checkpointUploadHtml } from './checkpoint-upload.js';

const say = (key, vars) => esc(t('br.'+key, vars));
const metric = k => esc(t('m.'+k)) + (percents.includes(k) ? ' (%)' : '');
const label = (k, html) => '<label class="field"><span class="field-label">'+say(k)+'</span>'+html+'</label>';
const input = k => '<label class="field"><span class="field-label">'+metric(k)+'</span><input class="input" type="number" name="'+k+'" min="0" step="'+(counts.includes(k) ? '1' : 'any')+'" '+(percents.includes(k) ? 'max="100"' : '')+'></label>';
const dayLabel = (post, row) => esc(stageFromDates(post.date,row.at))+' · '+esc(row.at.replace('T',' '))+' · '+say(row.kind);

export function checkpointHtml(post, choice) {
  const points = post.checkpoints ?? [];
  const history = points.map((r,i) => `<li class="border-t border-line py-2"><details><summary class="cursor-pointer">${dayLabel(post,r)}</summary>
    <p>${Object.entries(r.values).map(([k,v]) => metric(k)+' '+esc(v)).join(' · ')}</p>
    <p class="whitespace-pre-wrap">${esc(r.note)}</p><button type="button" class="link-btn" data-edit-point="${i}">${esc(t('ads.edit'))}</button></details></li>`).join('');
  const trends = ['cutoff','live'].map(kind => {
    const trend = pointsTrend(post,kind);
    if (!trend || !Object.keys(trend.delta).length) return '';
    const deltas = Object.entries(trend.delta).map(([k,n]) => metric(k)+' '+(n>0?'+':'')+n);
    return '<p class="text-[13px]">'+say(kind)+' · '+esc(trend.from.replace('T',' '))+' → '+esc(trend.to.replace('T',' '))+' · '+deltas.join(' · ')+' · '+say(trend.clean?'noAd':'uncertain')+'</p>';
  }).join('');
  return `<details class="mt-3 rounded-[12px] border border-line p-3" id="post-checkpoints" ${choice.hit || choice.breakout || points.length ? 'open' : ''}>
    <summary class="cursor-pointer font-semibold">${say('title')}</summary><p class="my-2 text-[13px] text-muted">${say('help')}</p>${trends}<ul class="text-[13px]">${history}</ul>
    ${checkpointUploadHtml()}
    <details class="mt-2" data-point-editor><summary class="link-btn cursor-pointer">${say('add')}</summary>
    <form class="mt-2 grid gap-2" data-point-form>
    ${label('at','<input type="datetime-local" class="input" name="at" required>')}
    ${label('basisType','<select class="input" name="kind"><option value="live">'+say('live')+'</option><option value="cutoff">'+say('cutoff')+'</option></select>')}
    <div class="grid grid-cols-2 gap-2">${input('views')}${input('newFollowers')}</div>
    <details><summary class="link-btn cursor-pointer">${say('other')}</summary><div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">${fields.slice(2).map(input).join('')}</div></details>
    ${label('note','<textarea class="input" rows="3" name="note" maxlength="4500"></textarea>')}
    ${label('files','<input type="file" accept="image/*" multiple name="files">')}
    <label class="text-[13px]"><input type="checkbox" name="clean"> ${say('confirm')}</label>
    <div><button class="btn btn-primary btn-sm" type="submit">${esc(t('common.save'))}</button>
    <button type="reset" class="btn btn-ghost btn-sm">${esc(t('common.cancel'))}</button></div>
    <p role="alert" class="text-[13px] text-danger"></p></form></details></details>`;
}

export function bindCheckpoints(root, post) {
  const form = root.querySelector('[data-point-form]');
  const el = form.elements;
  const rows = post.checkpoints ?? [];
  let editing = null;
  const alert = form.querySelector('[role="alert"]');
  root.querySelectorAll('[data-edit-point]').forEach(btn => btn.onclick = () => {
    form.reset();
    editing = rows[Number(btn.dataset.editPoint)];
    el.at.value = editing.at;
    el.kind.value = editing.kind;
    el.at.readOnly = true;
    el.kind.disabled = true;
    for (const k of fields) el[k].value = editing.values[k] ?? '';
    el.note.value = editing.note;
    el.clean.checked = Boolean(editing.cleanSince);
    root.querySelector('[data-point-editor]').open = true;
    form.scrollIntoView({block:'center'});
  });
  form.onreset = () => { editing = null; el.at.readOnly = false; el.kind.disabled = false; alert.textContent = ''; };
  form.onsubmit = async e => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (button.disabled) return;
    const at = el.at.value, kind = el.kind.value;
    const previous = rows.filter(p => p.kind === kind && p.at < at).at(-1);
    const raw = { at, kind, values:{}, note:el.note.value, cleanSince:el.clean.checked ? previous?.at : '' };
    for (const k of fields) if (el[k].value !== '') raw.values[k] = el[k].valueAsNumber;
    const [point] = normalizePoints([raw]);
    const stage = stageFromDates(post.date, at);
    if (!point || Number(stage.slice(2)) < 3) {
      alert.textContent = t('br.invalid'); return;
    }
    if (!editing && rows.some(row => pointKey(row) === pointKey(point))) { alert.textContent = t('br.duplicate'); return; }
    if (el.clean.checked && !previous) { alert.textContent = t('br.first'); return; }
    button.disabled = true;
    try {
      const files = [...el.files.files];
      const shots = [];
      for (const file of files) shots.push({ id:uid(), postId:post.id, stage, name:file.name, blob:await compressImage(file,{maxSide:1600,quality:.8}), createdAt:now(), pointKey:pointKey(point) });
      const updated = normalizePost({ ...post, checkpoints:[...rows.filter(r => pointKey(r) !== pointKey(point)), point],
        screenshots:[...post.screenshots,...shots.map(s=>s.id)], updatedAt:Math.max(now(),post.updatedAt+1) });
      await putCheckpoint(updated,shots,post.updatedAt);
      toast(t('common.saved'));
      notifyChanged();
    } catch {
      alert.textContent = t('br.failed');
    } finally { button.disabled = false; }
  };
}
