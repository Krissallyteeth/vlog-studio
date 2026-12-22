import { t } from '../../i18n/index.js';
import { $, confirmDialog, esc, openSheet, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { chinaDay } from '../../xhs/decisions.js';
import { changeFollower, followerHistory, recentFollowers, withFollowerEstimates } from '../../xhs/followers.js';
import { metricChart } from './charts.js';

const num = n => n.toLocaleString('en-US');
const text = (key, vars) => esc(t(key, vars));
const daysLabel = days => days == null ? '—' : text('fans.days', { n: num(days) });
let expanded = false;
let period = 90;

function editor(manual, previous) {
  const today = chinaDay();
  return openSheet({
    title: t(previous ? 'fans.edit' : 'fans.add'),
    body: `<form class="grid gap-4">
      <label class="field"><span class="field-label">${text('fans.date')}</span>
        <input class="input" type="date" required name="day" max="${today}" value="${previous?.date ?? today}"></label>
      <label class="field"><span class="field-label">${text('fans.total')}</span>
        <input class="input" name="total" required inputmode="numeric" value="${previous?.count ?? ''}"></label>
      <p class="text-[13px] text-muted">${text('fans.hint')}</p>
      <p role="alert" class="text-danger text-[13px]" hidden></p>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="btn btn-secondary">${text('common.cancel')}</button>
        <button type="submit" class="btn btn-primary">${text('common.save')}</button>
      </div></form>`,
    onMount(el, close) {
      const form = $('form', el);
      const alert = $('[role="alert"]', el);
      const warn = key => {
        alert.hidden = false;
        alert.textContent = t(key);
      };
      $('button[type="button"]', form).onclick = () => close();
      form.onsubmit = async event => {
        event.preventDefault();
        const date = form.elements.day.value;
        const raw = form.elements.total.value.trim();
        const count = Number(raw.replaceAll(',', ''));
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw) || !Number.isSafeInteger(count)) return warn('fans.invalid');
        if (manual.some(row => row.date === date && date !== previous?.date)) return warn('fans.duplicate');
        const button = $('button[type="submit"]', form);
        if (button.disabled) return;
        button.disabled = true;
        try {
          await changeFollower(previous, { date, count });
          close();
          toast(t('common.saved'));
        } catch {
          button.disabled = false;
          warn('fans.retry');
        }
      };
    },
  });
}

export const followerLabel = row => row ? t(row.estimated ? 'fans.approx' : 'fans.dateCount', { n:num(row.count) }) : '–';

export function showFollowerHint(input, row) {
  const help = input.parentElement.querySelector('[data-fan-help]');
  input.placeholder = followerLabel(row);
  help.textContent = row ? [t('fans.' + row.method, row), t('fans.measured')].join(' ') : '';
  help.hidden = !row || input.value.trim() !== '';
}

function ledger(rows) {
  return `<h3 class="mt-5 font-semibold">${text('fans.ledger')}</h3>
    <p class="my-2 text-[13px] text-muted">${text('fans.sourceHint')}</p>
    <ul>${rows.map((row, index) => `<li class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line py-2 text-[13px]">
      <span class="tabular-nums">${row.date}</span>
      <b class="tabular-nums">${row.estimated ? esc(followerLabel(row)) : text('dash.rankFans', { n: num(row.count) })}</b>
      ${row.estimated ? `<span class="text-muted">${text('fans.' + row.method, row)}</span>` : ''}
      ${row.post
        ? `<a href="#/c/${encodeURIComponent(row.post.id)}" class="link-btn min-w-0 break-words">${text('fans.post')} · ${esc(row.post.title || row.date)}</a>`
        : `<span class="text-muted">${text('fans.direct')}</span>
          <div class="ml-auto flex gap-3">
            <button class="link-btn min-h-10" data-edit-fan="${index}">${text('fans.editBtn')}</button>
            <button class="min-h-10 text-danger" data-delete-fan="${index}">${text('common.delete')}</button>
          </div>`}
    </li>`).join('')}</ul>`;
}

export function bindFollowers(host, posts, manual, manage = false) {
  const { rows, daily, milestones } = withFollowerEstimates(posts, followerHistory(posts, manual));
  const newestFirst = rows.reverse();
  const latest = daily.at(-1);
  const last = milestones.at(-1);
  const first = milestones.at(-2);
  const markDates = new Set(milestones.map(m => m.date));
  const summary = latest?.estimated ? `${latest.date} · ${esc(followerLabel(latest))}` : latest ? text('dash.fanLast', { n: num(latest.count), date: latest.date }) : text('fans.empty');
  host.innerHTML = `<div class="flex items-start justify-between gap-2">
    <div class="min-w-0">
      ${manage ? `<h2 class="font-semibold">${text('dash.fans')}</h2>`
        : `<button type="button" class="flex items-center gap-1 py-1 text-left text-[14px] font-semibold" data-toggle-fans aria-controls="fan-body">
          ${icon('chevronRight','size-4 shrink-0')}${text('dash.fans')}</button>`}
      <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <span class="tabular-nums text-muted">${summary}</span>
        ${first ? `<strong class="rounded-lg bg-surface-2 px-2 py-1 tabular-nums">${num(first.count)} → ${num(last.count)} · ${daysLabel(last.days)}</strong>` : ''}
      </div>
    </div>
    <button type="button" class="btn btn-secondary btn-sm shrink-0" data-add-fan>${icon('plus','size-4')}${text('fans.add')}</button>
  </div>
  <div id="fan-body" class="mt-4" hidden>
    ${latest ? `<div class="grid min-w-0 gap-5 lg:grid-cols-3">
      <div class="min-w-0 lg:col-span-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-[13px] font-semibold">${text('fans.total')}</h3>
          <div class="segmented segmented-3 w-full sm:w-auto">
            ${[30,90,0].map(d => `<button class="seg sm:px-3" data-fan-span="${d}">${d ? daysLabel(d) : text('fans.all')}</button>`).join('')}
          </div>
        </div>
        <div class="mt-2" data-chart="followers"></div>
        <p class="mt-1 text-[12px] text-muted">${text('fans.rangeHint')} ${daily.some(r => r.estimated) ? text('fans.legend') : ''}</p>
      </div>
      <div class="min-w-0">
        <h3 class="mb-2 text-[14px] font-semibold">${text('fans.marks')}</h3>
        ${milestones.length ? `<table class="w-full text-right text-[13px] tabular-nums">
          <thead class="text-muted"><tr><th class="text-left">${text('fans.date')}</th><th>${text('fans.total')}</th><th>${text('fans.elapsed')}</th></tr></thead>
          <tbody>${[...milestones].reverse().map(m => `<tr class="border-t border-line"><td class="py-2 text-left">${m.date}</td><td class="font-semibold">${num(m.count)}</td><td>${daysLabel(m.days)}</td></tr>`).join('')}</tbody>
        </table>` : ''}
        <p class="mt-2 text-[12px] text-muted">${text('fans.hint')}</p>
      </div>
    </div>` : ''}
    ${manage ? ledger(newestFirst) : `<a class="link-btn mt-3 inline-flex items-center gap-1 py-2 text-[13px]" href="#/data/followers">${text('fans.manage')}${icon('chevronRight','size-4')}</a>`}
  </div>`;
  const panel = $('#fan-body', host);
  const toggle = $('[data-toggle-fans]', host);
  function draw() {
    panel.hidden = !manage && !expanded;
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(expanded));
      $('svg', toggle).classList.toggle('rotate-90', expanded);
    }
    if (panel.hidden || !latest) return;
    for (const b of panel.querySelectorAll('[data-fan-span]')) {
      const active = Number(b.dataset.fanSpan) === period;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    const points = recentFollowers(daily, period).map(({ date, count, post, estimated }) => ({
      estimated,
      y: count, date, label: date.slice(2).replaceAll('-', '.'), timestamp: Date.parse(date),
      shootRegion: post?.shootRegion, milestone: markDates.has(date),
      title: post ? (estimated ? followerLabel({ estimated,count }) + ' · ' : '') + t('fans.post') + ' · ' + (post.title || '') : t('fans.direct'),
    }));
    metricChart($('[data-chart="followers"]', host), {
      points, title: t('dash.fans'), format: n => num(Math.round(n)), height: 215,
    });
  }
  draw();
  if (toggle) toggle.onclick = () => { expanded = !expanded; draw(); };
  $('[data-add-fan]', host).onclick = () => editor(manual);
  panel.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { fanSpan, editFan, deleteFan } = button.dataset;
    if (fanSpan != null) {
      period = Number(fanSpan);
      draw();
    }
    if (editFan != null) editor(manual, newestFirst[editFan]);
    if (deleteFan != null) {
      const row = newestFirst[deleteFan];
      if (!await confirmDialog({ title: t('fans.remove'), message: t('dash.fanLast', { n: num(row.count), date: row.date }), danger: true, confirmText: t('common.delete') })) return;
      try { await changeFollower(row, null); } catch { toast(t('fans.retry')); }
    }
  });
}
