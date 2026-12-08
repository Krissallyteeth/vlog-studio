import { median } from './stats.js';

export const MIN_SPEND = 60;
export const STEP = 10;
export const DEFAULT_MAX = 150;

// Cash is the actual bill. To test a repeat without another bonus, assume the
// same results per unit of total delivery. This scenario is not a promise.
export const withoutBonus = (order) => order.result > 0 ? (order.spend + (order.credit ?? 0)) / order.result : null;

export function roundEvidence(orders, prior, mine) {
  const eligible = new Set(prior);
  const byPost = new Map();
  for (const order of orders) {
    for (const { post } of order.links) {
      if (!byPost.has(post.id)) byPost.set(post.id, []);
      byPost.get(post.id).push(order);
    }
  }
  const next = [], ratios = [];
  for (const sequence of byPost.values()) {
    // Count all rounds before filtering, so a missing or different goal cannot renumber them.
    const a = sequence[mine.length - 1], b = sequence[mine.length];
    if (!eligible.has(b)) continue;
    if (mine.length && !eligible.has(a)) continue;
    next.push(b);
    if (a?.cost && b.cost) ratios.push(withoutBonus(b) / withoutBonus(a));
  }
  const last = mine.at(-1);
  const base = last && withoutBonus(last);
  const renewal = last ? { from: mine.length, to: mine.length + 1, n: ratios.length,
    base, forecast: base * (ratios.length >= 2 ? median(ratios) : 1) } : null;
  return { next, renewal };
}

// Only scale to a cash level supported by completed orders. Each post has
// one vote for this round. A genuine zero result is a failed observation.
export function sizeOrder({ next, renewal, full, limit, ceiling, target }) {
  const evaluate = (amount) => {
    const sample = next.filter((o) => o.spend >= amount);
    const hits = sample.filter((o) => o.result > 0 && withoutBonus(o) <= target).length;
    const supported = hits >= 2 && hits * 2 > sample.length;
    return { amount, hits, n: sample.length, supported, min: Math.ceil(amount / ceiling) };
  };
  const cap = Math.floor(limit / STEP) * STEP;
  // The sample changes only at an observed spend, so large custom caps need no long loop.
  const candidates = new Set([MIN_SPEND, ...next.map((o) => Math.min(cap, Math.floor(o.spend / STEP) * STEP))]);
  const canScale = full && (!renewal || renewal.n >= 2);
  const best = [...candidates].filter((a) => a >= MIN_SPEND && a <= cap).sort((a,b) => b - a)
    .map(evaluate).find((row) => row.amount === MIN_SPEND || (canScale && row.supported));
  if (!best) return null;
  const higher = evaluate(best.amount + STEP);
  const reason = !full ? 'test' : higher.amount > cap ? 'limit' :
    !canScale ? 'sparse' : higher.n < 2 ? 'few' : 'weak';
  const amounts = new Set([60, 70, 100, 150, best.amount, higher.amount]);
  const options = [...amounts].sort((a,b) => a-b).map(evaluate);
  return { best, higher, reason, limit, target, options, round: renewal?.to ?? 1 };
}
