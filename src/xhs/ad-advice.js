import { paidFollowers } from './attribution.js';
import { MIN_SPEND, STEP } from './ad-sizing.js';
import { adInWindow, adOrders, goalType } from './ad-report.js';
import { METRIC } from './metrics.js';
import { median, ordered, relDiff, stage } from './stats.js';
import { isValidRecord, noteFormat } from './note-format.js';
import { windowOf } from './growth.js';
import { stageDay } from './store.js';

/*
 * Should this post get an ad — after D+1, after D+2 — and how did the actual decision turn out?
 * Each judgement uses only what was known then: posts published before this one and the ads
 * started before the decision day. So old posts show what the app would have said at the time,
 * and the rules move as records grow. Rule-based, no AI; every cut-off comes from the user's data.
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MIN = 2;
const day = (s, add = 0) => new Date(Date.parse(`${s}T00:00:00Z`) + add * 86400000).toISOString().slice(0, 10);
const sum = (xs, f) => xs.reduce((a, x) => a + (isNum(f(x)) ? f(x) : 0), 0);
const perFollow = (list) => {
  const known = list.filter((o) => isNum(o.spend) && isNum(o.metrics.follows));
  const f = sum(known, (o) => o.metrics.follows);
  return f > 0 ? sum(known, (o) => o.spend) / f : null;
};

/**
 * What the app says at D+1 ('d1') or D+2 ('d2'): { verdict: go|hold|skip|unknown, reasons, expect }.
 * `model` (optional, learning.js "advice"): each signal's part of the score is multiplied by the
 * weight learned from how that signal did on my past ads (1 = original rule).
 */
export function adviceAt(post, posts, baseline, which = 'd1', model = null, objective = 'follow') {
  const learned = objective === 'follow' && model?.advice?.status === 'active' && !model.advice.locked ? model.advice.weights : null;
  const w = (signal) => (learned && isNum(learned[signal]) ? learned[signal] : 1);
  const d = stage(post, which);
  if (!isNum(d.views) || !post.date) return null;
  const decideOn = day(post.date, which === 'd1' ? 1 : 2);
  if (!isValidRecord(post) || windowOf(post).group === 'check' || adInWindow(post, which).any) return { verdict: 'unknown', reasons: [{ key: 'mixedData', vars: {} }], expect: null, decideOn };
  const before = ordered(posts).filter((p) => p.id !== post.id && p.date && p.date < post.date && isValidRecord(p) && windowOf(p).group !== 'check' && noteFormat(p) === noteFormat(post) && !adInWindow(p, which).any);
  const views = (p) => stage(p, which).views;
  const medView = median(before.map(views).filter(isNum));
  if (!isNum(medView) || before.filter((p) => isNum(stage(p, which).views)).length < 3) return { verdict: 'unknown', reasons: [{ key: 'fewPosts', vars: { n: before.filter((p) => isNum(stage(p, which).views)).length } }], expect: null, decideOn };
  if (medView === 0) return { verdict: 'unknown', reasons: [{ key: 'zeroBase', vars: {} }], expect: null, decideOn };
  const reasons = [];
  let score = 0;
  // 1. Natural views at this point against my usual level.
  const rel = relDiff(d.views, medView, 1);
  // Clearly above/below (±20%) counts in full; close to my median only half, so a post a little
  // under it is not ruled out by that alone.
  score += w('views') * (rel >= 0.2 ? 1 : rel <= -0.2 ? -1 : d.views >= medView ? 0.5 : -0.5);
  reasons.push({ key: d.views >= medView ? 'viewsHigh' : 'viewsLow', vars: { v: d.views, med: Math.round(medView), pct: Math.round(Math.abs(rel) * 100) } });
  // 2. The cover: an ad buys exposure; a cover people do not click wastes it.
  const ctrValues = before.map((p) => stage(p, which).ctr).filter(isNum);
  const ctrBase = ctrValues.length >= 3 ? median(ctrValues) : null;
  const ctrRel = relDiff(d.ctr, ctrBase, METRIC.ctr.dir);
  if (isNum(ctrRel) && ctrRel < -METRIC.ctr.band) {
    score -= 0.5 * w('ctr');
    reasons.push({ key: 'ctrWeak', vars: { v: d.ctr, base: ctrBase } });
  }
  // 3. D+2: is the post still growing on its own (D+1 → D+2 views) compared with my usual growth?
  if (which === 'd2') {
    const g = (p) => (isNum(stage(p, 'd2').views) && stage(p, 'd1').views > 0 ? stage(p, 'd2').views / stage(p, 'd1').views : null);
    const mine = g(post);
    const growthValues = before.filter((p) => !adInWindow(p, 'd1').any && !adInWindow(p, 'd2').any).map(g).filter(isNum);
    const usual = growthValues.length >= 3 ? median(growthValues) : null;
    if (isNum(mine) && isNum(usual) && usual > 0) {
      const up = mine >= usual * 1.3;
      const down = mine <= usual * 0.8;
      if (up) score += w('growth');
      if (down) score -= 0.5 * w('growth');
      if (up || down) reasons.push({ key: up ? 'growing' : 'stalling', vars: { now: Math.round(mine * 100) / 100, usual: Math.round(usual * 100) / 100 } });
    }
  }
  // 4. What my own follower ads cost on posts like this one (same side of my median views).
  const orders = adOrders(posts.filter((p) => p.id !== post.id && p.date < post.date && noteFormat(p) === noteFormat(post))).filter((o) => o.date && o.date < decideOn && !o.dateEstimated && !o.ad.pending && (!o.ad.end || o.ad.end.slice(0, 10) < decideOn) && goalType(o.goal) === 'follow' && isNum(o.metrics.follows) && isNum(o.spend) && !o.multi);
  const side = orders.filter((o) => isNum(views(o.links[0].post)) && (views(o.links[0].post) >= medView) === (d.views >= medView));
  const all = perFollow(orders);
  const sideCost = perFollow(side);
  const expect = side.length >= MIN && isNum(sideCost) ? { cost: Math.round(sideCost * 100) / 100, n: side.length, all: isNum(all) ? Math.round(all * 100) / 100 : null } : null;
  if (objective === 'follow' && expect && isNum(all)) {
    if (expect.cost <= all * 0.9) score += 0.5 * w('cost');
    if (expect.cost >= all * 1.3) score -= 0.5 * w('cost');
    reasons.push({ key: 'expect', vars: { cost: expect.cost, n: expect.n, all: expect.all } });
  }
  const verdict = score >= 1 ? 'go' : score <= -1 ? 'skip' : 'hold';
  return { verdict, reasons, expect: objective === 'follow' ? expect : null, decideOn, weighted: !!learned };
}

/**
 * The whole story of a post's ad: D+1 and D+2 advice, what was done, how it turned out.
 * final.key: followed | against | ranBeforeAdvice | notRun | notYet; final.outcome: good | mid | bad | unknown.
 */
export function adTimeline(post, posts, baseline, { today = new Date().toISOString().slice(0, 10), model = null } = {}) {
  const d1 = adviceAt(post, posts, baseline, 'd1', model);
  const d2 = adviceAt(post, posts, baseline, 'd2', model);
  const ads = (post.ads ?? []).filter((a) => a.executed !== false).sort((a, b) => (stageDay(a.stage) ?? 99) - (stageDay(b.stage) ?? 99));
  const first = ads[0];
  const followerAds = ads.filter((a) => goalType(a.goal) === 'follow');
  const fol = followerAds.filter((a) => isNum(paidFollowers(a)) && isNum(a.spend));
  const complete = fol.length === followerAds.length;
  const f = sum(fol, (a) => paidFollowers(a) * (isNum(a.share) ? a.share : 1));
  const actual = complete && f > 0 ? Math.round((sum(fol, (a) => a.spend) / f) * 100) / 100 : null;
  // My usual price of a follower when the ad was run (orders before it).
  const firstDay = first?.start?.slice(0, 10) || (post.date && first ? day(post.date, stageDay(first.stage) ?? 1) : '');
  const usual = perFollow(adOrders(posts.filter((p) => p.id !== post.id && noteFormat(p) === noteFormat(post))).filter((o) => o.date && firstDay && o.date < firstDay && !o.multi && !o.dateEstimated && !o.ad.pending && goalType(o.goal) === 'follow' && isNum(o.metrics.follows)));
  const outcome = complete && fol.length && f === 0 ? 'zero' : !isNum(actual) || !isNum(usual) ? 'unknown' : actual <= usual * 1.05 ? 'good' : actual >= usual * 1.3 ? 'bad' : 'mid';
  let key;
  let advised = null;
  if (!first) key = post.date && today >= day(post.date, 3) ? 'notRun' : 'notYet';
  else {
    const n = stageDay(first.stage);
    advised = n === 1 ? d1 : n >= 2 ? d2 ?? d1 : null;
    key = !advised || advised.verdict === 'unknown' ? 'ranBeforeAdvice' : advised.verdict === 'skip' ? 'against' : 'followed';
  }
  return { d1, d2, ad: first ? { stage: first.stage, spend: sum(ads, (a) => a.spend), perFollow: actual, usual: isNum(usual) ? Math.round(usual * 100) / 100 : null } : null, final: { key, outcome, advised: advised?.verdict ?? null }, advice: advised, followUp: followUpAd(post, posts, { today }) };
}

/*
 * After a follower ad on this post: run another one, and for how much? A plain answer from my own
 * orders — no natural-reach judgement is needed (the ad already mixed the numbers).
 *  - The price this post's follower ads got against my usual price before them.
 *  - If I ran second follower ads on other posts, how much dearer the second one usually was
 *    (applied to this post's price); without such history, this post's price as it is.
 *  - More (verdict 'more') when that expected price is at least 20% under my usual; otherwise stop.
 *  - Historical comparison: last cash spend on the current minimum and step grid, with the
 *    followers it would bring between my usual price and the expected one.
 * Only within a week of publishing (later, the post has stopped being shown).
 */
const MORE_BELOW = 0.8;
const FRESH_DAYS = 7;
const r2 = (v) => Math.round(v * 100) / 100;
const adDay = (post, a) => a.start?.slice(0, 10) || (post.date ? day(post.date, stageDay(a.stage) ?? 1) : '');
const followAds = (post) => (post.ads ?? []).filter((a) => a.executed !== false && goalType(a.goal) === 'follow').sort((a, b) => adDay(post, a).localeCompare(adDay(post, b)));
const costOf = (list) => {
  const f = sum(list, (a) => paidFollowers(a) * (isNum(a.share) ? a.share : 1));
  return f > 0 ? sum(list, (a) => a.spend) / f : null;
};
const hasResult = (a) => !a.pending && isNum(paidFollowers(a)) && isNum(a.spend);

export function followUpAd(post, posts, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const ads = followAds(post);
  if (!ads.length) return null;
  if (!ads.every(hasResult)) return { verdict: 'wait' };
  if (post.date && today > day(post.date, FRESH_DAYS)) return { verdict: 'late', days: FRESH_DAYS };
  const last = ads.at(-1);
  const follows = sum(ads, (a) => paidFollowers(a) * (isNum(a.share) ? a.share : 1));
  const cost = costOf(ads);
  const since = adDay(post, ads[0]) || '9999';
  const before = adOrders(posts.filter((p) => p.id !== post.id)).filter((o) => o.date && o.date < since && goalType(o.goal) === 'follow' && isNum(o.metrics.follows) && isNum(o.spend));
  const usual = perFollow(before);
  if (!isNum(usual) || before.length < MIN) return { verdict: 'unknown', n: before.length };
  if (follows === 0 || !isNum(cost)) return { verdict: 'stop', reason: 'zero', usual: r2(usual) };
  // My second follower ads on other posts: how their price compared with the first.
  const ratios = posts
    .filter((p) => p.id !== post.id)
    .map((p) => followAds(p).filter(hasResult))
    .filter((list) => list.length >= 2)
    .map((list) => [costOf([list[0]]), costOf([list[1]])])
    .filter(([a, b]) => isNum(a) && isNum(b) && a > 0)
    .map(([a, b]) => b / a);
  const ratio = ratios.length >= MIN ? median(ratios) : null;
  const expect = cost * (ratio ?? 1);
  const amount = Math.max(MIN_SPEND, Math.floor(last.spend / STEP) * STEP);
  const base = { cost: r2(cost), usual: r2(usual), n: before.length, ratio: ratio == null ? null : r2(ratio), ratioN: ratios.length, expect: r2(expect), pct: Math.round(Math.abs(1 - expect / usual) * 100) };
  if (expect > usual * MORE_BELOW) return { verdict: 'stop', reason: 'price', ...base };
  return {
    verdict: 'more',
    ...base,
    amount,
    credit: isNum(last.credit) && last.credit > 0 ? last.credit : null,
    goal: last.goal,
    hours: last.hours ?? null,
    range: [Math.floor(amount / usual), Math.floor(amount / expect)],
  };
}

/** Over all posts: how decisions and advice turned out (to learn whether the advice is worth following). */
export function adviceRecord(posts, baseline, opts) {
  const rows = ordered(posts).filter((p) => p.date).map((p) => ({ post: p, tl: adTimeline(p, posts, baseline, opts) }));
  const group = (k) => rows.filter((r) => r.tl.final.key === k);
  const cost = (list) => {
    const xs = list.filter((r) => ['good', 'mid', 'bad'].includes(r.tl.final.outcome)).map((r) => r.tl.ad?.perFollow).filter(isNum);
    return xs.length ? Math.round(median(xs) * 100) / 100 : null;
  };
  return {
    rows,
    followed: { n: group('followed').length, measured: group('followed').filter((r) => ['good', 'mid', 'bad'].includes(r.tl.final.outcome)).length, cost: cost(group('followed')), good: group('followed').filter((r) => r.tl.final.outcome === 'good').length },
    against: { n: group('against').length, measured: group('against').filter((r) => ['good', 'mid', 'bad'].includes(r.tl.final.outcome)).length, cost: cost(group('against')), good: group('against').filter((r) => r.tl.final.outcome === 'good').length },
    unmeasured: rows.filter((r) => r.tl.ad && r.tl.final.outcome === 'unknown').length,
    zero: rows.filter((r) => r.tl.final.outcome === 'zero').length,
    notRun: group('notRun').length,
    pending: rows.filter((r) => r.tl.final.key === 'notYet' && (r.tl.d2 ?? r.tl.d1)),
  };
}
