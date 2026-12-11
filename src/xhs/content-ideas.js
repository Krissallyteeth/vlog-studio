import { organicExample } from './post-comparison.js';
import { natural, slowKorean } from './review.js';
import { RATES } from './funnel.js';
import { noteFormat } from './note-format.js';
import { median } from './stats.js';
import { REF_UNDER, SIDE_MIN, SPONSOR_TYPES } from './type-table.js';

const generic = new Set([...SPONSOR_TYPES, '기타', '其他', 'Other']);
const topics = p => [p.contentType, ...(p.subTypes ?? [])].filter(t => t && !generic.has(t));

// Rebuild suggestions from the current records. A tagged pairing can be evaluated on later visits.
export function contentIdeas(posts, format, usePairResults = true) {
  const eligible = posts.filter(p => noteFormat(p) === format && natural(p) && p.d1?.views > 0);
  const best = organicExample(eligible);
  if (!best) return null;
  const anchor = best.post;
  const slow = format === 'video' && slowKorean(anchor);
  const seed = topics(anchor)[0];
  const ideas = [];
  if (!slow && !seed) return { best, slow, seed, ideas };
  const hasSeed = slow ? slowKorean : p => topics(p).includes(seed);
  const used = new Set(topics(anchor));
  for (const metric of ['ctr','saveRate']) {
    const value = p => metric === 'ctr' ? p.d1.ctr : RATES.saveRate(p.d1);
    const measured = eligible.filter(p => Number.isFinite(value(p)));
    if (measured.length < SIDE_MIN + 1) continue;
    const middle = median(measured.map(value));
    const candidates = measured.filter(p => !hasSeed(p) && value(p) > middle)
      .sort((a,b) => value(b)-value(a) || b.date.localeCompare(a.date));
    for (const post of candidates) {
      const topic = topics(post)[0];
      if (!topic || used.has(topic) || (slow && topic === '한국어')) continue;
      const sameTopic = eligible.filter(p => topics(p).includes(topic) && Number.isFinite(p.d1.newFollowers));
      const paired = sameTopic.filter(hasSeed);
      const single = sameTopic.filter(p => !hasSeed(p));
      const fans = rows => median(rows.map(p => p.d1.newFollowers));
      // If repeated runs trail the same topic on its own, try a different pairing.
      if (usePairResults && paired.length >= REF_UNDER && single.length >= REF_UNDER && fans(paired) < fans(single)) continue;
      ideas.push({ topic, post, metric, value:value(post), middle, n:measured.length, paired:paired.length, fans:fans(paired) });
      used.add(topic);
      break;
    }
  }
  return { best, slow, seed, ideas };
}
