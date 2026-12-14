import { MIN_SPEND } from '../../xhs/ad-sizing.js';
import { t } from '../../i18n/index.js';
import { esc, toast } from '../../ui/dom.js';
import { fmt, yuan } from '../../xhs/format.js';
import { METRIC } from '../../xhs/metrics.js';
import { growthKeys, growthSummary, comparable } from '../../xhs/growth.js';
import { policy, monthly, chinaDay, orderFacts } from '../../xhs/decisions.js';
import { getSettings, saveSettings } from '../../xhs/store.js';

const num = Number.isFinite;
const msg = (k, v) => esc(t('coach.' + k, v));
const cash = (n) => num(n) ? yuan(n) : '–';
const goalName = (g) => {
  const key = { follow: 'goalFollow', likeFav: 'goalReaction', read: 'goalReads', profile: 'goalProfile' }[g];
  return key ? t('coach.' + key) : '–';
};
const sign = (v, s) => !num(v) ? '–' : (v > 0 ? '+' : '') + s;
const val = (k, v) => sign(v, ['growth', 'reachGrowth'].includes(k) ? fmt('ctr', v) :
  k === 'conversion' || METRIC[k]?.kind === 'pct' ? fmt('ctr', v) + 'p' : fmt(k, v));
const badge = (s, name) => `<span class="badge ${['more','start','good','sustain','recover'].includes(s) ? 'cf-good' : ['bad','lag','zeroResult'].includes(s) ? 'cf-bad' : 'bg-surface-2'}">${name}</span>`;
const ref = (n) => n === 2 ? ' · ' + msg('ref') : '';
export const actionLabel = (d) => [msg(d.action), d.amount > 0 ? esc(goalName(d.goal)) : '', d.amount > 0 || d.action === 'stop' ? cash(d.amount) : ''].filter(Boolean).join(' · ');

function amountHtml(d, compact) {
  const { basis: b, renewal: r } = d;
  if (!b && !r) return '';
  const last = d.performance.at(-1);
  const scenario = r && !compact ? `<p class="mt-1">${msg('size.scenario', {
    paid: cash(last.spend), credit: cash(last.credit ?? 0), result: last.result, base: cash(r.base),
  })} ${r.n >= 2 ? msg('size.compare', { n:r.n, cost:cash(r.forecast) }) : ''}
    ${msg('size.target', { usual:cash(d.usual), target:cash(d.target) })}</p>` : '';
  if (!b) return scenario;
  const { best, higher, reason, limit, target, options, round } = b;
  const pass = best.amount > MIN_SPEND ? msg('size.pass', { ...best, amount:cash(best.amount), round, target:cash(target) }) : '';
  const stop = msg('size.' + reason, { ...higher, round, higher:cash(higher.amount), limit:cash(limit),
    ...(reason === 'sparse' ? r : {}) });
  const follow = d.goal === 'follow';
  const threshold = msg(follow ? 'size.goalFollow' : 'size.goalReaction', {
    amount:cash(best.amount), min:best.min, cap:cash(d.ceiling),
  });
  return `<div class="mt-2 text-[13px] leading-relaxed" data-amount-basis>
    <p>${pass} ${stop}</p>
    ${scenario}
    <p class="mt-1 font-semibold">${threshold}</p>
    ${compact ? '' : `<details class="mt-2"><summary class="cursor-pointer font-semibold">${msg('size.more')}</summary>
      <table class="mt-2 w-full text-right tabular-nums [&_tr]:border-b [&_tr]:border-line [&_td]:py-1">
      <thead><tr><th class="text-left">${msg('size.cash')}</th><th>${msg(follow ? 'size.needFollow' : 'size.needReaction')}</th><th>${msg('size.hit')}</th></tr></thead>
      <tbody>${options.map((o) => `<tr class="${o.amount === d.amount ? 'font-bold cf-good' : ''}"><td class="text-left">${cash(o.amount)}</td><td>${o.min}</td><td>${o.amount > limit ? msg('size.over') : o.n ? o.hits + ' / ' + o.n : msg('size.none')}</td></tr>`).join('')}</tbody></table>
      <p class="mt-2">${msg('size.rule',{target:cash(target)})}</p>
      <p class="mt-1 text-muted">${msg('range',{n:d.pricedOrders,lo:d.range[0],hi:d.range[1]})}${ref(d.n)}</p>
    </details>`}
  </div>`;
}

export function hitBadge(d) {
  if (d.hit) return `<b class="badge cf-good">${esc(t('br.hit'))}</b> <span>${esc(t('br.rank',d.hit))}</span>`;
  return d.breakout ? `<b class="badge cf-good">${esc(t('br.badge'))}</b>` : '';
}

export function decisionHtml(d, compact = false, round = false) {
  const n = d.performance.length;
  const heading = round && !d.performance.some((p) => p.status === 'wait') ? msg('nextRound', { n: n + 1 }) : msg('action');
  const why = msg(['zeroResult','bundle'].includes(d.reason) ? d.reason : 'reason.' + d.reason);
  const orders = d.performance.map((p,i) => round && i !== n - 1 ? '' : `<li class="border-t border-line py-2">
    ${badge(p.status, msg(p.status))} ${msg('order', { i:i+1,goal:goalName(p.goal),cash:cash(p.spend),count:p.status === 'bundle' ? '–' : p.result ?? '–' })}
    ${num(p.cost) ? `<p>${msg('unit',{cost:cash(p.cost),base:cash(p.base),n:p.n})}${ref(p.n)}${num(p.change) ? ' · ' + msg('diff',{pct:val('growth',p.change)}) : ''}</p>` : ''}
    </li>`).join('');
  return `<div class="text-[14px] leading-relaxed" data-final-ad>
    ${d.hit ? `<p class="mb-1">${hitBadge(d)}<br>${esc(t('br.confirmed',d.hit))}</p>`
      : d.breakout ? `<p class="mb-1">${hitBadge(d)} ${esc(t('br.basis',{stage:d.breakout.stage.toUpperCase().replace('D','D+'),n:d.breakout.n,views:d.breakout.views,fans:d.breakout.fans,v:d.breakout.actualViews,f:d.breakout.actualFans}))}</p>` : ''}
    <p class="flex flex-wrap items-center gap-2"><strong>${heading}</strong>${badge(d.action,actionLabel(d))}</p>
    <p class="mt-1">${why} ${d.weakWatch && d.amount ? msg('weakWatch') : ''}</p>
    ${d.tracking ? `<p class="mt-1">${esc(t('br.'+d.tracking))}</p>` : ''}
    ${amountHtml(d, compact)}
    ${orders && !compact ? `<div class="mt-3 text-[13px]"><strong>${round ? msg('roundReview', { n }) : msg('record')}</strong><ul class="mt-1">${orders}</ul>${round ? '' : `<details class="text-[12px] text-muted"><summary class="cursor-pointer">${msg('ruleTitle')}</summary>${msg('adRule')} ${msg('unusual')}</details>`}</div>` : ''}</div>`;
}

export function growthHtml(r) {
  const { group, delta, trend, ref: peers } = r;
  if (!r.paired) return `<p class="text-[13px]">${msg('growthTitle')} · ${msg('missing')}${group === 'check' ? ' ' + msg('excluded') : ''}</p>`;
  const keys = growthKeys.filter((k) => num(delta[k]));
  const name = (k) => METRIC[k] ? esc(t('m.'+k)) : msg(k === 'likeFav' ? 'sum' : k);
  const rows = keys.map((k) => {
    const { median, n } = peers.stats[k];
    return `<tr><td>${name(k)}</td><td>${val(k,delta[k])}</td><td>${val(k,median)} ${n ? `(n=${n}${ref(n)})` : ''}</td></tr>`;
  }).join('');
  return `<div class="text-[14px] leading-relaxed" data-growth>
    <h3 class="font-semibold">${msg('growthTitle')} · ${msg(group)}</h3>
    <p class="mt-1 tabular-nums">${esc(t('m.views'))} <b>${fmt('views',r.a.views)} → ${fmt('views',r.b.views)}</b> (${val('growth',delta.growth)})</p>
    ${comparable(group) ? `<p>${badge(trend,msg(trend))} ${num(peers.stats.growth.median) ? msg('peers')+' '+val('growth',peers.stats.growth.median)+ref(peers.stats.growth.n) : ''}</p>` : `<p>${msg('excluded')}</p>`}
    <details class="mt-2 text-[13px]"><summary class="cursor-pointer font-semibold">${msg('details')}</summary>
    ${comparable(group) ? `<p>${msg('basis',{n:peers.n})}</p>` : ''}
    <table class="w-full text-right tabular-nums [&_td:first-child]:text-left [&_tr]:border-b [&_tr]:border-line [&_td]:py-1">
      <thead><tr><th></th><th>${msg('delta')}</th><th>${msg('peers')}</th></tr></thead><tbody>${rows}</tbody></table>
    ${['follow','likeFav'].includes(group) ? `<p>${msg('hours',{cash:cash(r.spend),h:fmt('views',r.activeHours)||'–',pc:cash(peers.spend),ph:fmt('views',peers.hours)||'–'})}</p>` : ''}
    <p class="mt-2 text-muted">${msg('cut')}</p></details></div>`;
}

export function groupHtml(posts) {
  const groups = growthSummary(posts);
  if (!groups.length) return '';
  const labels = ['growth','newFollowers','likeFav'];
  const values = groups.filter((g) => g.stats).map((g) => `<tr><td class="text-left">${msg(g.group)} (n=${g.n})</td>${labels.map((k) => `<td>${val(k,g.stats[k].median)}${ref(g.stats[k].n)}<small class="block text-muted">n=${g.stats[k].n}</small></td>`).join('')}</tr>`).join('');
  const excluded = groups.filter((g) => !g.stats).map((g) => msg(g.group)+' × '+g.n).join(' · ');
  return `<section class="card mb-3"><h2 class="font-bold">${msg('growthTitle')} · ${msg('median')}</h2>
    ${values ? `<table class="mt-2 w-full text-right text-[13px] tabular-nums [&_tr]:border-b [&_tr]:border-line [&_td]:py-2"><thead><tr><th class="text-left">${msg('group')}</th><th>${msg('growth')}</th><th>Δ ${esc(t('m.newFollowers'))}</th><th>Δ ${msg('sum')}</th></tr></thead><tbody>${values}</tbody></table>` : ''}
    <p class="mt-2 text-[12px] text-muted">${excluded} ${msg('cut')}</p></section>`;
}

export function budgetHtml(posts, settings) {
  const p = policy(settings);
  const b = monthly(orderFacts(posts),chinaDay(),p);
  return `<details class="card mb-3 text-[14px]"><summary class="cursor-pointer font-semibold">${msg('budget')} · ${esc(goalName(p.goal))}<span class="block font-normal text-muted">${msg('spent',{cash:cash(b.spent),left:b.uncertain ? msg('check') : cash(b.left)})}</span></summary>
    <form id="plan-budget" class="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
    <label class="field"><span class="field-label">${msg('goal')}</span><select name="goal" class="input">${['follow','likeFav'].map((g) => `<option value="${g}" ${g === p.goal ? 'selected' : ''}>${esc(goalName(g))}</option>`).join('')}</select></label>
    ${['month','post','normal','repeat','follow','likeFav'].map((k) => `<label class="field"><span class="field-label">${msg(k === 'follow' ? 'capFollow' : k === 'likeFav' ? 'capLike' : k)}</span><input class="input" type="number" name="${k}" min="0" step="${k === 'repeat' ? '1' : '0.01'}" value="${p[k] ?? ''}" ${k === 'normal' ? 'required' : ''}></label>`).join('')}
    <p class="col-span-full text-[13px] text-muted">${msg('budgetNote')}</p><button type="submit" class="btn btn-primary col-span-full">${msg('save')}</button></form></details>`;
}

export function bindBudget(root) {
  root.querySelector('#plan-budget')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const rules = Object.fromEntries([...data].map(([k,v]) => [k,k === 'goal' ? v : v === '' ? null : Number(v)]));
    try {
      await saveSettings({ ...await getSettings(), adPolicy: policy(rules) });
      toast(t('coach.saved'));
    } catch { toast(t('coach.fail')); }
  });
}
