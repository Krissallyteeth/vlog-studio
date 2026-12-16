import { isValidDate } from '../lib/dates.js';

// Each date is an independent reading of the platform's top five, never a daily increment.
export const searchLimit = 5;
export function searchReading(date, rows) {
  if (!isValidDate(date)) return { error:'dateError' };
  const terms = [];
  const seen = new Set();
  for (const row of rows) {
    const term = typeof row?.term === 'string' ? row.term.trim() : '';
    const count = row?.count;
    if (!term && count == null) continue;
    if (!term || !Number.isSafeInteger(count) || count < 0 || terms.length >= searchLimit) return { error:'pairError' };
    if (seen.has(term)) return { error:'repeat' };
    seen.add(term);
    terms.push({term,count});
  }
  if (!terms.length) return { error:'pairError' };
  terms.sort((a,b) => b.count - a.count);
  return {date,terms};
}

export function normalizeSearchTraffic(raw) {
  const byDate = new Map();
  for (const row of Array.isArray(raw) ? raw : []) {
    if (!Array.isArray(row?.terms)) continue;
    const reading = searchReading(row.date,row.terms);
    if (!reading.error) byDate.set(reading.date,reading);
  }
  return [...byDate.values()].sort((a,b) => b.date.localeCompare(a.date));
}
