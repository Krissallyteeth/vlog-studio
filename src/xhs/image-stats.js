import { adInWindow } from './ad-report.js';
import { funnelValues } from './funnel.js';
import { MIN_COMPARE, RELIABLE, isImage, isValidRecord } from './note-format.js';
import { median, ordered, relDiff } from './stats.js';

/*
 * 图文 statistics for the dashboard's 图文 view: my 图文 posts measured against my other 图文 posts,
 * never against the video baseline. Only valid records without ads before that stage's cut count
 * (as in the video track's D+2 view). Under MIN_COMPARE nothing is compared; under RELIABLE no
 * "best post" is named, because with two posts the best is just the larger of two.
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const IMAGE_KEYS = ['views', 'ctr', 'retain5s', 'avgWatch', 'interactionRate', 'saveRate', 'shareRate', 'followRate'];
export const BEST_KEYS = ['views', 'ctr', 'saveRate', 'followRate'];
const RECENT = 5;

export function imageOverview(posts, which = 'd1') {
  const images = ordered(posts.filter(isImage));
  const rows = images.filter((p) => isValidRecord(p) && !adInWindow(p, which).any).map((post) => ({ post, v: funnelValues(post, which) }));
  const med = (list, k) => median(list.map((x) => x.v[k]).filter(isNum));
  const ready = rows.length >= MIN_COMPARE;
  const medians = Object.fromEntries(IMAGE_KEYS.map((k) => [k, ready ? med(rows, k) : null]));
  const recentRows = rows.slice(-RECENT);
  const recent = Object.fromEntries(IMAGE_KEYS.map((k) => [k, med(recentRows, k)]));
  // Latest five against all of them: only when there is something older than the latest five.
  const trend = rows.length > RECENT ? relDiff(recent.views, medians.views, 1) : null;
  const best =
    rows.length >= RELIABLE
      ? BEST_KEYS.map((key) => {
          const top = rows.filter((x) => isNum(x.v[key])).sort((a, b) => b.v[key] - a.v[key])[0];
          return top ? { key, post: top.post, value: top.v[key], med: medians[key], rel: relDiff(top.v[key], medians[key], 1) } : null;
        }).filter(Boolean)
      : [];
  return { which, count: images.length, usable: rows.length, ready, reliable: rows.length >= RELIABLE, recentCount: recentRows.length, recent, medians, trend, best };
}
