import { goalType } from './ad-report.js';
import { isValidRecord, noteFormat } from './note-format.js';
import { median, stage } from './stats.js';
import { stageDay, stageFromDates } from './store.js';
import { isValidDate } from '../lib/dates.js';

const num = Number.isFinite;
export const GROUPS = ['organic', 'follow', 'likeFav', 'mixed', 'early', 'check'];
export const comparable = (group) => GROUPS.slice(0, 3).includes(group);
export const growthKeys = ['views', 'growth', 'newFollowers', 'likeFav', 'exposure', 'reachGrowth', 'ctr', 'exit2s', 'retain5s', 'avgWatch', 'completion', 'likes', 'favorites', 'comments', 'shares', 'conversion'];
const ratio = (v, base) => num(v) && base > 0 ? v / base : null;
const change = (a, b) => num(a) && num(b) ? b - a : null;

// A stage on an order denotes its start day. A stage on a capture denotes an exclusive cutoff.
export function windowOf(post) {
  const active = (post.ads ?? []).filter((a) => a.executed !== false);
  const ads = [];
  let early = false;
  for (const ad of active) {
    const label = stageDay(ad.stage);
    const n = ad.start ? stageDay(stageFromDates(post.date, ad.start)) : label;
    if (n == null || (label != null && label !== n) || (ad.start && !isValidDate(ad.start.slice(0, 10))) ||
        (n === 0 && post.time && ad.start?.length >= 16 && ad.start.slice(11, 16) < post.time)) return { group: 'check', ads: [] };
    if (n === 0) early = true;
    if (n < 2) ads.push(ad);
  }
  if (early || post.validity === '광고혼입') return { group: 'early', ads };
  if (!isValidRecord(post) || !isValidDate(post.date)) return { group: 'check', ads };
  if (!ads.length) return { group: 'organic', ads };
  const goals = new Set(ads.map((a) => goalType(a.goal)));
  const [goal] = goals;
  if (goals.has('') || ads.some((a) => a.noteCount > 1 || a.share < 1 && num(a.share))) return { group: 'check', ads };
  return { group: goals.size === 1 && ['follow', 'likeFav'].includes(goal) ? goal : 'mixed', ads };
}

export function growthRow(post) {
  const { group, ads } = windowOf(post);
  const a = stage(post), b = stage(post, 'd2');
  const delta = Object.fromEntries(growthKeys.map((k) => [k, change(a[k], b[k])]));
  delta.growth = ratio(delta.views, a.views);
  delta.reachGrowth = ratio(delta.exposure, a.exposure);
  delta.conversion = change(ratio(a.newFollowers, a.views), ratio(b.newFollowers, b.views));
  delta.likeFav = num(delta.likes) && num(delta.favorites) ? delta.likes + delta.favorites : null;
  const spend = ads.every((ad) => num(ad.spend)) ? ads.reduce((s, ad) => s + ad.spend, 0) : null;
  const hours = ads.map((ad) => ad.start?.slice(11, 16)).filter(Boolean).sort()[0];
  const activeHours = hours && group !== 'early' ? 24 - Number(hours.slice(0, 2)) - Number(hours.slice(3)) / 60 : null;
  return { post, group, a, b, delta, spend, activeHours, paired: num(delta.views) };
}

export function cohort(rows) {
  const values = (key) => rows.map((r) => r.delta[key]).filter(num);
  const stats = Object.fromEntries(growthKeys.map((k) => {
    const vs = values(k);
    return [k, { n: vs.length, median: vs.length >= 2 ? median(vs) : null }];
  }));
  const typical = (vs) => vs.filter(num).length >= 2 ? median(vs) : null;
  return { n: rows.length, stats, d1: typical(rows.map((r) => r.a.views)), spend: typical(rows.map((r) => r.spend)), hours: typical(rows.map((r) => r.activeHours)) };
}

export function growthReport(post, posts) {
  const row = growthRow(post);
  const rows = posts.filter((p) => p.id !== post.id && p.date && p.date < post.date && noteFormat(p) === noteFormat(post)).map(growthRow)
    .filter((r) => r.paired && r.group === row.group && comparable(r.group));
  const ref = cohort(rows);
  const rate = ref.stats.growth.median;
  let trend = 'few';
  if (!row.paired) trend = 'capture';
  else if (!comparable(row.group)) trend = row.group;
  else if (!num(row.delta.growth)) trend = 'zero';
  else if (num(rate)) {
    const fast = row.delta.growth >= rate;
    trend = row.a.views >= ref.d1 ? (fast ? 'sustain' : 'slow') : (fast ? 'recover' : 'lag');
  }
  return { ...row, ref, trend };
}

export function growthSummary(posts) {
  const rows = posts.map(growthRow).filter((r) => r.paired);
  return GROUPS.map((group) => {
    const set = rows.filter((r) => r.group === group);
    return { group, ...(comparable(group) ? cohort(set) : { n: set.length }) };
  }).filter((g) => g.n);
}
