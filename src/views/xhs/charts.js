import { stage } from '../../xhs/stats.js';
import { fmt } from '../../xhs/format.js';
import { addDays } from '../../lib/dates.js';
import { isVideo, isImage } from '../../xhs/note-format.js';
import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';

// Filter only the plotted series. Keep original post numbers and the ranking denominator.
export function visiblePoints(points, hideMissing) {
  return hideMissing ? points.filter(p => Number.isFinite(p.y) || Number.isFinite(p.y2)) : points;
}

// The combined dashboard must retain all charts, without mixing formats on one line.
export function metricGroups(list) {
  return [
    { format:'video', rows:list.filter(isVideo), keys:['views','ctr','exit2s','retain5s','avgWatchRatio','completion'] },
    { format:'image', rows:list.filter(isImage), keys:['views','ctr','retain5s','avgWatch','interactionRate'] },
  ].filter(group => group.rows.length);
}

/*
 * Each point is one record in publishing order. Gaps in a series break its line.
 *  - series colour: reference palette slot 1 (blue), stepped for dark mode via CSS variables
 *  - the fill identifies the shooting region; a separate ring identifies ad-mixed posts
 *  - fixed median: dashed grey reference line, direct-labelled
 *  - optional second series `y2` (the natural part of a count, ad traffic taken out): square markers on the same axis
 *  - hover/focus: mark the nearest post and keep its details outside the plot
 */

// Match the legend and plot without per-chart SVG gradient IDs.
export function chartMarker({shootRegion, admixed, estimated}, x, y) {
  if (estimated) return `<circle cx="${x}" cy="${y}" r="5" fill="var(--surface)" stroke="var(--series-1)" stroke-width="2"/>`;
  const kr = shootRegion === 'kr';
  const red = kr || shootRegion === 'cn';
  return `<g transform="translate(${x} ${y})">
    ${admixed ? '<circle class="chart-dot-ad" r="6.5"/>' : ''}
    <circle class="chart-dot${red ? ' chart-region-red' : ''}" r="4.5"/>
    ${kr ? '<path class="chart-kr-lower" d="M-4.5 0 A4.5 4.5 0 0 0 4.5 0 Z"/>' : ''}
  </g>`;
}

// Keep the readout within the card width, outside the plot and clear of fixed bars.
export function chartTipPosition({ x, width, tipWidth, tipHeight, above, below }) {
  const left = Math.max(0, Math.min(x - tipWidth / 2, width - tipWidth));
  return { left, onTop: above >= tipHeight + 8 || above > below };
}

// Another period is a labelled reference only. It must never become a chart point.
export function periodGap(period, metric, rows) {
  const other = period === 'd1' ? 'd2' : 'd1';
  const recorded = rows.map(post => stage(post,other)[metric]).filter(Number.isFinite);
  const single = rows.length === 1 ? rows[0] : null;
  return { other, count:recorded.length, value:single ? recorded[0] ?? null : null,
    cutoff:single?.date ? addDays(single.date,period === 'd1' ? 1 : 2) : '', id:single?.id };
}

function gapHtml({period, metric, rows}) {
  const {other,count,value,cutoff,id} = periodGap(period,metric,rows);
  const day = period === 'd1' ? 'D+1' : 'D+2';
  const alt = period === 'd1' ? 'D+2' : 'D+1';
  const ref = value != null ? t('chart.reference',{day:alt,value:fmt(metric,value)}) : t('chart.recorded',{day:alt,n:count});
  return `<div class="grid justify-items-center gap-2 py-4 text-center text-[13px] sm:py-8">
    <p class="text-muted">${esc(t('chart.unrecorded',{day}))}${cutoff && metric !== 'views' ? ' · '+esc(cutoff)+' 00:00' : ''}</p>
    ${count ? `<p class="text-[16px] font-semibold">${esc(ref)}</p>` : ''}
    <div class="flex flex-wrap justify-center gap-4">
      ${count ? `<button type="button" class="link-btn" data-show-period="${other}">${esc(t('chart.switch',{day:alt}))}</button>` : ''}
      ${id ? `<a class="link-btn" href="#/ocr/${encodeURIComponent(id)}/${period}">${esc(t('chart.enter',{day}))}</a>` : ''}
    </div></div>`;
}

export function metricChart(host, { points, baseline = null, baselineLabel = '', format, height = 190, title = '', countMax, selected, onSelect, period, metric, rows }) {
  host.classList.add('chart-host');
  host._chart = { points, baseline, baselineLabel, format, height, title, countMax, selected, onSelect, period, metric, rows };
  if (!host._observer && typeof ResizeObserver !== 'undefined') {
    host._observer = new ResizeObserver(() => draw(host));
    host._observer.observe(host);
  }
  draw(host);
}

function draw(host) {
  const { points, baseline, baselineLabel, format, height, title, countMax, selected, onSelect } = host._chart;
  const W = Math.max(260, host.clientWidth || 600);
  const H = height;
  const dated = points.length > 0 && Number.isFinite(points[0].timestamp);
  const pad = { l: dated ? 58 : 46, r: dated ? 36 : 14, t: 14, b: 24 };
  const vals = points.flatMap((p) => [p.y, p.y2]).filter((v) => typeof v === 'number');
  if (!vals.length) {
    host.innerHTML = host._chart.period ? gapHtml(host._chart) : `<p class="py-3 text-center text-[13px] text-muted sm:py-10">${esc(t('chart.noData'))}</p>`;
    return;
  }
  let lo = Math.min(...vals, baseline ?? Infinity);
  let hi = Math.max(...vals, baseline ?? -Infinity);
  if (lo === hi) {
    lo -= Math.abs(lo) * 0.1 || 1;
    hi += Math.abs(hi) * 0.1 || 1;
  }
  const span = hi - lo;
  lo = Math.max(lo > 0 ? 0 : lo, lo - span * 0.1);
  hi += span * 0.1;
  if (Number.isFinite(countMax)) {
    lo = 0;
    hi = Math.max(2, 2 * Math.ceil(countMax / 2));
  }
  if (dated) {
    lo = Math.max(0, Math.floor(lo));
    hi = lo + Math.max(2, 2 * Math.ceil((hi - lo) / 2));
  }
  const last = points.length - 1;
  const fraction = i => !last ? 0.5 : dated
    ? (points[i].timestamp - points[0].timestamp) / (points[last].timestamp - points[0].timestamp)
    : i / last;
  const x = i => pad.l + fraction(i) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ticks = [lo, (lo + hi) / 2, hi];
  function linePath(valueOf) {
    const segments = [];
    let command = 'M';
    points.forEach((p, i) => {
      const value = valueOf(p);
      if (Number.isFinite(value)) {
        segments.push(`${command}${x(i).toFixed(1)},${y(value).toFixed(1)}`);
        command = 'L';
      } else {
        command = 'M';
      }
    });
    return segments.join('');
  }
  const hasEstimate = points.some(p => Number.isFinite(p.y2));
  const organicCount = p => p.admixed ? p.y2 : p.y;
  const every = Math.ceil(points.length / Math.max(2, Math.floor((W - pad.l) / 70)));
  let lastLabel = -Infinity;
  function showLabel(i) {
    if (!dated) return i % every === 0 || i === last;
    if (i !== last && (x(i) - lastLabel < 76 || x(last) - x(i) < 76)) return false;
    lastLabel = x(i);
    return true;
  }
  host.innerHTML = `
    <svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(title)}">
      ${ticks.map((v) => `<line class="chart-grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text class="chart-tick" x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${esc(format(v))}</text>`).join('')}
      ${points.map((p, i) => (showLabel(i) ? `<text class="chart-tick chart-x-tick" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(p.label)}</text>` : '')).join('')}
      ${typeof baseline === 'number' ? `<line class="chart-base" x1="${pad.l}" x2="${W - pad.r}" y1="${y(baseline)}" y2="${y(baseline)}"/><text class="chart-base-label" x="${W - pad.r}" y="${y(baseline) - 5}" text-anchor="end">${esc(baselineLabel)} ${esc(format(baseline))}</text>` : ''}
      <line class="chart-cross" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}" visibility="hidden"/>
      <path class="chart-line" d="${linePath(p => p.y)}"/>
      ${hasEstimate ? `<path class="chart-line-2" d="${linePath(organicCount)}"/>` : ''}
      ${Number.isFinite(points[selected]?.y) ? `<circle fill="none" stroke="currentColor" cx="${x(selected)}" cy="${y(points[selected].y)}" r="8"/>` : ''}
      ${points.map((p,i) => Number.isFinite(p.y2) ? `<rect class="chart-dot-2" x="${x(i)-3.5}" y="${y(p.y2)-3.5}" width="7" height="7"/>` : '').join('')}
      ${points.map((p,i) => p.milestone ? `<circle class="chart-milestone" cx="${x(i)}" cy="${y(p.y)}" r="8"/>` : '').join('')}
      ${points.map((p,i) => Number.isFinite(p.y) ? chartMarker(p,x(i),y(p.y)) : '').join('')}
      <circle class="chart-focus" r="9.5" visibility="hidden"/>
      <rect class="chart-hit" x="${pad.l}" y="0" width="${W - pad.l - pad.r}" height="${H}" tabindex="0"/>
    </svg>
    <span class="chart-index" hidden></span>
    <div class="chart-tip" role="status" hidden></div>`;
  const svg = host.querySelector('svg');
  const tip = host.querySelector('.chart-tip');
  const cross = host.querySelector('.chart-cross');
  const ring = host.querySelector('.chart-focus');
  const index = host.querySelector('.chart-index');
  const ticksX = host.querySelectorAll('.chart-x-tick');
  let active;
  const show = (i) => {
    const p = points[i];
    if (!p || i === active) return;
    active = i;
    const value = Number.isFinite(p.y) ? p.y : p.y2;
    ring.setAttribute('visibility', Number.isFinite(value) ? 'visible' : 'hidden');
    if (Number.isFinite(value)) {
      ring.setAttribute('cx', x(i));
      ring.setAttribute('cy', y(value));
    }
    // Use the original post number even when gaps or other formats are filtered out.
    if (!dated && p.label) {
      index.textContent = p.label;
      index.hidden = false;
      const half = index.offsetWidth / 2;
      const center = Math.max(half, Math.min(x(i), W - half));
      index.style.left = `${center}px`;
      ticksX.forEach(tick => {
        tick.style.visibility = Math.abs(Number(tick.getAttribute('x')) - center) < half + 16 ? 'hidden' : '';
      });
    }
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = [!dated && p.label, Number.isFinite(p.y) ? format(p.y) : '–'].filter(Boolean).join(' · ');
    const name = document.createElement('span');
    name.textContent = p.title;
    const meta = document.createElement('span');
    meta.className = 'text-muted';
    const region = ['kr','cn','other'].includes(p.shootRegion) ? p.shootRegion : 'unset';
    const ad = p.admixed ? t('xg.admixed') : p.admixed === false ? t('chart.natural') : '';
    meta.textContent = [p.date, dated && !p.shootRegion ? '' : t('oi.region.'+region), ad, typeof baseline === 'number' && typeof p.y === 'number' && baseline !== 0 ? `${t('chart.vsBase')} ${((p.y / baseline - 1) * 100).toFixed(0)}%` : ''].filter(Boolean).join(' · ');
    tip.append(strong, name, meta);
    if (typeof p.y2 === 'number') {
      const nat = document.createElement('span');
      nat.className = 'block text-[11px]';
      nat.textContent = t('chart.split', { natural: format(p.y2), ad: format(Math.max(0, p.y - p.y2)) });
      tip.append(nat);
    }
    if (p.note) {
      const note = document.createElement('span');
      note.className = 'block text-[11px]';
      note.textContent = p.note;
      tip.append(note);
    }
    const rect = svg.getBoundingClientRect();
    const top = document.querySelector('.top-bar')?.getBoundingClientRect().bottom ?? 0;
    const bottom = document.querySelector('.bottom-nav')?.getBoundingClientRect().top ?? window.innerHeight;
    const {left, onTop} = chartTipPosition({
      x:x(i), width:W, tipWidth:tip.offsetWidth, tipHeight:tip.offsetHeight,
      above:rect.top - Math.max(0, top), below:Math.min(window.innerHeight, bottom) - rect.bottom,
    });
    tip.classList.toggle('is-above', onTop);
    tip.style.left = `${left}px`;
  };
  const nearest = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    let best = 0;
    points.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    });
    return best;
  };
  let focusIdx = selected ?? points.length - 1;
  svg.addEventListener('click', e => {
    focusIdx = nearest(e.clientX);
    if (onSelect) onSelect(focusIdx);
    else show(focusIdx);
  });
  svg.addEventListener('pointermove', (e) => show((focusIdx = nearest(e.clientX))));
  const hide = () => {
    active = undefined;
    tip.hidden = true;
    index.hidden = true;
    ticksX.forEach(tick => { tick.style.visibility = ''; });
    ring.setAttribute('visibility', 'hidden');
    cross.setAttribute('visibility', 'hidden');
  };
  svg.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hide(); });
  const hit = host.querySelector('.chart-hit');
  hit.addEventListener('focus', () => show(focusIdx));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      focusIdx = Math.min(points.length - 1, Math.max(0, focusIdx + (e.key === 'ArrowRight' ? 1 : -1)));
      show(focusIdx);
    }
    if (onSelect && ['Enter',' '].includes(e.key)) {
      e.preventDefault();
      onSelect(focusIdx);
      host.querySelector('.chart-hit')?.focus();
    }
  });
}

function legendMarker(shootRegion, label, admixed = false) {
  return `<span><svg width="16" height="16" aria-hidden="true">${chartMarker({shootRegion,admixed},8,8)}</svg>${esc(label)}</span>`;
}

export const chartLegend = ({baseline = true} = {}) => `<div class="chart-legend">
  ${legendMarker('kr',t('oi.region.kr'))}
  ${legendMarker('cn',t('oi.region.cn'))}
  ${legendMarker('',t('chart.otherRegion'))}
  ${legendMarker('',t('chart.adMixed'),true)}
  <span><i class="lg-nat"></i>${esc(t('chart.naturalEst'))}</span>
  ${baseline ? '<span><i class="lg-base"></i>'+esc(t('chart.baseline'))+'</span>' : ''}
</div>`;
