import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { yuan } from '../../xhs/format.js';
import { followerReport } from '../../xhs/attribution.js';
import { ordered } from '../../xhs/stats.js';

const msg = key => esc(t('split.' + key));
const n = value => value == null ? '—' : value.toLocaleString();

function point(row) {
  if (!row) return `<p class="text-muted">${msg('missing')}</p>`;
  return `<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
    <span class="text-muted">${esc(row.stage)} · ${esc(row.at.replace('T',' '))}</span>
    <span>${msg('total')} <b>${n(row.total)}</b></span>
    ${row.reason ? `<span class="text-muted">${msg(row.reason)}</span>` :
      `<span>${msg('ad')} <b>${n(row.paid)}</b></span><span>${msg('natural')} <b>${n(row.natural)}</b></span>`}
  </div>`;
}

function entry(post, link) {
  const report = followerReport(post);
  if (!report) return '';
  const { latest, rows, reported, cpf } = report;
  return `<div class="border-t border-line py-3 text-[13px]">
    ${link ? `<a class="link-btn mb-1 inline-block [overflow-wrap:anywhere]" href="#/c/${encodeURIComponent(post.id)}">${esc(post.title || post.date || t('xg.untitled'))} ↗</a>` : ''}
    ${point(latest)}
    <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted">
      <span>${msg('orders')} <b>${n(reported)}</b></span>
      <span>关注 CPF <b>${esc(yuan(cpf) || '—')}</b></span>
      ${report.incomplete && latest?.reason !== 'pending' ? `<span>${msg('pending')}</span>` : ''}
      ${report.shared ? `<span>${msg('excluded')}</span>` : ''}
    </div>
    ${rows.length > 1 ? `<details class="mt-1"><summary class="link-btn cursor-pointer">${msg('history')}</summary>
      <div class="grid gap-2 pt-2">${rows.slice(0,-1).reverse().map(point).join('')}</div></details>` : ''}
  </div>`;
}

export function attributionHtml(posts, link = true) {
  const rows = ordered(posts).reverse().map(post => entry(post,link)).filter(Boolean);
  if (!rows.length) return '';
  const visible = 3;
  return `<section class="${link ? 'card mt-3' : 'mb-3'}" data-attribution>
    <h3 class="font-semibold">${msg('title')}</h3>
    <p class="my-2 text-[12px] text-muted">${msg('help')}</p>
    ${rows.slice(0,visible).join('')}
    ${rows.length > visible ? `<details><summary class="link-btn cursor-pointer text-[13px]">${esc(t('split.more',{n:rows.length-visible}))}</summary>${rows.slice(visible).join('')}</details>` : ''}
  </section>`;
}
