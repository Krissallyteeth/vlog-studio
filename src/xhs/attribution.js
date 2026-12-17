import { addDays } from '../lib/dates.js';
import { timestamp, normalizePoints } from './checkpoints.js';
import { stageDay, stageFromDates } from './store.js';

const count = n => Number.isSafeInteger(n) && n >= 0;
const time = at => timestamp(at) ? Date.parse(at + '+08:00') : NaN;
const shared = a => a.noteCount > 1 || a.share < 1 && a.share != null || a.allocation === 'equal';
const waiting = a => a.pending || a.status === 'running' || a.needsReview;

// Never use account growth, a promised result, or a like/read goal as paid followers.
export function paidFollowers(ad) {
  if (waiting(ad)) return null;
  const n = ad.order?.follows ?? ad.actualFollowers ?? (/关注|粉丝|涨粉/.test(ad.goal) ? ad.goalResult : null);
  return count(n) ? n : null;
}

function orders(post) {
  const seen = new Set();
  return (post.ads ?? []).filter(a => {
    if (a.executed === false) return false;
    const id = a.groupKey || a.orderNo || a.id;
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function stageCut(post, which) {
  const meta = post[which + 'Meta'];
  if (meta?.snapshotAt && !meta.snapshotDerived) return meta.snapshotAt;
  return addDays(post.date, which === 'd2' ? 2 : 1) + 'T00:00';
}

// Start at the beginning of the recorded day only for inclusion, never to infer an end.
function interval(post, a) {
  const day = stageDay(a.stage);
  const start = time(a.start || (day == null ? '' : addDays(post.date,day) + 'T00:00'));
  const end = a.end ? time(a.end) : a.start && a.hours > 0 ? start + a.hours * 3600000 : NaN;
  return {start,end};
}

function splitAt(post, at, total, ads) {
  const cut = time(at);
  const relevant = [];
  const published = time(post.date + 'T00:00');
  let reason = !Number.isFinite(published) || !Number.isFinite(cut) || cut < published ? 'timing' : '';
  for (const ad of ads) {
    const { start, end } = interval(post, ad);
    if (start >= cut) continue;
    relevant.push(ad);
    if (!Number.isFinite(start) || start < published) reason ||= 'timing';
    else if (shared(ad)) reason ||= 'shared';
    else if (waiting(ad)) reason ||= 'pending';
    else if (!Number.isFinite(end) || end <= start) reason ||= 'timing';
    else if (end > cut) reason ||= 'later';
  }
  const complete = get => !reason && relevant.length && relevant.every(a => count(get(a)))
    ? relevant.reduce((n,a) => n + get(a),0) : null;
  const reads = complete(a => a.order?.reads);
  const paid = complete(paidFollowers);
  if (!reason && !relevant.length) reason = post.validity === '광고혼입' ? 'timing' : 'before';
  if (!reason && paid == null) reason = 'pending';
  if (!reason && (!count(total) || paid > total)) reason = 'conflict';
  return { at, stage:stageFromDates(post.date,at), total, paid, reads, reason,
    natural:reason ? null : total - paid, ads:relevant };
}

export function stageSplit(post, which) {
  return splitAt(post,stageCut(post,which),post[which]?.newFollowers,orders(post));
}

// Rebuild against each cumulative measurement, including historical checkpoints.
// Keep all-order totals distinct from the amount attributable by each cutoff.
export function followerReport(post) {
  const ads = orders(post);
  if (!ads.length) return null;
  const rows = ['d1','d2'].filter(k => count(post[k]?.newFollowers))
    .map(k => splitAt(post,stageCut(post,k),post[k].newFollowers,ads));
  for (const point of normalizePoints(post.checkpoints)) {
    if (count(point.values.newFollowers)) rows.push(splitAt(post,point.at,point.values.newFollowers,ads));
  }
  rows.sort((a,b) => a.at.localeCompare(b.at));
  const single = ads.filter(a => !shared(a) && paidFollowers(a) != null);
  const priced = single.filter(a => Number.isFinite(a.spend) && a.spend >= 0 && /关注|粉丝|涨粉/.test(a.goal));
  const sum = list => list.reduce((n,a) => n + paidFollowers(a),0);
  const fans = sum(priced);
  return {
    rows, latest:rows.at(-1), reported:single.length ? sum(single) : null,
    shared:ads.some(shared), incomplete:ads.some(a => !shared(a) && paidFollowers(a) == null),
    cpf:fans > 0 ? priced.reduce((n,a) => n + a.spend,0) / fans : null,
  };
}
