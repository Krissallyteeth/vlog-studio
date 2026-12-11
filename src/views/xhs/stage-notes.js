import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { fmt } from '../../xhs/format.js';
import { coverItems, noteAdvice, noteMemory } from '../../xhs/stage-notes.js';
import { emph } from './insight-text.js';
import { expsFor } from '../../xhs/note-format.js';
import { COVER_RATIOS } from '../../xhs/store.js';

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
  const memory = noteMemory(post, which, posts);
  if (!items.length && !memory.length) return '';
  const stageName = which === 'd2' ? 'D+2' : 'D+1';
  return `<div class="mt-3 rounded-[12px] border border-line p-3">
    ${title ? `<h3 class="text-[14px] font-semibold">${esc(t('sn.adviceTitle', { stage: stageName }))}</h3>` : ''}
    ${topics.length ? `<p class="mt-1 text-[12px] text-muted">${esc(t('sn.read', { list: topics.map((k) => t(`sn.topic.${k}`)).join(', ') }))}</p>` : ''}
    <ul class="mt-2 flex flex-col gap-1.5 text-[13px]">${items.map((x) => `<li class="rounded-[8px] px-2 py-1.5 leading-relaxed ${TONE[x.tone]}">${emph(itemText(x))}${x.ref ? ` <span class="badge bg-surface">${esc(t('ops.ref'))}</span>` : ''}</li>`).join('')}</ul>
    ${memoryHtml(memory)}
    <p class="mt-1 text-[11px] text-muted">${esc(t('sn.footer'))}</p></div>`;
}

/** 특이사항 기억: the same topic in my earlier notes, their numbers and the notes themselves. */
function memoryHtml(memory) {
  if (!memory.length) return '';
  const v = (m, x) => (x == null ? '–' : fmt(m, x));
  const row = (r) => {
    const vars = { topic: t(`sn.topic.${r.topic}`), m: t(`m.${r.metric}`), n: r.count, wn: r.with.n, wv: v(r.metric, r.with.med), on: r.without.n, ov: v(r.metric, r.without.med), pct: r.pct, mine: v(r.metric, r.value) };
    const notes = r.notes.map((x) => `<li class="text-[12px]"><a class="link-btn" href="#/c/${encodeURIComponent(x.id)}">${esc(`${x.date} · ${x.title}`)}</a> <span class="text-muted">${x.stage === 'd2' ? 'D+2' : 'D+1'}</span><br><span class="text-muted">${esc(x.text.length > 120 ? `${x.text.slice(0, 120)}…` : x.text)}</span></li>`).join('');
    return `<li class="rounded-[8px] bg-surface-2 px-2 py-1.5 leading-relaxed">${emph(t(`sn.mem.${r.key}`, vars))}${r.ref ? ` <span class="badge bg-surface">${esc(t('ops.ref'))}</span>` : ''}
      ${notes ? `<details class="mt-1"><summary class="cursor-pointer text-[12px] text-muted">${esc(t('sn.mem.notes', { n: r.count }))}</summary><ul class="mt-1 flex flex-col gap-1">${notes}</ul></details>` : ''}</li>`;
  };
  return `<p class="mt-3 text-[13px] font-semibold">${esc(t('sn.mem.title'))}</p><ul class="mt-1 flex flex-col gap-1.5 text-[13px]">${memory.map(row).join('')}</ul>`;
}

/** Buttons for the experiment items (cover items first; only those with `coverOnly`). */
export function expPickerHtml(all, chosen = {}, { coverOnly = false, image = false } = {}) {
  const experiments = expsFor(all, image);
  const covers = coverItems(experiments);
  const items = coverOnly ? covers : [...covers, ...(experiments ?? []).filter((ex) => !covers.includes(ex))];
  if (!items.length) return `<p class="text-[12px] text-muted">${esc(t(coverOnly ? 'sn.noCoverItem' : 'sn.noExpItem'))} <a class="link-btn" href="#/data/rules">${esc(t('xp.manage'))}</a></p>`;
  return `<div class="flex flex-col gap-2">${items
    .map((ex) => `<div class="flex flex-wrap items-center gap-2 text-[13px]"><span class="min-w-[6rem] font-medium">${esc(ex.name)}</span><div class="segmented !w-auto" role="radiogroup">${['', ...ex.options].map((o) => `<button type="button" class="seg px-3 ${(chosen[ex.id] ?? '') === o ? 'is-active' : ''}" data-cover-exp="${esc(ex.id)}" data-opt="${esc(o)}" aria-checked="${(chosen[ex.id] ?? '') === o}">${esc(o || '–')}</button>`).join('')}</div></div>`)
    .join('')}</div>`;
}

/**
 * The post fields otherwise picked on the post detail (type, validity, region, plan, sub-tags,
 * sponsored), for the D+1 upload. `info` holds the current choices.
 */
/**
 * Video / cover format pickers (竖屏·横屏, cover 1 picture or 2/3/4宫格). `attr`: the data attribute
 * the buttons carry (data-<attr>="field" data-v="value"); a pressed button pressed again clears it.
 */
export function formatPickHtml(info, attr = 'info-pick', { image = false } = {}) {
  const group = (field, values, label) => `<div class="flex flex-wrap items-center gap-1.5"><span class="min-w-[5.5rem] text-[13px] font-medium">${esc(t(`fmt.${field}`))}</span>${values
    .map((v) => `<button type="button" class="pill ${String(info[field] ?? '') === String(v) ? 'cf-good' : 'pill-muted'}" aria-pressed="${String(info[field] ?? '') === String(v)}" data-${attr}="${field}" data-v="${v}">${esc(label(v))}</button>`)
    .join('')}</div>`;
  return `<div class="mt-3"><p class="field-label">${esc(t('fmt.title'))} <span class="font-normal text-muted">${esc(t('fmt.help'))}</span></p>
    <div class="mt-1 flex flex-col gap-1.5">
      ${image ? '' : group('videoOrient', ['portrait', 'landscape'], (v) => t(`fmt.o.${v}`))}
      ${group('coverOrient', ['portrait', 'landscape'], (v) => t(`fmt.o.${v}`))}
      ${group('coverRatio', Object.keys(COVER_RATIOS), (v) => v)}
      ${info.coverOrient === 'portrait' ? group('coverGrid', [1, 2, 3, 4], (v) => t(`fmt.g.${v}`)) : ''}
    </div></div>`;
}

/** Applies a format button press to `info` (pressing the chosen value again clears it). */
export function pickFormat(info, field, value) {
  const v = field === 'coverGrid' ? Number(value) : value;
  const next = { ...info, [field]: String(info[field] ?? '') === String(v) ? (field === 'coverGrid' ? null : '') : v };
  if (field === 'coverRatio' && next.coverRatio) next.coverOrient = COVER_RATIOS[next.coverRatio];
  if (field === 'coverOrient' && next.coverOrient !== COVER_RATIOS[next.coverRatio]) next.coverRatio = '';
  if ((field === 'coverOrient' || field === 'coverRatio') && next.coverOrient !== 'portrait') next.coverGrid = null;
  return next;
}

export function postInfoHtml(info, { types, subTypeChoices, projects, validity, regionOptions, image = false }) {
  return `<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <label class="field"><span class="field-label">${esc(t('xg.type'))}</span><select class="input" data-info="contentType"><option value="">${esc(t('data.noType'))}</option>${types.map((x) => `<option ${x === info.contentType ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="field"><span class="field-label">${esc(t('sn.validity'))}</span><select class="input" data-info="validity">${validity.map((v) => `<option ${v === info.validity ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="field"><span class="field-label">${esc(t('oi.regionField'))}</span><select class="input" data-info="shootRegion">${regionOptions(info.shootRegion)}</select></label>
      <label class="field"><span class="field-label">${esc(t('post.linkProject'))}</span><select class="input" data-info="projectId"><option value="">${esc(t('post.noProject'))}</option>${projects.map((pr) => `<option value="${esc(pr.id)}" ${pr.id === info.projectId ? 'selected' : ''}>${esc(pr.name)}${pr.startDate ? ` · ${esc(pr.startDate)}` : ''}</option>`).join('')}</select></label>
    </div>
    <p class="field-label mt-3">${esc(t('tt.subTypes'))} <span class="font-normal text-muted">${esc(t('tt.subTypesHelp'))}</span></p>
    <div class="mt-1 flex flex-wrap gap-1.5">${subTypeChoices.filter((x) => x !== info.contentType).map((x) => `<button type="button" class="pill ${info.subTypes.includes(x) ? 'cf-good' : 'pill-muted'}" aria-pressed="${info.subTypes.includes(x)}" data-info-sub="${esc(x)}">${esc(x)}</button>`).join('') || '<span class="text-[12px] text-muted">–</span>'}</div>
    <label class="mt-2 flex items-center gap-2 text-[13px]"><input type="checkbox" data-info="sponsored" ${info.sponsored ? 'checked' : ''} /> <b>${esc(t('tt.sponsored'))}</b> <span class="text-muted">${esc(t('tt.sponsoredHelp'))}</span></label>
    ${formatPickHtml(info, 'info-pick', { image })}`;
}
