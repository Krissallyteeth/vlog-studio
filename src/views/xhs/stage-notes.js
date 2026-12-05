import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { fmt } from '../../xhs/format.js';
import { coverItems, noteAdvice } from '../../xhs/stage-notes.js';
import { emph } from './insight-text.js';

/*
 * The "cover + 특이사항" block of the screenshot screen and the suggestions read from it
 * (also shown on the post detail). Rules live in src/xhs/stage-notes.js.
 */

const TONE = { good: 'cf-good', warn: 'cf-mid', info: 'bg-surface-2' };
const PCT = { ctr: 'ctr', same: 'ctr', otherMed: 'ctr', retain: 'retain5s', retainMed: 'retain5s', exit: 'exit2s', exitMed: 'exit2s', rate: 'interactionRate', rateMed: 'interactionRate' };
const COUNT = ['comments', 'commentsMed', 'shares', 'sharesMed'];

function itemText(x) {
  const v = { ...x.vars };
  for (const [k, m] of Object.entries(PCT)) if (k in v) v[k] = fmt(m, v[k]) || '–';
  for (const k of COUNT) if (k in v) v[k] = fmt('comments', v[k]) || '–';
  if ('validity' in v) v.validity = v.validity || '–';
  let text = t(`sn.${x.key}`, v);
  if (x.key.startsWith('timing') && v.hours != null) text += ` ${t(v.usualHours != null ? 'sn.hoursVs' : 'sn.hours', { hours: v.hours, usual: v.usualHours })}`;
  return text;
}

/** Suggestions for a post at a stage (empty string when there is nothing to say). */
export function noteAdviceHtml(post, which, posts, experiments, { title = true } = {}) {
  const { topics, items } = noteAdvice(post, which, posts, { experiments });
  if (!items.length) return '';
  const stageName = which === 'd2' ? 'D+2' : 'D+1';
  return `<div class="mt-3 rounded-[12px] border border-line p-3">
    ${title ? `<h3 class="text-[14px] font-semibold">${esc(t('sn.adviceTitle', { stage: stageName }))}</h3>` : ''}
    ${topics.length ? `<p class="mt-1 text-[12px] text-muted">${esc(t('sn.read', { list: topics.map((k) => t(`sn.topic.${k}`)).join(', ') }))}</p>` : ''}
    <ul class="mt-2 flex flex-col gap-1.5 text-[13px]">${items.map((x) => `<li class="rounded-[8px] px-2 py-1.5 leading-relaxed ${TONE[x.tone]}">${emph(itemText(x))}${x.ref ? ` <span class="badge bg-surface">${esc(t('ops.ref'))}</span>` : ''}</li>`).join('')}</ul>
    <p class="mt-1 text-[11px] text-muted">${esc(t('sn.footer'))}</p></div>`;
}

/** Buttons for the cover experiment items (current choices in `chosen`). */
export function coverPickerHtml(experiments, chosen = {}) {
  const items = coverItems(experiments);
  if (!items.length) return `<p class="text-[12px] text-muted">${esc(t('sn.noCoverItem'))} <a class="link-btn" href="#/data/rules">${esc(t('xp.manage'))}</a></p>`;
  return `<div class="flex flex-col gap-2">${items
    .map((ex) => `<div class="flex flex-wrap items-center gap-2 text-[13px]"><span class="min-w-[6rem] font-medium">${esc(ex.name)}</span><div class="segmented !w-auto" role="radiogroup">${['', ...ex.options].map((o) => `<button type="button" class="seg px-3 ${(chosen[ex.id] ?? '') === o ? 'is-active' : ''}" data-cover-exp="${esc(ex.id)}" data-opt="${esc(o)}" aria-checked="${(chosen[ex.id] ?? '') === o}">${esc(o || '–')}</button>`).join('')}</div></div>`)
    .join('')}</div>`;
}
