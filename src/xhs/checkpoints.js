import { isValidDate } from '../lib/dates.js';

export const checkpointDays = [3, 4, 5, 6, 7, 8, 9];
export const counts = ['views', 'newFollowers', 'likes', 'comments', 'favorites', 'shares', 'danmaku', 'exposure', 'plays60s'];
export const percents = ['ctr', 'exit2s', 'retain5s', 'interactionRate', 'completion'];
export const fields = [...counts, ...percents, 'avgWatch'];
export const timestamp = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) && isValidDate(v.slice(0,10));
export const pointKey = (row) => row.at + '/' + row.kind;

export function normalizePoints(raw) {
  const points = new Map();
  for (const row of Array.isArray(raw) ? raw : []) {
    if (!timestamp(row?.at) || !['live', 'cutoff'].includes(row.kind)) continue;
    const values = {};
    for (const key of fields) {
      const n = row.values?.[key];
      if (!Number.isFinite(n) || n < 0 || (counts.includes(key) && !Number.isSafeInteger(n)) || (percents.includes(key) && n > 100)) continue;
      values[key] = n;
    }
    if (!Object.keys(values).length) continue;
    const since = timestamp(row.cleanSince) && row.cleanSince < row.at ? row.cleanSince : '';
    points.set(pointKey(row), { at: row.at, kind: row.kind, values, cleanSince: since, note: String(row.note ?? '').slice(0,4500) });
  }
  return [...points.values()].sort((a,b) => pointKey(a).localeCompare(pointKey(b)));
}

// Latest value per metric on a calendar day. Live and cutoff readings can be separate.
export function dayValues(post, date) {
  const values = {};
  for (const row of normalizePoints(post.checkpoints)) {
    if (row.at.slice(0,10) === date) Object.assign(values, row.values);
  }
  return values;
}

const utc = (s) => Date.parse(s.slice(0,16) + '+08:00');
export function pointsTrend(post, kind) {
  const series = normalizePoints(post.checkpoints).filter(p => p.kind === kind);
  if (series.length < 2) return null;
  const [a,b] = series.slice(-2);
  const delta = {};
  for (const k of ['views', 'newFollowers']) {
    if (k in a.values && k in b.values) delta[k] = b.values[k] - a.values[k];
  }
  const overlaps = (post.ads ?? []).some(ad => {
    if (ad.executed === false) return false;
    const start = ad.start && utc(ad.start);
    if (Number.isFinite(start) && start >= utc(b.at)) return false;
    const end = ad.end ? utc(ad.end) : start && ad.hours > 0 ? start + ad.hours * 3600000 : NaN;
    return !(Number.isFinite(end) && end <= utc(a.at));
  });
  const clean = b.cleanSince === a.at && !overlaps;
  return { from:a.at, to:b.at, hours:(utc(b.at)-utc(a.at))/3600000, delta, clean };
}
