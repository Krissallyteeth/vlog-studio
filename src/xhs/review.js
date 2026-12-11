import { windowOf } from './growth.js';
import { isImage, noteFormat } from './note-format.js';
import { ordered, median, stage } from './stats.js';
import { METRIC } from './metrics.js';
import { funnelValues, postFunnel } from './funnel.js';

const num = Number.isFinite;
export const natural = (p) => !['check','early'].includes(windowOf(p).group);
export const slowKorean = (p) => /slow\s*korean|슬로우\s*(?:코리안|한국어)|느린\s*한국어|慢速[韩韓][语語]/i.test([p.contentType,...(p.subTypes ?? []),p.title].join(' '));

export function editKey(post, step, metric) {
  if (isImage(post)) return 'img' + step[0].toUpperCase() + step.slice(1);
  const intro = post.experiments?.intro;
  if (step === 'opening') {
    if (slowKorean(post)) return 'slowKorean';
    if (intro === '있음') return 'overlay';
    if (intro !== '없음') return 'opening';
    if (/집꾸미기|인테리어|家居/.test(post.contentType)) return 'reveal';
    return 'startScene';
  }
  if (step === 'click') return slowKorean(post) ? 'slowCover' : /여행|旅行/.test(post.contentType) ? 'travel' : 'cover';
  if (step === 'traffic') return 'distribution';
  if (step === 'depth') return metric === 'completion' ? 'completion' : 'trim';
  if (step === 'engage') return metric === 'shareRate' ? 'share' : 'saveInfo';
  return 'follow';
}

export function editTrial(post, check) {
  const m = check?.metrics?.[0];
  if (!check || !m) return null;
  const segment = (post.d1Meta?.segments ?? []).filter((s) => s.from && s.to && s.loss > 0 && s.loss <= 1)
    .sort((a,b) => b.loss-a.loss)[0];
  return { step:check.step, m, segment:check.step === 'depth' ? segment : null };
}

// The overall label describes a balance of observed signals, not a weighted prediction.
export function review(post, posts, baseline, model) {
  const image = isImage(post);
  const past = posts.filter((p) => p.id !== post.id && p.date && p.date < post.date && noteFormat(p) === noteFormat(post) && natural(p));
  const values = funnelValues(post);
  const history = past.map((p) => funnelValues(p));
  const keys = ['views','ctr', image ? 'saveRate' : 'retain5s', 'interactionRate', 'completion'];
  const unavailable = { grade:'few', facts:[], keep:null, edit:null, topic:'sample', n:past.length };
  if (!natural(post)) return { ...unavailable, grade:'verify' };
  if (!num(values.views)) return { ...unavailable, grade:'capture' };
  const facts = keys.flatMap((key) => {
    const vs = history.map((s) => s[key]).filter(num);
    const base = median(vs);
    if (vs.length < 2 || !num(values[key]) || !(base > 0)) return [];
    const band = METRIC[key]?.band ?? 0.1;
    const v = values[key];
    return [{key, value:v, base, n:vs.length, state:v>base*(1+band) ? 1 : v<base*(1-band) ? -1 : 0}];
  });
  const good = facts.filter((f) => f.state === 1);
  const weak = facts.filter((f) => f.state === -1);
  const balance = good.length - weak.length;
  const grade = facts.length < 3 ? 'few' : balance >= 3 ? 'great' : balance > 0 ? 'solid' : balance === 0 ? 'even' : balance <= -3 ? 'fix' : 'soft';
  const keep = good.find((f) => f.key === 'ctr') ?? good.find((f) => f.key !== 'views') ?? good[0];
  const funnel = postFunnel(post,posts,baseline,'d1',model);
  const fix = funnel.checks.find((c) => c.metrics?.length && !good.some((f) => f.key === c.metrics[0].key));
  const kind = past.filter((p) => post.contentType && p.contentType === post.contentType && slowKorean(p) === slowKorean(post));
  const topic = ['solid','great'].includes(grade) ? 'repeatTopic' : kind.length < 2 ? 'sample' : 'retry';
  return {grade, facts, keep, edit:editTrial(post,fix), topic, n:kind.length, version:image ? null : baseline?.version};
}

export function weekly(posts, baseline) {
  const recent = ordered(posts).reverse().filter((p) => natural(p) && num(p.d1?.views)).slice(0,5);
  const keys = ['ctr','retain5s','exit2s','avgWatchRatio','interactionRate','exposure'];
  if (!baseline || recent.length < 3) return null;
  const rows = recent.map((p) => stage(p));
  const matches = keys.flatMap((key) => {
    const base = baseline.medians?.[key];
    const vs = rows.map((r) => r[key]).filter(num);
    if (!(base>0) || vs.length < 3) return [];
    const count = vs.filter((v) => (v/base-1)*METRIC[key].dir < -METRIC[key].band).length;
    return count > vs.length/2 ? [{key, count, n:vs.length, base, value:median(vs)}] : [];
  });
  return matches.sort((a,b) => b.count-a.count)[0] ?? null;
}
