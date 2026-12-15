import { addDays, isValidDate } from '../lib/dates.js';
import { followerRecords, writeFollowerRecord } from './db.js';
import { ordered } from './stats.js';
import { notifyChanged } from './store.js';

const valid = row => isValidDate(row.date) && Number.isSafeInteger(row.count) && row.count >= 0;

export async function listFollowers() {
  return (await followerRecords()).map(({ key, value, updatedAt }) => ({
    date: key.slice('follower:'.length), count: value?.count, updatedAt,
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
