import { addDays, isValidDate } from '../lib/dates.js';
import { followerRecords, writeFollowerRecord } from './db.js';
import { ordered } from './stats.js';
import { notifyChanged } from './store.js';

const valid = row => isValidDate(row.date) && Number.isSafeInteger(row.count) && row.count >= 0;

export async function listFollowers() {
  return (await followerRecords()).map(({ key, value, updatedAt }) => ({
    date: key.slice('follower:'.length), count: value?.count, updatedAt,
    ...(Number.isSafeInteger(value?.observedCount) && value.observedCount >= 0 ? { observedCount:value.observedCount } : {}),
  })).filter(valid);
}

export async function changeFollower(previous, next) {
  if ((!previous && !next) || (previous && (!valid(previous) || !Number.isFinite(previous.updatedAt))) ||
      (next && !valid(next))) throw new Error('Invalid follower record');
  await writeFollowerRecord(previous, next);
  notifyChanged();
}

export function followerHistory(posts, manual) {
  const rows = ordered(posts).map(post => ({ date: post.date, count: post.followers, post })).filter(valid);
  // Keep both sources in the ledger. For a single daily point prefer an explicit entry.
  rows.push(...manual.filter(valid));
  rows.sort((a,b) => a.date.localeCompare(b.date));
  const daily = [...new Map(rows.map(row => [row.date, row])).values()];
  const milestones = [];
  let peak = 0;
  for (const row of daily) {
    // A higher observation alone cannot tell us the day a threshold was crossed.
    if (!row.post && row.count > peak && row.count % 1000 === 0) {
      const prev = milestones.at(-1);
      const days = prev ? (Date.parse(row.date) - Date.parse(prev.date)) / 86400000 : null;
      milestones.push({ ...row, days });
    }
    peak = Math.max(peak, row.count);
  }
  return { rows, daily, milestones };
}

export function recentFollowers(daily, days) {
  if (!daily.length || !days) return daily;
  const from = addDays(daily.at(-1).date, 1 - days);
  return daily.filter(row => row.date >= from);
}

// Only measured days can be anchors. Keep the derived values out of post
// edits, milestones, exports and subsequent estimates.
const measured = row => row.observedCount ?? row.count;
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
export function followerLookup(daily) {
  return post => {
    const date = post?.date;
    if (post?.followers != null || !isValidDate(date)) return null;
    const i = daily.findIndex(r => r.date >= date);
    const right = daily[i];
    if (right?.date === date) return { count: measured(right), method: 'sameDay', date };
    const index = i < 0 ? daily.length - 1 : i - 1;
    const left = daily[index];
    if (!left) return null;
    const gap = daysBetween(left.date, date);
    const estimate = (count, method, from, to) => {
      const n = Math.round(count);
      return Number.isSafeInteger(n) && n >= 0 ? { count:n, method, from, to, date, estimated:true } : null;
    };
    if (right) {
      const ratio = gap / daysBetween(left.date, right.date);
      return estimate(measured(left) + ratio * (measured(right) - measured(left)), 'between', left.date, right.date);
    }
    // A dated estimate supplied with a post has priority over extrapolation
    // until another measurement arrives. Never apply it to a moved post.
    const saved = post.extra?.followersEstimate;
    if (saved?.estimated === true && Number.isSafeInteger(saved.value) &&
        saved.at === date + 'T' + post.time && saved.baselineAt?.slice?.(0,10) === left.date &&
        measured(left) === saved.baseline) {
      return estimate(saved.value, 'saved', left.date, date);
    }
    const prev = daily[index - 1];
    if (!prev || gap > 7) return null;
    const span = daysBetween(prev.date, left.date);
    if (span > 30) return null;
    const last = measured(left);
    const rate = (last - measured(prev)) / span;
    return estimate(last + rate * gap, 'trend', prev.date, left.date);
  };
}

export function withFollowerEstimates(posts, history) {
  const lookup = followerLookup(history.daily);
  const estimates = ordered(posts).flatMap(post => {
    const row = lookup(post);
    return row?.estimated ? [{ ...row, post }] : [];
  });
  const sorted = list => list.sort((a,b) => a.date.localeCompare(b.date));
  const daily = sorted([...history.daily, ...new Map(estimates.map(row => [row.date, row])).values()]);
  return { ...history, rows: sorted([...history.rows, ...estimates]), daily };
}
