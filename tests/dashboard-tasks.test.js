import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { getAll, putMany, setMetaValue, getMetaValue, listTrials, writeTrial } from '../src/xhs/db.js';
import { normalizePost, savePosts, exportAll, importAll } from '../src/xhs/store.js';
import { nextTrial, trialResult } from '../src/xhs/trials.js';
import { todayAds } from '../src/views/xhs/today.js';
import { mergeInto } from '../src/xhs/excel-import.js';

describe('existing records', () => {
  it('keeps app fields, missing cells and zero on Excel overwrite', () => {
    const old = normalizePost({ id: 'fiction', videoOrient: 'portrait', shootRegion: 'kr', stageNotes: { d1: 'note' }, experiments: { intro: 'yes' }, d1: { views: 10, ctr: 0.2 } });
    const row = normalizePost({ d1: { views: 0 }, source: { fields: [], metrics: { d1: ['views'], d2: [] } } });
    expect(mergeInto(old, row)).toMatchObject({ id: old.id, shootRegion: 'kr', videoOrient: 'portrait', stageNotes: old.stageNotes, experiments: old.experiments, d1: { views: 0, ctr: 0.2 } });
  });
  it('preserves local originals and cursors during a legacy restore and restores synced trials', async () => {
    await putMany('shots', [{ id: 'local', blob: new Blob(['sample']) }]);
    await setMetaValue('local:cursor', 'here');
    const trial = { sourceId: 'fiction', status: 'planned' };
    expect(await writeTrial(trial)).toBe(true);
    expect(await writeTrial(trial)).toBe(false);
    const snapshot = await exportAll();
    delete snapshot.includesScreenshots;
    snapshot.meta.push({ key: 'local:cursor', value: 'elsewhere' });
    await importAll(snapshot, 'replace');
    expect((await getAll('shots'))[0].blob.size).toBe(6);
    expect(await getMetaValue('local:cursor')).toBe('here');
    expect(await listTrials()).toContainEqual({ ...trial, revision: 1 });
  });
  it('fills missing images without overwriting device originals in either restore mode', async () => {
    for (const mode of ['replace', 'merge']) {
      await putMany('shots', [{ id: 'same', blob: new Blob(['local original']) }]);
      const shots = ['same', mode].map((id) => ({ id, blob: 'data:text/plain;base64,eA==' }));
      const file = { version: 1, app: 'vlog-studio-xhs', posts: [], meta: [], income: [], shots };
      await importAll(file, mode);
      expect((await getAll('shots')).find((s) => s.id === 'same').blob.size).toBe(14);
      expect((await getAll('shots')).find((s) => s.id === mode).blob.size).toBe(1);
    }
  });
  it('rejects a damaged replacement file before changing data', async () => {
    await savePosts([{ id: 'keep', title: 'sample' }]);
    await expect(importAll({ app: 'vlog-studio-xhs', posts: [{}], meta: [], income: [] }, 'replace')).rejects.toThrow();
    expect((await getAll('posts')).some((p) => p.id === 'keep')).toBe(true);
  });
  it('aborts a stale overwrite before committing any record', async () => {
    await savePosts([{ id: 'existing', title: 'newer' }]);
    await expect(savePosts([{ id: 'other' }, { id: 'existing', title: 'older' }], { expectedStamps: new Map([['existing', -1]]) })).rejects.toThrow();
    const posts = await getAll('posts');
    expect(posts.some((p) => p.id === 'other')).toBe(false);
    expect(posts.find((p) => p.id === 'existing').title).toBe('newer');
  });
});

describe('daily feedback', () => {
  const source = normalizePost({ id: 'a', date: '2026-01-01', validity: '유효', contentType: 'A', d1: { exit2s: 0.6 } });
  const baseline = { version: 1, postIds: [], medians: { exit2s: 0.2 } };
  const plan = nextTrial([source], baseline);
  const trial = { ...plan, status: 'applied', targetId: 'b' };
  const target = normalizePost({ ...source, id: 'b', date: '2026-01-04', d1: { exit2s: 0.4 } });
  it('uses the frozen source value, correct direction, actual target and D+1 only', () => {
    expect(plan).toMatchObject({ metric: 'exit2s', before: 0.6, reference: 0.2 });
    expect(trialResult(trial, target)).toMatchObject({ improved: true, value: 0.4 });
    expect(trialResult(trial, { ...target, d1: {}, d2: target.d1 }).status).toBe('waiting');
    expect(trialResult(trial, { ...target, contentType: 'B' }).status).toBe('excluded');
    expect(trialResult(trial, { ...target, validity: '광고혼입' }).status).toBe('excluded');
    expect(trialResult({ ...trial, status: 'skipped' }, target).status).toBe('waiting');
    expect(trialResult(trial, source).status).toBe('waiting');
  });
  it('shows only due stages, including missing data, with the matching quote', () => {
    const post = { ...source, adQuotes: [{ stage: 'D+1', capturedAt: '', pay: 25 }] };
    expect(todayAds([post], null, null, '2026-01-02')[0]).toMatchObject({ d: 'd1', quote: { pay: 25 }, advice: null });
    expect(todayAds([post], null, null, '2026-01-03')[0].quote).toBeUndefined();
    expect(todayAds([post], null, null, '2026-01-04')).toEqual([]);
  });
});
