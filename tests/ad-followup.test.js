import { describe, expect, it } from 'vitest';
import { normalizePost } from '../src/xhs/store.js';
import { followUpAd } from '../src/xhs/ad-advice.js';

// Synthetic posts and orders (made-up numbers).
const ad = (day, spend, follows, extra = {}) => ({ id: `a${day}${spend}${follows}`, executed: true, goal: '关注', stage: 'D+1', start: `2026-10-${day}T12:00`, spend, order: { follows }, ...extra });
const post = (i, ads) => normalizePost({ id: `p${i}`, date: `2026-10-${String(i).padStart(2, '0')}`, validity: '유효', d1: { views: 300 }, ads });
const history = [post(1, [ad('02', 30, 10)]), post(3, [ad('04', 30, 8)]), post(5, [ad('06', 30, 10)])]; // usual ≈ 3.2元

describe('another follower ad on the same post', () => {
  it('says run it, how much, and the followers to expect, when the price was clearly low', () => {
    const p = post(10, [ad('11', 30, 22, { credit: 30 })]);
    const f = followUpAd(p, [...history, p], { today: '2026-10-12' });
    expect(f).toMatchObject({ verdict: 'more', amount: 60, credit: 30, cost: 1.36, ratio: null });
    expect(f.range).toEqual([18, 44]);
  });

  it('says stop when the price was about my usual, or nothing came', () => {
    const p = post(10, [ad('11', 30, 10)]);
    expect(followUpAd(p, [...history, p], { today: '2026-10-12' })).toMatchObject({ verdict: 'stop', reason: 'price' });
    const z = post(10, [ad('11', 30, 0)]);
    expect(followUpAd(z, [...history, z], { today: '2026-10-12' })).toMatchObject({ verdict: 'stop', reason: 'zero' });
  });

  it('waits for the order result, and stays out after a week', () => {
    const p = post(10, [ad('11', 30, null)]);
    expect(followUpAd(p, [...history, p], { today: '2026-10-12' })).toMatchObject({ verdict: 'wait' });
    const q = post(10, [ad('11', 30, 22)]);
    expect(followUpAd(q, [...history, q], { today: '2026-10-20' })).toMatchObject({ verdict: 'late' });
  });

  it('applies how much dearer my second ads on other posts were', () => {
    const twice = [post(1, [ad('02', 30, 10), ad('03', 30, 5)]), post(3, [ad('04', 30, 8), ad('05', 30, 4)]), post(5, [ad('06', 30, 10)])];
    const p = post(10, [ad('11', 30, 22)]);
    const f = followUpAd(p, [...twice, p], { today: '2026-10-12' });
    expect(f).toMatchObject({ ratio: 2, ratioN: 2, expect: 2.73 });
  });
});

describe('platform peer comparison read wrong', () => {
  it('puts a rate read without "%" back, drops a value far from the post, blanks a contradicting rank', () => {
    const p = normalizePost({ d1: { ctr: 0.206, retain5s: 0.6 }, d1Meta: { peer: { ctr: { value: 21, median: 0.02, beat: 0.085 }, retain5s: { value: 0.021, median: 0.5, beat: 0.75 }, avgWatch: { value: 45.6, median: 37.6, beat: 0.58 } } } });
    expect(p.d1Meta.peer.ctr).toEqual({ value: 0.21, median: null, beat: null });
    expect(p.d1Meta.peer.retain5s).toBeUndefined();
    expect(p.d1Meta.peer.avgWatch).toEqual({ value: 45.6, median: 37.6, beat: 0.58 });
  });
});

describe("today's ad tasks", () => {
  it('lists the follow-up answer while the ad is recent, not a week later', async () => {
    const { todayAds } = await import('../src/views/xhs/today.js');
    const p = post(10, [ad('11', 30, 22)]);
    const rows = todayAds([...history, p], null, null, '2026-10-12');
    expect(rows.find((r) => r.post.id === 'p10')?.followUp).toMatchObject({ verdict: 'more', amount: 60 });
    expect(todayAds([...history, p], null, null, '2026-10-16').some((r) => r.post.id === 'p10')).toBe(false);
  });
});
