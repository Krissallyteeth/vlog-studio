import { describe, expect, it } from 'vitest';
import { normalizePost } from '../src/xhs/store.js';
import { pickFormat } from '../src/views/xhs/stage-notes.js';
import { learnFactors } from '../src/xhs/learning.js';

// Synthetic posts (made-up numbers).
describe('video and cover format', () => {
  it('keeps known values only; a cover layout only for a portrait cover', () => {
    expect(normalizePost({ videoOrient: 'portrait', coverOrient: 'portrait', coverGrid: 3 })).toMatchObject({ videoOrient: 'portrait', coverOrient: 'portrait', coverGrid: 3 });
    expect(normalizePost({ coverOrient: 'landscape', coverGrid: 3 })).toMatchObject({ coverOrient: 'landscape', coverGrid: null });
    expect(normalizePost({ videoOrient: 'square', coverGrid: 9 })).toMatchObject({ videoOrient: '', coverOrient: '', coverGrid: null });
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
