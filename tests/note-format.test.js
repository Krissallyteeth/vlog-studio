import { afterEach, describe, expect, it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { normalizePost } from '../src/xhs/store.js';
import { buildBaseline, isValid } from '../src/xhs/stats.js';
import { isImage, noteFormat, hasMetric } from '../src/xhs/note-format.js';
import { postFunnel } from '../src/xhs/funnel.js';
import { formatCompare, formatConclusion, imageMedians } from '../src/xhs/format-compare.js';
import { adviceAt } from '../src/xhs/ad-advice.js';
import { funnelHtml } from '../src/views/xhs/funnel.js';
import { mergeInto, toFormat } from '../src/xhs/excel-import.js';
import { postsCsv } from '../src/xhs/excel-export.js';
import { formatCompareHtml } from '../src/views/xhs/format-compare.js';

// Fictional numbers only.
afterEach(() => applyLang('ko'));

const day = (i) => `2026-05-${String(i).padStart(2, '0')}`;
const video = (i, d1 = {}) => normalizePost({ id: `v${i}`, title: `V${i}`, date: day(i), validity: '유효', d1: { exposure: 1000, views: 100, ctr: 0.1, exit2s: 0.3, retain5s: 0.5, interactionRate: 0.05, favorites: 2, shares: 1, newFollowers: 1, ...d1 } });
const image = (i, d1 = {}, extra = {}) => normalizePost({ id: `i${i}`, title: `I${i}`, date: day(i), validity: '유효', format: 'image', d1: { exposure: 800, views: 120, ctr: 0.15, interactionRate: 0.1, favorites: 9, shares: 1, newFollowers: 1, ...d1 }, ...extra });

describe('format field', () => {
  it('older records are videos; 图文 is kept', () => {
    expect(normalizePost({}).format).toBe('video');
    expect(normalizePost({ format: 'image' }).format).toBe('image');
    expect(normalizePost({ format: 'other' }).format).toBe('video');
    expect(noteFormat({})).toBe('video');
  });
  it('图文 leaves the video track; it keeps its own watch metrics, a watch ratio only when present', () => {
    expect(isValid(image(1))).toBe(false);
    expect(isValid(video(1))).toBe(true);
    expect(hasMetric(image(1), 'retain5s')).toBe(true); // the platform plays 图文 as a slideshow
    expect(hasMetric(image(1), 'avgWatch')).toBe(true);
    expect(hasMetric(image(1), 'avgWatchRatio')).toBe(false);
    expect(hasMetric(image(1), 'exit2s')).toBe(false);
    expect(hasMetric(image(1, { exit2s: 0.3 }), 'exit2s')).toBe(true);
    expect(hasMetric(video(1), 'avgWatchRatio')).toBe(true);
  });
  it('survives Excel: re-import keeps it, the app column reads it, CSV writes it', () => {
    expect(mergeInto(image(1), normalizePost({ title: 'x' })).format).toBe('image');
    expect([toFormat('图文'), toFormat('image'), toFormat(''), toFormat('视频')]).toEqual(['image', 'image', 'video', 'video']);
    const csv = postsCsv([image(1), video(2)]).split('\n');
    expect(csv[0].endsWith('형식(앱)')).toBe(true);
    expect(csv[1].endsWith('图文')).toBe(true);
    expect(csv[2].endsWith(',')).toBe(true);
  });
  it('the fixed baseline is built from videos only', () => {
    const posts = [image(1), ...Array.from({ length: 11 }, (_, k) => video(k + 2))];
    const b = buildBaseline(posts);
    expect(b.postIds).not.toContain('i1');
    expect(b.postIds).toHaveLength(11);
    expect(buildBaseline([...Array.from({ length: 10 }, (_, k) => video(k + 1)), image(20)])).toBeNull();
  });
});

describe('图文 funnel', () => {
  const vids = [1, 2, 3].map((i) => video(i));
  const baseline = { version: 1, postIds: vids.map((p) => p.id), medians: { exposure: 1000, views: 100, ctr: 0.1, exit2s: 0.3, retain5s: 0.5, interactionRate: 0.05 } };

  it('waits for two earlier 图文 and never uses the video baseline', () => {
    const post = image(10);
    const f = postFunnel(post, [...vids, image(4), post], baseline);
    expect(f.status).toBe('imageBaseline');
    expect(f.ref.n).toBe(1);
    expect(f.steps.map((s) => s.key)).toEqual(['traffic', 'click', 'opening', 'depth', 'engage', 'follow']);
    expect(f.steps.find((s) => s.key === 'depth').metrics.map((m) => m.key)).toEqual(['avgWatch', 'completion']);
  });

  it('compares with earlier 图文 only, for reference under three', () => {
    const post = image(10, { ctr: 0.05 });
    const f = postFunnel(post, [...vids, image(4), image(5), post], baseline);
    expect(f.ref.ready).toBe(true);
    expect(f.ref.reliable).toBe(false);
    expect(f.ref.medians.ctr).toBe(0.15);
    expect(f.checks.map((c) => c.step)).toEqual(['click']);
    expect(f.checks[0].actions).toEqual(['imgClick']);
    expect(f.steps.every((s) => s.reference)).toBe(true);
  });

  it('later 图文, ads and ad-mixed records are not part of the reference', () => {
    const post = image(10);
    const ad = image(6, {}, { ads: [{ stage: 'D', spend: 30 }] });
    const mixed = image(7, {}, { validity: '광고혼입' });
    const f = postFunnel(post, [image(4), ad, mixed, post, image(12), image(13)], null);
    expect(f.status).toBe('imageBaseline');
    expect(f.ref.n).toBe(1);
  });

  it('judges the 图文 opening and watch time among 图文', () => {
    const post = image(10, { retain5s: 0.2, avgWatch: 8 });
    const prev = [4, 5, 6].map((i) => image(i, { retain5s: 0.5, avgWatch: 15, completion: 0.2 }));
    const f = postFunnel(post, [...prev, post], null);
    expect(f.checks.map((c) => c.step)).toEqual(['opening', 'depth']);
    expect(f.checks.map((c) => c.check)).toEqual(['imgOpening', 'imgDepth']);
    expect(f.steps.find((s) => s.key === 'depth').metrics[0]).toMatchObject({ key: 'avgWatch', base: 15, state: 'weak' });
  });

  it('renders in every language without missing keys', () => {
    const post = image(10, { ctr: 0.05, retain5s: 0.1, avgWatch: 3 });
    const posts = [...[4, 5, 6].map((i) => image(i, { retain5s: 0.5, avgWatch: 15 })), post];
    for (const lang of ['ko', 'en', 'zh']) {
      applyLang(lang);
      const html = funnelHtml(post, posts, null);
      expect(html).not.toMatch(/fn\.|fb\.|nf\./);
    }
  });
});

describe('imageMedians', () => {
  it('uses earlier valid 图文 without ads, ready from two', () => {
    const post = image(10);
    expect(imageMedians([image(4), post], post).ready).toBe(false);
    const r = imageMedians([image(4, { views: 100 }), image(5, { views: 200 }), video(6), post], post);
    expect(r).toMatchObject({ n: 2, ready: true, reliable: false });
    expect(r.medians.views).toBe(150);
    expect(r.medians.saveRate).toBeCloseTo((9 / 100 + 9 / 200) / 2);
  });
});

describe('영상 vs 图文', () => {
  it('nothing to show without 图文', () => {
    expect(formatCompare([video(1), video(2)]).status).toBe('none');
    expect(formatCompareHtml([video(1)])).toBe('');
  });

  it('waits until both sides have two posts', () => {
    expect(formatCompare([video(1), video(2), image(3)]).status).toBe('wait');
  });

  it('compares the shared metrics over the same period', () => {
    const posts = [video(1, { ctr: 0.01 }), video(2, { ctr: 0.01 }), image(3), video(4), video(5), image(6), image(7)];
    const r = formatCompare(posts);
    expect(r.status).toBe('ready');
    expect(r.samePeriod).toBe(true);
    expect(r.videoCount).toBe(2); // videos 4 and 5, published after the first 图文
    const ctr = r.rows.find((x) => x.key === 'ctr');
    expect(ctr.video.med).toBe(0.1);
    expect(ctr.image.med).toBe(0.15);
    expect(ctr.verdict).toBe('imageBetter');
    expect(ctr.reference).toBe(true); // only two videos
    expect(r.rows.map((x) => x.key)).toContain('retain5s');
    expect(r.rows.map((x) => x.key)).not.toContain('completion');
    const c = formatConclusion(r);
    expect(c[0]).toMatchObject({ key: 'imageBetter', metric: 'saveRate' });
  });

  it('falls back to every video when too few were posted since the first 图文', () => {
    const r = formatCompare([video(1), video(2), image(3), image(4)]);
    expect(r.samePeriod).toBe(false);
    expect(r.videoCount).toBe(2);
  });

  it('renders in every language without missing keys', () => {
    const posts = [video(1), video(2), image(3), image(4)];
    for (const lang of ['ko', 'en', 'zh']) {
      applyLang(lang);
      const html = formatCompareHtml(posts, 'd2');
      expect(html).toContain('format-card');
      expect(html).not.toMatch(/nf\.|fn\./);
    }
  });
});

describe('ad advice by format', () => {
  it('a 图文 post is judged only against earlier 图文', () => {
    const vids = [1, 2, 3].map((i) => video(i));
    const post = image(10);
    expect(adviceAt(post, [...vids, post], null, 'd1').reasons[0]).toMatchObject({ key: 'fewPosts', vars: { n: 0 } });
    const imgs = [4, 5, 6].map((i) => image(i));
    expect(adviceAt(post, [...vids, ...imgs, post], null, 'd1').reasons[0].key).not.toBe('fewPosts');
    expect(isImage(post)).toBe(true);
  });
});

describe('图文 view of the dashboard', () => {
  it('measures 图文 against 图文 only: medians from two, best post from three', async () => {
    const { imageOverview } = await import('../src/xhs/image-stats.js');
    const one = imageOverview([video(1), image(2)]);
    expect(one).toMatchObject({ count: 1, usable: 1, ready: false, best: [] });
    expect(one.medians.views).toBeNull();
    expect(one.recent.views).toBe(120);

    const ad = image(9, {}, { ads: [{ stage: 'D', spend: 30 }] });
    const r = imageOverview([video(1, { views: 9999 }), image(2, { views: 100 }), image(3, { views: 300 }), image(4, { views: 200 }), ad]);
    expect(r).toMatchObject({ count: 4, usable: 3, ready: true, reliable: true, trend: null });
    expect(r.medians.views).toBe(200);
    expect(r.best.find((b) => b.key === 'views')).toMatchObject({ value: 300, med: 200, rel: 0.5 });
    expect(r.best.find((b) => b.key === 'views').post.id).toBe('i3');
  });

  it('compares the latest five with all 图文 once there are six', async () => {
    const { imageOverview } = await import('../src/xhs/image-stats.js');
    const posts = [100, 100, 100, 200, 200, 200].map((v, k) => image(k + 1, { views: v }));
    const r = imageOverview(posts);
    expect(r.recentCount).toBe(5);
    expect(r.recent.views).toBe(200);
    expect(r.medians.views).toBe(150);
    expect(r.trend).toBeCloseTo(1 / 3);
  });

  it('the switch filters by format and stays on video without any 图文', async () => {
    const { formatView, inView, formatPickerHtml } = await import('../src/views/xhs/format-view.js');
    const posts = [video(1), image(2)];
    expect(posts.filter(inView('image')).map((p) => p.id)).toEqual(['i2']);
    expect(posts.filter(inView('video')).map((p) => p.id)).toEqual(['v1']);
    expect(posts.filter(inView('all'))).toHaveLength(2);
    expect(formatView([video(1)])).toBe('video');
    expect(formatPickerHtml([video(1)], 'video')).toBe('');
    for (const lang of ['ko', 'en', 'zh']) {
      applyLang(lang);
      const html = formatPickerHtml(posts, 'image');
      expect(html).toContain('data-format-view="all"');
      expect(html).not.toMatch(/nf\./);
    }
  });
});

describe('format hint from screenshots', () => {
  it('2秒退出率 means video; 5秒完播率 without it may be a 图文; nothing read, no hint', async () => {
    const { formatHint } = await import('../src/xhs/note-format.js');
    const ok = (v) => ({ status: 'ok', value: v });
    expect(formatHint({ exit2s: ok(0.3), retain5s: ok(0.5) }, 'image')).toBe('looksVideo');
    expect(formatHint({ exit2s: ok(0.3), retain5s: ok(0.5) }, 'video')).toBeNull();
    expect(formatHint({ retain5s: ok(0.5), ctr: ok(0.1) }, 'video')).toBe('maybeImage');
    expect(formatHint({ retain5s: ok(0.5) }, 'image')).toBeNull();
    expect(formatHint({ ctr: ok(0.1) }, 'video')).toBeNull();
    expect(formatHint(null, 'video')).toBeNull();
  });
});
