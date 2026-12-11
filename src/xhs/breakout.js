import { windowOf, comparable } from './growth.js';
import { noteFormat } from './note-format.js';
import { pointsTrend } from './checkpoints.js';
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
