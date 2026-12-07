import { isValid, median, ordered, relDiff, stage } from './stats.js';
import { isImage, isValidRecord, noteFormat } from './note-format.js';

/*
 * Video / cover format (videoOrient, coverOrient, coverGrid) against the numbers it can touch:
 * the cover against 封面点击率 (people decide to tap on the cover), the video orientation against
 * D+1 views. Valid posts only (D+1 without ads), blank formats left out. Observations: a format
 * difference comes together with many other differences, so it is never called the cause.
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MIN = 2; // posts per side before two choices are compared
const SOLID = 3; // under this, a reference
const CLEAR = 0.1; // a 10% gap or more is "higher"; under it, "about the same"

export const FORMAT_DIMS = [
  { id: 'coverOrient', metric: 'ctr', of: (p) => p.coverOrient || null },
  { id: 'coverGrid', metric: 'ctr', of: (p) => (p.coverOrient === 'portrait' && p.coverGrid ? p.coverGrid : null) },
  { id: 'videoOrient', metric: 'views', of: (p) => p.videoOrient || null },
];

// Video posts: valid ones (the video track). 图文: valid 图文 only, never against videos.
const usable = (posts, format = 'video') => ordered(posts).filter((p) => (format === 'image' ? isImage(p) && isValidRecord(p) : isValid(p)));

/** Per dimension: the choices with enough posts, best first by its metric. */
function groupsOf(posts, dim, skipId = null, format = 'video') {
  const by = new Map();
  for (const p of usable(posts, format)) {
    if (p.id === skipId) continue;
    const level = dim.of(p);
    const v = stage(p)[dim.metric];
    if (level == null || !isNum(v)) continue;
    if (!by.has(level)) by.set(level, []);
    by.get(level).push(v);
  }
  return [...by].map(([level, xs]) => ({ level, n: xs.length, med: median(xs) }));
}

/** Items for the operations brief ({ key, tone, ref, vars }); the view words the values. */
export function formatBrief(posts) {
  const out = [];
  for (const dim of FORMAT_DIMS) {
    const ready = groupsOf(posts, dim).filter((g) => g.n >= MIN).sort((a, b) => b.med - a.med);
    if (ready.length < 2) continue;
    const [best, worst] = [ready[0], ready.at(-1)];
    const rel = relDiff(best.med, worst.med, 1);
    if (!isNum(rel)) continue;
    out.push({ key: rel >= CLEAR ? 'diff' : 'same', tone: rel >= CLEAR ? 'good' : 'info', ref: Math.min(best.n, worst.n) < SOLID, dim: dim.id, metric: dim.metric, vars: { best: best.level, bv: best.med, bn: best.n, worst: worst.level, wv: worst.med, wn: worst.n, pct: Math.round(rel * 100) } });
  }
  // Not recorded yet: comparisons start once formats are filled in.
  const valid = usable(posts);
  const missing = valid.filter((p) => !p.coverOrient && !p.videoOrient).length;
  if (missing >= 3 && missing >= valid.length / 3) out.push({ key: 'missing', tone: 'info', vars: { n: missing, total: valid.length } });
  return out;
}

/**
 * For one post: each format it has, its own number against other posts with the same choice and
 * with other choices ({ dim, metric, level, value, same: {n, med}, other: {n, med} }).
 */
export function formatCompare(post, posts) {
  const rows = [];
  for (const dim of FORMAT_DIMS) {
    const level = dim.of(post);
    if (level == null) continue;
    const value = stage(post)[dim.metric];
    const format = noteFormat(post);
    const groups = groupsOf(posts, dim, post.id, format);
    const same = groups.find((g) => g.level === level) ?? { n: 0, med: null };
    const others = usable(posts, format).filter((p) => p.id !== post.id && dim.of(p) != null && dim.of(p) !== level).map((p) => stage(p)[dim.metric]).filter(isNum);
    rows.push({ dim: dim.id, metric: dim.metric, level, value: isNum(value) ? value : null, same: { n: same.n, med: same.med }, other: { n: others.length, med: others.length ? median(others) : null } });
  }
  return rows;
}
