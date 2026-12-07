import { adInWindow } from './ad-report.js';
import { funnelValues } from './funnel.js';
import { METRIC } from './metrics.js';
import { MIN_COMPARE, RELIABLE, isImage, isValidRecord, noteFormat } from './note-format.js';
import { median, ordered, relDiff } from './stats.js';

/*
 * 영상 vs 图文: my two formats side by side, on the metrics both have, at the same stage
 * (D+1 with D+1, D+2 with D+2). Only valid natural records without ads before that stage's cut.
 * A row is compared when both sides have MIN_COMPARE values; under RELIABLE it is "for reference".
 * The video side is limited to videos published since my first 图文 when there are enough of
 * them, so the two sides cover about the same period. An observation, not a cause.
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const COMPARE_KEYS = ['exposure', 'views', 'ctr', 'retain5s', 'avgWatch', 'interactionRate', 'saveRate', 'shareRate', 'followRate'];
const BAND = { saveRate: 0.1, shareRate: 0.1, followRate: 0.1, avgWatch: 0.1 };
const bandOf = (k) => METRIC[k]?.band ?? BAND[k];
const dirOf = (k) => METRIC[k]?.dir ?? 1;

export function formatCompare(posts, which = 'd1') {
  const usable = ordered(posts).filter((p) => isValidRecord(p) && !adInWindow(p, which).any);
  const images = usable.filter(isImage);
  const allImages = posts.filter(isImage).length;
  const firstImage = ordered(posts.filter(isImage))[0]?.date || '';
  const allVideos = usable.filter((p) => noteFormat(p) === 'video');
  const since = firstImage ? allVideos.filter((p) => p.date && p.date >= firstImage) : [];
  const samePeriod = since.length >= MIN_COMPARE;
  const videos = samePeriod ? since : allVideos;

  const side = (list, k) => {
    const vals = list.map((p) => funnelValues(p, which)[k]).filter(isNum);
    return { n: vals.length, med: median(vals) };
  };
  const rows = COMPARE_KEYS.map((key) => {
    const video = side(videos, key);
    const image = side(images, key);
    const ready = video.n >= MIN_COMPARE && image.n >= MIN_COMPARE;
    const rel = ready ? relDiff(image.med, video.med, dirOf(key)) : null;
    const band = bandOf(key);
    const verdict = !isNum(rel) ? null : rel > band ? 'imageBetter' : rel < -band ? 'videoBetter' : 'similar';
    return { key, video, image, ready, rel, verdict, reference: ready && Math.min(video.n, image.n) < RELIABLE };
  });
  const status = !allImages ? 'none' : rows.some((r) => r.ready) ? 'ready' : 'wait';
  return { which, status, rows, imageCount: images.length, videoCount: videos.length, allImages, samePeriod, since: firstImage };
}

/** Bottom line: up to three clear differences (largest first), each with its reference flag. */
export function formatConclusion(result) {
  if (result.status !== 'ready') return [];
  return result.rows
    .filter((r) => r.verdict && r.verdict !== 'similar')
    .sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel))
    .slice(0, 3)
    .map((r) => ({ key: r.verdict, metric: r.key, pct: Math.round(Math.abs(r.rel) * 100), reference: r.reference }));
}

/**
 * Medians of my earlier valid 图文 posts (no ads before that stage's cut) for every metric and
 * per-view rate: the reference column of a 图文 post's stats table. Not ready under MIN_COMPARE.
 */
export function imageMedians(posts, post, which = 'd1') {
  const list = ordered(posts);
  const idx = list.findIndex((p) => p.id === post.id);
  const before = (idx < 0 ? list : list.slice(0, idx)).filter((p) => p.id !== post.id && isImage(p) && isValidRecord(p) && !adInWindow(p, which).any);
  const rows = before.map((p) => funnelValues(p, which)).filter((v) => isNum(v.views));
  const keys = new Set(rows.flatMap((v) => Object.keys(v)));
  const medians = Object.fromEntries([...keys].map((k) => [k, median(rows.map((v) => v[k]).filter(isNum))]));
  const n = rows.length;
  return { n, ready: n >= MIN_COMPARE, reliable: n >= RELIABLE, medians: n >= MIN_COMPARE ? medians : {} };
}
