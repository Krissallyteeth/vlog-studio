import { noteFormat } from './note-format.js';
import { median } from './stats.js';
import { windowOf } from './growth.js';
import { stageFromDates } from './store.js';
import { addDays } from '../lib/dates.js';

export function followerCosts(posts, choices) {
  const rows = [];
  for (const post of posts) {
    const choice = choices.get(post.id);
    const orders = choice.performance.filter(o => o.goal === 'follow' && o.spend > 0 &&
      (Number.isFinite(o.cost) || o.status === 'zeroResult') && o.result >= 0);
    const recommended = choice.amount > 0 && choice.goal === 'follow';
    if (!orders.length && !recommended) continue;
    const spend = orders.reduce((sum,o) => sum + o.spend, 0);
    const followers = orders.reduce((sum,o) => sum + o.result, 0);
    rows.push({ post, choice, recommended, orders:orders.length, spend, followers,
      cost:followers > 0 ? spend / followers : null });
  }
  for (const row of rows) {
    const peers = rows.filter(other => other !== row && noteFormat(other.post) === noteFormat(row.post) && other.cost != null);
    row.n = peers.length;
    row.reference = peers.length >= 2 ? median(peers.map(p => p.cost)) : null;
  }
  return rows.sort((a,b) => Number(b.recommended) - Number(a.recommended) ||
    (a.cost ?? Infinity) - (b.cost ?? Infinity) || b.post.date.localeCompare(a.post.date));
}

// The first-day capture closes before D+1 ad orders start.
export function organicExample(posts) {
  const eligible = posts.filter(p => !['early','check'].includes(windowOf(p).group) &&
    p.d1?.views > 0 && Number.isFinite(p.d1.newFollowers) && p.d1.newFollowers >= 0);
  if (eligible.length < 2) return null;
  const peak = Math.max(...eligible.map(p => p.d1.newFollowers));
  const best = eligible.filter(p => p.d1.newFollowers === peak);
  if (best.length === eligible.length) return null;
  return { post:best[0], tied:best.length, total:eligible.length };
}

// Missing counts and observed zeros lead to different follow-up tasks.
export function checkpointDue(post, today, candidate) {
  if (!candidate) return null;
  const stage = stageFromDates(post.date,today);
  if (!['D+2','D+3','D+4'].includes(stage)) return null;
  for (const day of [3,4]) {
    const date = addDays(post.date,day);
    if (date < today || date > addDays(today,1)) continue;
    const rows = (post.checkpoints ?? []).filter(r => r.at.slice(0,10) === date);
    const views = rows.some(r => Number.isFinite(r.values.views));
    const fans = rows.some(r => Number.isFinite(r.values.newFollowers));
    if (!views || !fans) return { stage:'D+'+day,date,upcoming:date>today,missing: !views && !fans ? 'both' : views ? 'fans' : 'views' };
  }
  return null;
}

export function coverResults(posts, field) {
  const examples = posts.filter(p => p.validity === '유효' && Number.isFinite(p.d1?.ctr) &&
    !['early','check'].includes(windowOf(p).group)).sort((a,b) => b.d1.ctr - a.d1.ctr);
  const by = new Map();
  for (const post of examples) {
    const value = post[field] || (field === 'coverOrient' && post.coverRatio === '1:1' ? '1:1' : '');
    if (!value) continue;
    if (!by.has(value)) by.set(value, []);
    by.get(value).push(post.d1.ctr);
  }
  const groups = [...by].map(([value, rates]) => ({ value, n:rates.length, ctr:median(rates) })).sort((a,b) => b.ctr-a.ctr);
  return { groups, examples: examples.slice(0, 3) };
}
