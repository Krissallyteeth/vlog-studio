import { addDays } from '../lib/dates.js';
import { adviceAt } from './ad-advice.js';
import { adOrders, goalType } from './ad-report.js';
import { windowOf } from './growth.js';
import { noteFormat } from './note-format.js';
import { median, stage } from './stats.js';
import { stageDay } from './store.js';

const num = Number.isFinite;
const sum = (xs, f) => xs.reduce((n, x) => n + f(x), 0);
const round = (n) => Math.round(n * 100) / 100;
export const chinaDay = (now = Date.now()) => new Date(+now + 28800000).toISOString().slice(0, 10);
export const defaults = { goal: 'follow', trial: 30, normal: 60, month: null, post: null, repeat: null, follow: null, likeFav: null };
export function policy(raw = {}) {
  const p = { ...defaults };
  for (const k of Object.keys(p)) if (k !== 'goal' && num(raw?.[k]) && raw[k] >= 0) p[k] = raw[k];
  if (raw?.goal === 'likeFav') p.goal = 'likeFav';
  return p;
}

export function orderFacts(posts) {
  return adOrders(posts).map((o) => {
    const g = goalType(o.goal);
    const { follows, likes, favorites } = o.metrics;
    const result = g === 'follow' ? follows : g === 'likeFav' && num(likes) && num(favorites) ? likes + favorites : null;
    const p = o.links[0].post;
    const d = stageDay(o.ad.stage);
    const date = o.dateEstimated ? (d != null && p.date ? addDays(p.date, d) : '') : o.date;
    const multi = o.multi || o.ad.noteCount > 1 || o.ad.share < 1 && num(o.ad.share);
    const usable = o.ad.status !== 'running' && !o.ad.pending && !o.ad.needsReview && !multi && o.spend > 0 && num(result);
    return { ...o, date, multi, g, result, usable, cost: usable && result > 0 ? o.spend / result : null };
  }).sort((a, b) => (a.ad.start || a.date).localeCompare(b.ad.start || b.date));
}

export function monthly(orders, today, limits) {
  const current = orders.filter((o) => o.date?.startsWith(today.slice(0, 7)));
  const spent = round(sum(current, (o) => o.spend ?? 0));
  const uncertain = orders.some((o) => !o.date) || current.some((o) => !num(o.spend) || o.ad.needsReview);
  return { spent, uncertain, left: num(limits.month) ? Math.max(0, round(limits.month - spent)) : null };
}

const resultKey = (cost, base) => !num(cost) || !(base > 0) ? 'few' : cost < base * 0.9 ? 'good' : cost > base * 1.1 ? 'bad' : 'mid';
const onPost = (o, post) => o.links.some((l) => l.post.id === post.id);
const ready = (o, date) => {
  if (!o.date || o.date >= date || !o.usable) return false;
  if (o.ad.end) return o.ad.end.slice(0, 10) < date;
  if (o.ad.hours && o.ad.start) return Date.parse(o.ad.start.slice(0, 16) + 'Z') + o.ad.hours * 3600000 <= Date.parse(date + 'T00:00Z');
  return true;
};

// Local timestamps in order reports use China time, regardless of the device's zone.
function inProgress(ad, now) {
  if (ad.status === 'running') return true;
  if (ad.status === 'done') return false;
  const time = (s) => Date.parse(s.slice(0, 16) + '+08:00');
  if (ad.end) return time(ad.end) > now;
  return Boolean(ad.start && ad.hours > 0 && time(ad.start) + ad.hours * 3600000 > now);
}

// One decision for all screens. Order results are never inferred from the post's follower delta.
export function decision(post, posts, baseline, { now = Date.now(), today = chinaDay(now), settings, model, orders = orderFacts(posts) } = {}) {
  const limits = policy(settings);
  const mine = orders.filter((o) => onPost(o, post));
  const last = mine.at(-1);
  const goal = last?.g || limits.goal;
  const group = windowOf(post).group;
  const budget = monthly(orders, today, limits);
  const d = num(post.d2?.views) && post.date && today >= addDays(post.date,2) ? 'd2' : 'd1';
  const history = (g, date) => orders.filter((o) => !onPost(o, post) && o.g === g && ready(o, date) && noteFormat(o.links[0].post) === noteFormat(post));
  const prior = history(goal, last?.date || today);
  const prices = prior.map((o) => o.cost).filter(num);
  const usual = prices.length >= 2 ? median(prices) : null;
  const ceiling = limits[goal] ?? usual;
  const performance = mine.map((o, i) => {
    const past = history(o.g, o.date).map((a) => a.cost).filter(num);
    const base = past.length >= 2 ? median(past) : null;
    const prev = mine.slice(0, i).reverse().find((a) => a.g === o.g);
    const ongoing = inProgress(o.ad, now);
    const status = o.multi ? 'bundle' : ongoing || o.ad.pending ? 'wait' : !['follow', 'likeFav'].includes(o.g) ? 'unsupportedGoal' : !o.usable ? 'wait' : !o.result ? 'zeroResult' : resultKey(o.cost, base);
    return { id:o.ad.id, goal: o.g, cost: ongoing ? null : o.cost, result: o.result, spend: o.spend, credit: o.credit, base, n: past.length, status,
      change: !ongoing && prev?.cost && !inProgress(prev.ad, now) && o.cost ? o.cost / prev.cost - 1 : null };
  });
  const out = { goal, d, group, budget, performance, usual, ceiling, n: prices.length, amount: 0 };
  const done = (action, reason = action) => ({ ...out, action, reason });
  const quote = (post.adQuotes ?? []).filter((q) => q.stage === (d === 'd1' ? 'D+1' : 'D+2')).sort((a,b) => b.capturedAt.localeCompare(a.capturedAt))[0];
  if (!last && quote?.decision === 'bought') return done('wait','boughtQuote');
  if (!last && quote?.decision === 'skipped') return done('hold','skipQuote');
  if (mine.some((o) => o.ad.pending)) return done('wait');
  if (group === 'check' || mine.some((o) => !o.date || o.date > today || o.ad.needsReview)) return done('check');
  if (last?.multi) return done('stop', 'bundle');
  if (last && !['follow', 'likeFav'].includes(last.g)) return done('stop', 'unsupported');
  if (mine.some((o) => inProgress(o.ad, now) || o.ad.end?.slice(0,10) > today)) return done('wait','ongoing');
  if (last && !last.usable) return done('wait');
  if (last && !last.result) return done('stop', 'zeroResult');
  if (last && num(ceiling) && last.cost > ceiling) return done('stop', 'expensive');
  if (post.date && today > addDays(post.date, last ? 7 : 2)) return done('closed');
  if (!last && (!post.date || today <= post.date || !num(post.d1?.views))) return done('capture');
  if (!last && today === addDays(post.date,2) && d === 'd1') return done('hold','time');
  if ((num(limits.month) && budget.uncertain) || (num(limits.post) && mine.some((o) => !num(o.spend)))) return done('check');
  const paid = sum(mine, (o) => o.links.filter((l) => l.post.id === post.id).reduce((s,l) => s + (l.ad.spend ?? 0), 0));
  const room = Math.min(budget.left ?? Infinity, num(limits.post) ? round(limits.post - paid) : Infinity);
  if (room <= 0 || (last && num(limits.repeat) && mine.length - 1 >= limits.repeat)) return done('stop', 'limit');
  if (ceiling === 0) return done('stop','guard');
  if (!num(usual) || !(ceiling > 0)) return done('hold', 'few');
  let amount, why, basis;
  if (last) {
    // Match only previous renewals for the same objective, with both orders complete.
    const byPost = new Map();
    for (const o of orders) {
      for (const { post: owner } of o.links) {
        if (!byPost.has(owner.id)) byPost.set(owner.id, []);
        byPost.get(owner.id).push(o);
      }
    }
    const eligible = new Set(prior);
    const ratios = [];
    for (const sequence of byPost.values()) {
      const a = sequence[mine.length - 1], b = sequence[mine.length];
      if (eligible.has(a) && eligible.has(b) && a.cost > 0 && b.cost > 0) ratios.push(b.cost / a.cost);
    }
    const forecast = last.cost * (ratios.length >= 2 ? median(ratios) : 1);
    out.renewal = { from: mine.length, to: mine.length + 1, n: ratios.length, forecast };
    if (forecast > Math.min(usual * 0.8, ceiling)) return done('stop', 'margin');
    amount = Math.min(last.spend, limits.normal);
    why = 'efficient';
    // Why this amount: the last order's spend, capped by the "normal" amount setting.
    basis = { key: last.spend > limits.normal ? 'capNormal' : 'sameLast', last: last.spend, cap: limits.normal };
  } else {
    const a = stage(post, d);
    const before = posts.filter((p) => p.date && p.date < post.date && noteFormat(p) === noteFormat(post) &&
      (d === 'd2' ? windowOf(p).group === 'organic' : ['organic','follow','likeFav','mixed'].includes(windowOf(p).group)));
    const signal = (x) => goal === 'follow' ? x.newFollowers : num(x.likes) && num(x.favorites) ? x.likes + x.favorites : null;
    const rate = (x) => x.views > 0 && num(signal(x)) ? signal(x) / x.views : null;
    const past = before.map((p) => rate(stage(p,d))).filter(num);
    const strong = past.length >= 3 && rate(a) > median(past);
    const advice = adviceAt(post, posts, baseline, d, noteFormat(post) === 'image' ? null : model, goal);
    out.advice = advice;
    if (!advice || advice.verdict === 'unknown' || group !== 'organic') return done('hold', 'data');
    if (advice.verdict === 'skip' && !strong) return done('stop', 'weak');
    if (advice.verdict !== 'go' && !strong) return done('hold', d === 'd1' ? 'next' : 'weak');
    if (usual > ceiling) return done('stop', 'target');
    const priorWatch = before.map((p) => stage(p,d).retain5s).filter(num);
    const recentWatch = median(priorWatch);
    out.weakWatch = noteFormat(post) === 'video' && priorWatch.length >= 3 && num(a.retain5s) && a.retain5s < recentWatch * .9;
    const full = advice.verdict === 'go' && strong && prices.length >= 3 && !out.weakWatch;
    amount = full ? limits.normal : Math.min(limits.trial, limits.normal);
    why = full ? 'strong' : strong ? 'response' : 'test';
    basis = full ? { key: 'normal', cap: limits.normal } : { key: 'trial', cap: amount };
  }
  if (amount > room && !last && limits.trial <= room) { amount = limits.trial; why = 'test'; basis = { key: 'room', cap: amount, room }; }
  if (!(amount > 0) || amount > room) return done('stop', 'limit');
  const outcomes = prior.map((o) => Math.floor(amount * o.result / o.spend));
  return { ...out, action: last ? 'more' : 'start', amount, reason: why, basis,
    pricedOrders:outcomes.length, range: [Math.min(...outcomes), Math.max(...outcomes)], credit: last?.credit, minResult: Math.ceil(amount / ceiling) };
}
