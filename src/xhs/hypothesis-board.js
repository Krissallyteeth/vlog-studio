import { adInWindow } from './ad-report.js';
import { ordered, median, isValid } from './stats.js';

export const rules = ['manual','quality','reach','wide','tall'];
export const statuses = ['auto','waiting','testing','support','oppose','paused'];
export const identity = text => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ').replace(/[.。!?]+$/u,'').trim();

// D+1 is a single comparable snapshot per video. Later snapshots belong in notes.
const numeric = v => Number.isFinite(v) && v >= 0;
const views = c => Number.isSafeInteger(c?.views) && c.views >= 0 ? c.views : null;
function measures(c, duration) {
  const n = views(c);
  const watch = numeric(c?.avgWatch) && !(duration > 0 && c.avgWatch > duration) ? c.avgWatch : null;
  return {
    watch: n && watch != null ? watch : null,
    interaction: n && numeric(c?.interactionRate) ? c.interactionRate : null,
    save: n && numeric(c?.favs) && c.favs <= n ? c.favs / n : null,
    views:n,
  };
}

function compare(post, rule) {
  const channels = post.d1Meta?.channels;
  const home = measures(channels?.home, post.d1?.duration);
  const video = measures(channels?.videoRec, post.d1?.duration);
  if (rule === 'tall') {
    if (!['portrait','landscape'].includes(post.videoOrient) || video.views == null) return null;
    return { post, home, video };
  }
  if (rule === 'wide' && post.videoOrient !== 'landscape') return null;
  const keys = rule === 'quality' ? ['watch','interaction','save'] : [rule === 'wide' ? 'interaction' : 'views'];
  const pairs = keys.filter(k => home[k] != null && video[k] != null);
  if (pairs.length < (rule === 'quality' ? 2 : 1)) return null;
  const votes = pairs.map(k => Math.sign(home[k] - video[k]) * (rule === 'reach' ? -1 : 1));
  const sign = votes.filter(x => x > 0).length >= (rule === 'quality' ? 2 : 1) ? 1
    : votes.filter(x => x < 0).length >= (rule === 'quality' ? 2 : 1) ? -1 : 0;
  return { post, home, video, sign, keys };
}

export function assess(row, videos) {
  const { rule, scope, topic, status } = row;
  const automated = rules.includes(rule) && rule !== 'manual';
  const candidates = automated ? videos.filter(p => {
    const types = [p.contentType, ...(p.subTypes || [])];
    return (!scope || types.includes(scope)) && (!topic || types.includes(topic));
  }) : [];
  const samples = candidates.map(p => compare(p,rule)).filter(Boolean);
  const n = samples.length;
  const positive = samples.filter(x => x.sign > 0).length;
  const negative = samples.filter(x => x.sign < 0).length;
  let calculated = n || row.evidence || row.logs?.length || row.sources?.some(s => s.evidence) ? 'testing' : 'waiting';
  let groups;
  if (rule === 'tall') {
    groups = ['portrait','landscape'].map(orientation => {
      const list = samples.filter(x => x.post.videoOrient === orientation);
      return { orientation, count:list.length, median:median(list.map(x => x.video.views)) };
    });
    const [a,b] = groups;
    if (Math.min(a.count,b.count) >= 3 && a.median !== b.median) calculated = a.median > b.median ? 'support' : 'oppose';
  } else if (n >= 3) {
    if (positive * 3 >= n * 2) calculated = 'support';
    if (negative * 3 >= n * 2) calculated = 'oppose';
  }
  const override = statuses.includes(status) && status !== 'auto';
  return { automated, samples, groups, positive, negative, calculated, override,
    state: override ? status : calculated, skipped:candidates.length - n };
}

// Group identical tagged notes without changing the source. Independent legacy
// manual records stay separately editable even if their titles happen to match.
export function buildBoard(entries, posts) {
  const videos = ordered([...new Map(posts.filter(p => isValid(p) && !adInWindow(p,'d1').any).map(p => [p.id,p])).values()]).reverse();
  const groups = new Map();
  const cards = [];
  for (const entry of entries.filter(e => e.key)) {
    const card = { ...entry, sources:[] };
    cards.push(card);
    if (!groups.has(identity(entry.text))) groups.set(identity(entry.text),card);
  }
  for (const entry of entries.filter(e => !e.key)) {
    const id = identity(entry.text);
    if (!groups.has(id)) {
      const card = { ...entry, rule:'manual', status:'auto', evidence:'', sources:[] };
      groups.set(id,card);
      cards.push(card);
    }
    groups.get(id).sources.push(entry);
  }
  return cards.map(card => {
    const latest = [card.date, ...card.sources.map(s => s.date), ...(card.logs || []).map(s => s.date)].sort().at(-1);
    return { ...card, latest, ...assess(card,videos) };
  }).sort((a,b) => String(b.latest).localeCompare(String(a.latest)) || b.order - a.order);
}
