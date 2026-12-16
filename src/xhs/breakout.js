import { windowOf, comparable } from './growth.js';
import { addDays, isValidDate } from '../lib/dates.js';
import { FORMATS, isValidRecord, noteFormat } from './note-format.js';
import { dayValues, pointsTrend } from './checkpoints.js';
import { median } from './stats.js';

const eligible = (p, stage) => p[stage]?.views > 0 && Number.isFinite(p[stage]?.newFollowers);
const p90 = (numbers) => numbers.sort((a,b) => a-b)[Math.ceil(numbers.length * .9) - 1];

// An account-relative screening rule, not a probability or a paid reach estimate.
export function breakout(post, posts) {
  const group = windowOf(post).group;
  if (!comparable(group) && group !== 'mixed') return null;
  const prior = posts.filter(p => p.id !== post.id && p.date < post.date && noteFormat(p) === noteFormat(post));
  for (const stage of ['d1','d2']) {
    if (!eligible(post, stage) || (stage === 'd2' && !comparable(group))) continue;
    const peers = prior.filter(p => {
      if (!eligible(p, stage)) return false;
      const g = windowOf(p).group;
      return stage === 'd1' ? comparable(g) || g === 'mixed' : g === group;
    });
    if (peers.length < 5) continue;
    const views = p90(peers.map(p => p[stage].views));
    const fans = p90(peers.map(p => p[stage].newFollowers));
    if (post[stage].views > views && post[stage].newFollowers > fans) {
      return { stage, n:peers.length, views, fans, actualViews:post[stage].views, actualFans:post[stage].newFollowers };
    }
  }
  return null;
}

export function trackCheckpoints(post, posts, candidate) {
  if (!candidate) return false;
  const group = windowOf(post).group;
  if (candidate.stage !== 'd1' || !eligible(post,'d2') || !comparable(group)) return true;
  const peers = posts.filter(p => p.date < post.date && noteFormat(p) === noteFormat(post) &&
    eligible(p,'d2') && windowOf(p).group === group);
  if (peers.length < 5) return true;
  return !(post.d2.views < median(peers.map(p=>p.d2.views)) &&
    post.d2.newFollowers < median(peers.map(p=>p.d2.newFollowers)));
}

export function followUpState(post, today) {
  const trends = ['cutoff','live'].map(k => pointsTrend(post,k)).filter(r => r?.clean &&
    Number.isFinite(r.delta.views) && r.delta.views > 0 && r.delta.newFollowers >= 0 &&
    r.to.slice(0,10) <= today && Date.parse(today) - Date.parse(r.to.slice(0,10)) <= 86400000);
  const recent = trends.sort((a,b) => b.to.localeCompare(a.to))[0];
  if (!recent) return 'observe';
  const initial = post.d1;
  if (!(initial?.views > 0 && initial?.newFollowers > 0)) return 'observe';
  return recent.delta.newFollowers / recent.delta.views >= initial.newFollowers / initial.views ? 'growing' : 'review';
}

// Historical achievement uses only earlier posts. Live ranks include later posts and ties.
// Totals can include ads. These badges never change the advertising decision.
export const HIT_MIN = 5;
// Longer tracking does not change the D+2 through D+6 comparison window.
const hitDays = [2, 3, 4, 5, 6];
function reading(p, day) {
  if (!isValidRecord(p) || !isValidDate(p.date)) return null;
  const r = day === 2 ? p.d2 : dayValues(p, addDays(p.date,day));
  return r?.views > 0 && Number.isFinite(r.views) && Number.isFinite(r.newFollowers)
    ? { date:p.date, views:r.views, fans:r.newFollowers } : null;
}

function limits(rows) {
  // Nearest rank P90 requires beating the maximum for samples of 5–9.
  return { n:rows.length, views:p90(rows.map(r=>r.views)), fans:p90(rows.map(r=>r.fans)) };
}

export function accountHit(post, posts) {
  for (const day of hitDays) {
    const current = reading(post, day);
    if (!current) continue;
    const others = posts.filter(p => p.id !== post.id && noteFormat(p) === noteFormat(post))
      .map(p => reading(p,day)).filter(Boolean);
    const prior = others.filter(r => r.date < post.date);
    if (prior.length < HIT_MIN) continue;
    const basis = limits(prior);
    if (current.views <= basis.views || current.fans <= basis.fans) continue;
    const rank = key => 1 + others.filter(r => r[key] > current[key]).length;
    return { ...basis, day, total:others.length+1, viewRank:rank('views'), fanRank:rank('fans'),
      actualViews:current.views, actualFans:current.fans };
  }
  return null;
}

export function learnHits(posts) {
  const groups = [];
  let n = 0;
  for (const format of FORMATS) {
    const same = posts.filter(p => noteFormat(p) === format);
    for (const day of hitDays) {
      const rows = same.map(p => reading(p,day)).filter(Boolean);
      n = Math.max(n,rows.length);
      if (rows.length >= HIT_MIN) groups.push({format, day, ...limits(rows)});
    }
  }
  return { area:'hits', need:HIT_MIN, n, groups, status:groups.length ? 'active' : 'learning' };
}
