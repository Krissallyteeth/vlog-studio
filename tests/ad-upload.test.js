import { afterEach, describe, expect, it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { normalizePost } from '../src/xhs/store.js';
import { orderAds, placeOrder } from '../src/xhs/ad-orders.js';
import { decision } from '../src/xhs/decisions.js';
import { adUploadHtml } from '../src/views/xhs/ad-upload.js';
import { decisionHtml } from '../src/views/xhs/decisions.js';
import { formatPickerHtml } from '../src/views/xhs/format-view.js';

afterEach(() => applyLang('ko'));
const post = (id, day) => normalizePost({ id, date: '2025-06-' + day, validity: '유효', d1: { views: 120 } });
function report(p, orderNo, day, follows, fields = {}) {
  const values = { startedAt: '2025-06-' + day + 'T10:00', spend: 40, goal: '关注', follows, orderNo, status: 'done', ...fields };
  placeOrder([p], orderAds({ posts: [p], postIds: [p.id], values }));
}
const now = Date.parse('2025-06-12T11:00:00+08:00');
function assess(p, settings = {}, history = null) {
  const past = history ?? ['01', '03', '05'].map((day, i) => {
    const earlier = post('prior' + i, day);
    report(earlier, 'ref' + i, '0' + (2 + 2*i), 8);
    return earlier;
  });
  return decision(p, [...past, p], null, { now, settings });
}

describe('post ad report upload', () => {
  it('labels the format switch by language and preserves the image filter', () => {
    const posts = [{ format: 'image' }, { format: 'video' }];
    applyLang('ko');
    const html = formatPickerHtml(posts, 'image');
    expect(html).toContain('사진·글');
    expect(html).not.toContain('图文');
    expect(html).toContain('aria-selected="true" data-format-view="image"');
    applyLang('zh');
    expect(formatPickerHtml(posts, 'image')).toContain('图文');
  });

  it('keeps both orders on the same day, evaluates the latest and offers the next report', () => {
    applyLang('ko');
    const p = post('example', '10');
    report(p, 'one', '11', 10);
    expect(adUploadHtml(assess(p))).toContain('2차 광고 결과 올리기');
    report(p, 'two', '11', 20, { startedAt: '2025-06-11T16:00' });
    const d = assess(p);
    expect(d).toMatchObject({ action: 'more', amount: 40 });
    expect(d.performance[1]).toMatchObject({ cost: 2, change: -0.5, status: 'good' });
    const html = decisionHtml(d, false, true);
    expect(html).toContain('2차 광고 결과');
    expect(html).toContain('3차 광고 집행 의견');
    expect(adUploadHtml(d)).toContain('3차 광고 결과 올리기');
    expect(assess(p, { repeat: 1 })).toMatchObject({ action: 'stop', amount: 0, reason: 'limit' });
    expect(assess(p, {}, [])).toMatchObject({ action: 'hold', reason: 'few' });
    report(p, 'two', '11', 2, { startedAt: '2025-06-11T16:00' });
    expect(p.ads).toHaveLength(2);
    expect(assess(p)).toMatchObject({ action: 'stop', reason: 'expensive' });
  });

  it.each([{ status: 'running' }, { status: '', duration: 6 }])('waits for a final report (%j)', (fields) => {
    applyLang('ko');
    const p = post('example', '10');
    report(p, 'one', '11', 15);
    report(p, 'two', '12', 20, fields);
    const d = assess(p);
    expect(d).toMatchObject({ action: 'wait', reason: 'ongoing', amount: 0 });
    expect(d.performance[1]).toMatchObject({ status: 'wait', cost: null, change: null });
    expect(adUploadHtml(d)).not.toContain('3차');
  });

  it('does not use first-to-second cost changes to project a third order', () => {
    const history = ['01','04'].map((day, i) => {
      const earlier = post('prior' + i, day);
      report(earlier, 'a' + i, '0' + (2 + 3*i), 20);
      report(earlier, 'b' + i, '0' + (3 + 3*i), 5);
      return earlier;
    });
    const p = post('example', '10');
    report(p, 'one', '11', 15);
    report(p, 'two', '12', 20);
    const d = assess(p, {}, history);
    expect(d.action).toBe('more');
    expect(d.renewal).toMatchObject({ from: 2, to: 3, n: 0, forecast: 2 });
    for (const [i, earlier] of history.entries()) report(earlier, 'c' + i, '0' + (4 + 3*i), 2);
    const adjusted = assess(p, {}, history);
    expect(adjusted.renewal).toMatchObject({ from: 2, to: 3, n: 2, forecast: 5 });
    expect(decisionHtml(adjusted, false, true)).not.toContain('{cost}');
  });
});
