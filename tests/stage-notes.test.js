import { afterEach, describe, expect, it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { coverItems, hoursLive, noteAdvice, readNote } from '../src/xhs/stage-notes.js';
import { DEFAULT_EXPERIMENTS, normalizePost } from '../src/xhs/store.js';
import { noteAdviceHtml } from '../src/views/xhs/stage-notes.js';

// Fictional numbers only.
afterEach(() => applyLang('ko'));

let n = 0;
const post = (ctr, face, extra = {}) =>
  normalizePost({ id: `p${++n}`, date: `2026-02-${String(n).padStart(2, '0')}`, time: '19:00', validity: '유효', d1: { views: 100, ctr, retain5s: 0.5, exit2s: 0.3, comments: 3, shares: 2, interactionRate: 0.08 }, experiments: face ? { face } : {}, ...extra });
const ex = DEFAULT_EXPERIMENTS;
const keys = (p, list) => noteAdvice(p, 'd1', list, { experiments: ex }).items.map((x) => x.key);

describe('readNote', () => {
  it('finds topics in Korean, Chinese and English', () => {
    expect(readNote('올리고 2시간 뒤 표지 바꿈')).toEqual(['coverChange']);
    expect(readNote('换了封面，还投了薯条')).toEqual(['coverChange', 'ad']);
    expect(readNote('posted late, sponsored')).toEqual(['sponsor', 'timing']);
    expect(readNote('광고주 제공 제품')).toEqual(['sponsor']); // 광고주 is a sponsor, not an ad
    expect(readNote('')).toEqual([]);
  });

  it('treats items watching the cover click rate as cover items', () => {
    expect(coverItems(ex).map((x) => x.id)).toEqual(['face']);
    expect(coverItems([{ id: 'x', name: '封面文字', options: ['多', '少'], metrics: [] }]).map((x) => x.id)).toEqual(['x']);
  });
});

describe('noteAdvice', () => {
  const history = [post(0.1, '있음'), post(0.12, '있음'), post(0.1, '있음'), post(0.15, '없음'), post(0.16, '없음')];

  it('compares the cover choice with posts of the same choice and suggests the other one', () => {
    const p = post(0.07, '있음');
    const items = noteAdvice(p, 'd1', [...history, p], { experiments: ex }).items;
    expect(items[0]).toMatchObject({ key: 'coverBelowSame', tone: 'warn', vars: { n: 3, same: 0.1 } });
    expect(items[1]).toMatchObject({ key: 'coverTryOther', vars: { other: '없음', otherN: 2 } });
  });

  it('waits for enough posts with the same choice, and asks for a choice when empty', () => {
    const p = post(0.1, '없음');
    expect(keys(p, [history[0], p])).toEqual(['coverFew']);
    const q = post(0.1, '');
    expect(keys(q, [...history, q])).toEqual(['coverUnset']);
  });

  it('turns note topics into checks against the post', () => {
    const p = post(0.1, '있음', { stageNotes: { d1: '표지 바꿈. 광고도 했음. 협찬 글' } });
    const k = keys(p, [...history, p]);
    expect(k).toEqual(expect.arrayContaining(['coverChange', 'adMissing', 'sponsorUnset']));
    const withAd = post(0.1, '있음', { sponsored: true, ads: [{ stage: 'D', executed: true }], stageNotes: { d1: '광고, 협찬' } });
    expect(keys(withAd, [...history, withAd])).toEqual(expect.arrayContaining(['adKnown', 'sponsorSet']));
  });

  it('suggests leaving a restricted post out of the baseline only while it counts as valid', () => {
    const p = post(0.1, '있음', { stageNotes: { d1: '限流了' } });
    expect(keys(p, [...history, p])).toContain('restrictedValid');
    const q = post(0.1, '있음', { validity: '미확인', stageNotes: { d1: '限流了' } });
    expect(keys(q, [...history, q])).toContain('restrictedOut');
  });

  it('compares the posting time with my usual time and the hours before the cut', () => {
    const p = post(0.1, '있음', { time: '22:30', stageNotes: { d1: '평소보다 늦게 올림' }, d1Meta: { publishedAt: '2026-02-20T22:30', snapshotAt: '2026-02-21T00:00' } });
    const item = noteAdvice(p, 'd1', [...history, p], { experiments: ex }).items.find((x) => x.key === 'timingOff');
    expect(item.vars).toMatchObject({ usual: '19:00', diff: 3.5, hours: 2 });
    expect(hoursLive(p, 'd1')).toBe(1.5);
  });

  it('says so when nothing in the note matches a rule', () => {
    const p = post(0.1, '있음', { stageNotes: { d1: '그냥 기록' } });
    expect(keys(p, [...history, p])).toContain('noTopic');
  });

  it('renders in every language without missing words', () => {
    const p = post(0.07, '있음', { stageNotes: { d1: '换了封面 限流 投流 合作 晚发 剪辑 评论 分享 假期' } });
    for (const lang of ['ko', 'en', 'zh']) {
      applyLang(lang);
      const html = noteAdviceHtml(p, 'd1', [...history, p], ex);
      expect(html).not.toMatch(/sn\.|\{\w+\}|undefined|NaN/);
    }
  });
});
