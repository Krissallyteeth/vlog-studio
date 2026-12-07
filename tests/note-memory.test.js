import { describe, expect, it } from 'vitest';
import { normalizePost } from '../src/xhs/store.js';
import { noteMemory, readNote } from '../src/xhs/stage-notes.js';

// Synthetic posts and notes (made-up numbers).
const P = (i, views, note = '', extra = {}) => normalizePost({ id: `p${i}`, title: `post ${i}`, date: `2026-10-${String(i + 1).padStart(2, '0')}`, validity: '유효', d1: { views }, stageNotes: note ? { d1: note } : {}, ...extra });

describe('특이사항 기억', () => {
  it('reads an account suspension and traffic-source notes', () => {
    expect(readNote('계정 정지 영향이 있었던 것 같음')).toContain('restricted');
    expect(readNote('视频推荐이 없었다')).toContain('channel');
  });

  it('remembers the first note of a topic, then compares with posts that noted it', () => {
    expect(noteMemory(P(0, 100, '심사에 걸림'), 'd1', [P(1, 300)])[0]).toMatchObject({ topic: 'restricted', key: 'first', count: 0 });
    const posts = [P(0, 100, '限流了'), P(1, 120, '', { stageNotes: { d2: '심사 때문에 늦게 뜸' } }), P(2, 300), P(3, 320), P(4, 90, '심사 경고')];
    const m = noteMemory(posts[4], 'd1', posts)[0];
    expect(m).toMatchObject({ topic: 'restricted', key: 'worse', count: 2, with: { n: 2, med: 110 }, without: { n: 2, med: 310 }, ref: true, value: 90 });
    expect(m.notes.map((x) => x.id)).toEqual(['p1', 'p0']);
  });

  it('keeps 图文 and video apart and leaves ad-mixed posts out of the numbers', () => {
    const posts = [P(0, 100, '限流'), P(1, 100, '限流', { format: 'image' }), P(2, 300), P(3, 50, '限流', { validity: '광고혼입' }), P(4, 90, '限流')];
    const m = noteMemory(posts[4], 'd1', posts)[0];
    expect(m).toMatchObject({ count: 2, key: 'few', with: { n: 1 } });
  });
});
