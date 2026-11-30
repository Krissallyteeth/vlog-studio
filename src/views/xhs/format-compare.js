import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { fmt, signedPct } from '../../xhs/format.js';
import { RATES } from '../../xhs/funnel.js';
import { formatCompare, formatConclusion } from '../../xhs/format-compare.js';
import { emph } from './insight-text.js';

/* Dashboard card: 영상 vs 图文 on the metrics both formats have. Text keys: nf.* (ko · en · zh). */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const val = (k, v) => (!isNum(v) ? '–' : k in RATES ? `${(v * 100).toFixed(2)}%` : fmt(k, v));
const name = (k) => (k in RATES ? t(`fn.m.${k}`) : t(`m.${k}`));
const VERDICT = { imageBetter: 'cf-good', videoBetter: 'cf-bad', similar: 'cf-mid' };

export function formatCompareHtml(posts, which = 'd1') {
  const r = formatCompare(posts, which);
  if (r.status === 'none') return '';
  const label = which === 'd1' ? 'D+1' : 'D+2';
  const toggle = `<div class="segmented !w-auto" role="radiogroup">${['d1', 'd2'].map((w) => `<button type="button" class="seg px-3 ${w === which ? 'is-active' : ''}" data-fmt-stage="${w}">${w === 'd1' ? 'D+1' : 'D+2'}</button>`).join('')}</div>`;
  const rows = r.rows
    .map((x) => `<tr><td>${esc(name(x.key))}</td><td class="num">${esc(val(x.key, x.video.med))} <span class="text-[11px] text-muted">(${x.video.n})</span></td><td class="num">${esc(val(x.key, x.image.med))} <span class="text-[11px] text-muted">(${x.image.n})</span></td><td class="num ${VERDICT[x.verdict] ?? ''}">${x.ready ? esc(signedPct(x.rel)) : esc(t('nf.wait'))}${x.reference ? ` <span class="badge bg-surface-2">${esc(t('ops.ref'))}</span>` : ''}</td></tr>`)
    .join('');
  const lines = formatConclusion(r).map((c) => `${t(`nf.c.${c.key}`, { m: name(c.metric), pct: c.pct })}${c.reference ? ` ${t('nf.c.ref')}` : ''}`);
  if (r.status === 'ready' && !lines.length) lines.push(t('nf.c.similar'));
  const conclusion = lines.length ? `<div class="conclusion mt-3"><p class="conclusion-label">${esc(t('dash.conclusion'))}</p><ul class="mt-1 flex flex-col gap-1">${lines.map((x) => `<li>${emph(x)}</li>`).join('')}</ul></div>` : '';
  return `<section class="card" id="format-card">
    <div class="flex flex-wrap items-center justify-between gap-2"><h3 class="text-[15px] font-semibold">${esc(t('nf.title'))}</h3>${toggle}</div>
    <p class="mt-1 text-[13px] text-muted">${esc(t('nf.counts', { video: r.videoCount, image: r.imageCount, stage: label }))}</p>
    ${r.status === 'wait' ? `<p class="mt-2 text-[13px]">${esc(t('nf.needMore', { n: 2 }))}</p>` : ''}
    <div class="table-scroll mt-2"><table class="xtable"><thead><tr><th>${esc(t('crit.metric'))}</th><th class="num">${esc(t('nf.video'))}</th><th class="num">${esc(t('nf.image'))}</th><th class="num">${esc(t('nf.diff'))}</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${conclusion}
    <p class="mt-2 text-[12px] text-muted">${esc(t(r.samePeriod ? 'nf.periodSame' : 'nf.periodAll', { since: r.since }))}</p>
    <p class="mt-1 text-[12px] text-muted">${esc(t('nf.note'))}</p></section>`;
}

export function bindFormatCompare(root, posts) {
  root.addEventListener('click', (e) => {
    const w = e.target.closest('[data-fmt-stage]')?.dataset.fmtStage;
    if (!w) return;
    const card = root.querySelector('#format-card');
    if (card) card.outerHTML = formatCompareHtml(posts, w);
  });
}
