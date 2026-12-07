import { describe, expect, it } from 'vitest';
import { normalizePost } from '../src/xhs/store.js';
import { pickFormat } from '../src/views/xhs/stage-notes.js';
import { learnFactors } from '../src/xhs/learning.js';
import { formatBrief, formatCompare } from '../src/xhs/format-insights.js';
import { opsBrief } from '../src/xhs/insights.js';
import { expsFor } from '../src/xhs/note-format.js';

// Synthetic posts (made-up numbers).
describe('video and cover format', () => {
  it('keeps known values only; a cover layout only for a portrait cover', () => {
    expect(normalizePost({ videoOrient: 'portrait', coverOrient: 'portrait', coverGrid: 3 })).toMatchObject({ videoOrient: 'portrait', coverOrient: 'portrait', coverGrid: 3 });
    expect(normalizePost({ coverOrient: 'landscape', coverGrid: 3 })).toMatchObject({ coverOrient: 'landscape', coverGrid: null });
    expect(normalizePost({ videoOrient: 'square', coverGrid: 9 })).toMatchObject({ videoOrient: '', coverOrient: '', coverGrid: null });
    // A 图文 note keeps its cover format but has no video orientation.
    expect(normalizePost({ format: 'image', videoOrient: 'portrait', coverOrient: 'portrait', coverGrid: 2 })).toMatchObject({ videoOrient: '', coverOrient: 'portrait', coverGrid: 2 });
  });

  it('a button pressed again clears it; leaving portrait clears the layout', () => {
    let f = { videoOrient: '', coverOrient: '', coverGrid: null };
    f = pickFormat(f, 'coverOrient', 'portrait');
    f = pickFormat(f, 'coverGrid', '3');
    expect(f).toMatchObject({ coverOrient: 'portrait', coverGrid: 3 });
    f = pickFormat(f, 'coverGrid', '3');
    expect(f.coverGrid).toBe(null);
    f = pickFormat(pickFormat(f, 'coverGrid', '2'), 'coverOrient', 'landscape');
    expect(f).toMatchObject({ coverOrient: 'landscape', coverGrid: null });
  });

  it('is compared among the factors once each side has enough posts', () => {
    const posts = Array.from({ length: 8 }, (_, i) => normalizePost({ id: `p${i}`, date: `2026-10-${String(i + 1).padStart(2, '0')}`, validity: '유효', videoOrient: i < 4 ? 'portrait' : 'landscape', d1: { views: i < 4 ? 500 : 200, exposure: 3000, newFollowers: 3 } }));
    const r = learnFactors(posts).results.find((x) => x.factor === 'videoOrient' && x.outcome === 'views');
    expect(r?.best.level).toBe('portrait');
  });
});

describe('format insights', () => {
  const P = (i, coverOrient, coverGrid, ctr, extra = {}) => normalizePost({ id: `p${i}`, date: `2026-10-${String(i + 1).padStart(2, '0')}`, validity: '유효', coverOrient, coverGrid, d1: { views: 300, exposure: 3000, ctr }, ...extra });

  it('compares cover layouts on the cover click rate; a reference under 3 posts', () => {
    const posts = [P(0, 'portrait', 3, 0.12), P(1, 'portrait', 3, 0.11), P(2, 'portrait', 1, 0.08), P(3, 'portrait', 1, 0.07)];
    const grid = formatBrief(posts).find((x) => x.dim === 'coverGrid');
    expect(grid).toMatchObject({ key: 'diff', metric: 'ctr', ref: true, vars: { best: 3, worst: 1, bn: 2, wn: 2 } });
    // It reaches the operations brief.
    expect(opsBrief(posts, null).some((x) => x.key === 'fmt.diff' && x.dim === 'coverGrid')).toBe(true);
  });

  it('leaves out ad-mixed posts and blanks, and asks for formats when most are missing', () => {
    const posts = [P(0, 'portrait', 3, 0.12), P(1, 'portrait', 3, 0.11), P(2, 'portrait', 1, 0.08, { validity: '광고혼입' }), P(3, '', null, 0.07), P(4, '', null, 0.09), P(5, '', null, 0.1)];
    const items = formatBrief(posts);
    expect(items.some((x) => x.dim === 'coverGrid')).toBe(false); // only one layout left with 2+ posts
    expect(items.find((x) => x.key === 'missing')?.vars).toMatchObject({ n: 3, total: 5 });
  });

  it('puts one post against the same and other choices', () => {
    const posts = [P(0, 'portrait', 3, 0.12), P(1, 'portrait', 3, 0.1), P(2, 'portrait', 1, 0.08), P(3, 'landscape', null, 0.06)];
    const rows = formatCompare(posts[0], posts);
    const grid = rows.find((r) => r.dim === 'coverGrid');
    expect(grid).toMatchObject({ level: 3, value: 0.12, same: { n: 1, med: 0.1 }, other: { n: 1, med: 0.08 } });
    expect(rows.find((r) => r.dim === 'coverOrient')).toMatchObject({ level: 'portrait', same: { n: 2 }, other: { n: 1, med: 0.06 } });
  });
});

describe('图文 against 图文 only', () => {
  const vid = (i, ctr) => normalizePost({ id: `v${i}`, date: `2026-10-${String(i + 1).padStart(2, '0')}`, validity: '유효', format: 'video', coverOrient: 'portrait', coverGrid: 1, d1: { views: 300, exposure: 3000, ctr } });
  const img = (i, ctr) => normalizePost({ id: `i${i}`, date: `2026-11-${String(i + 1).padStart(2, '0')}`, validity: '유효', format: 'image', coverOrient: 'portrait', coverGrid: 1, d1: { views: 300, exposure: 3000, ctr } });

  it('compares a 图文 cover with other 图文, never with videos', () => {
    const posts = [vid(0, 0.12), vid(1, 0.13), img(0, 0.08), img(1, 0.06), img(2, 0.07)];
    expect(formatCompare(posts[4], posts).find((r) => r.dim === 'coverOrient')).toMatchObject({ same: { n: 2, med: 0.07 } });
    expect(formatCompare(posts[0], posts).find((r) => r.dim === 'coverOrient')).toMatchObject({ same: { n: 1, med: 0.13 } });
  });

  it('leaves the video-only experiment items out for a 图文', () => {
    const exps = [{ id: 'face', metrics: ['ctr'] }, { id: 'intro', metrics: ['exit2s', 'retain5s'] }, { id: 'x', metrics: ['completion'] }];
    expect(expsFor(exps, true).map((e) => e.id)).toEqual(['face']);
    expect(expsFor(exps, false)).toHaveLength(3);
  });
});
