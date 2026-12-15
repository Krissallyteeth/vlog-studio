import 'fake-indexeddb/auto';
import { describe, it, expect, afterEach } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { getOutbox } from '../src/xhs/db.js';
import { getPost, normalizePost, savePosts, onXhsChange } from '../src/xhs/store.js';
import { learnExperiments, noteMatches, recurringTopics } from '../src/xhs/experiment-notes.js';
import { learnModel, signature } from '../src/xhs/learning.js';
import { noteRow, noteEditor, learningHtml, saveNote, notePatch } from '../src/views/xhs/experiment-notes.js';
import { learningCardHtml } from '../src/views/xhs/learning.js';
import { improvementHtml } from '../src/views/xhs/review.js';
import { trialSection } from '../src/views/xhs/today.js';

const experiments = [{ id:'trim', name:'Cut', options:['A','B'], metrics:['ctr','exit2s'] }];
const post = (i, extra = {}) => normalizePost({
  id:'synthetic-' + i, date:'2025-01-01', title:'Example ' + i, validity:'유효', updatedAt:10,
  experiments:{ trim: i % 2 ? 'B' : 'A' },
  d1:{ ctr:i % 2 ? 0.08 : 0.15, exit2s:i % 2 ? 0.6 : 0.3 }, ...extra,
});
const batch = Array.from({ length:6 }, (_,i) => post(i));
afterEach(() => applyLang('ko'));

describe('one shared post record', () => {
  it('round trips edits in both directions, enqueues sync and rejects stale edits', async () => {
    const p = post(30,{ projectId:'example', stageNotes:{ d1:'original' } });
    await savePosts([p],{touch:false});
    let n = 0;
    const off = onXhsChange(() => n++);
    try {
      await saveNote(p,{ experimentNote:'new',improvementNote:'fix',stageNotes:{d1:'edited',d2:'added'},planningPin:true });
      expect(n).toBe(1);
      const detail = await getPost(p.id);
      expect(detail).toMatchObject({ experimentNote:'new',improvementNote:'fix',stageNotes:{d1:'edited',d2:'added'},planningPin:true,projectId:'example',d1:p.d1,experiments:p.experiments });
      expect(await getOutbox()).toEqual(expect.arrayContaining([expect.objectContaining({ id:p.id, kind:'post',deleted:false })]));
      await savePosts([{ ...detail, improvementNote:'changed in detail', stageNotes:{} }]);
      await expect(saveNote(p,{planningPin:false})).rejects.toThrow();
      const current = await getPost(p.id);
      expect(noteRow(current,experiments,true)).toContain('changed in detail');
      expect(current.planningPin).toBe(true);
      expect(current.stageNotes).toEqual({});
    } finally { off(); }
  });

  it('finds unrecorded posts and combines text, improvement, pin and format filters', () => {
    const p = post(42);
    expect(noteMatches(p)).toBe(false);
    expect(noteMatches(p,{q:'example'})).toBe(true);
    expect(noteMatches(p,{showEmpty:true})).toBe(true);
    const updated = { ...p, improvementNote:'Fix audio', planningPin:true };
    expect(noteMatches(updated,{tab:'improve',q:'AUDIO'})).toBe(true);
    expect(noteMatches(updated,{tab:'pins',format:'video'})).toBe(true);
    expect(noteMatches(updated,{tab:'pins',format:'image'})).toBe(false);
    expect(noteMatches(updated,{tab:'stage'})).toBe(false);
    expect(noteMatches(post(2,{stageNotes:{d2:'late'}}),{tab:'stage'})).toBe(true);
  });

  it('keeps an evidence-based suggestion separate from manual text, and hides it for early ads', () => {
    const old = [post(10),post(12)];
    const p = post(14,{date:'2025-01-02',d1:{views:55,ctr:0.03}, improvementNote:'Keep this'});
    const base = {version:1,medians:{ctr:0.15}, postIds:old.map(x => x.id)};
    const suggestion = improvementHtml(p,[...old,p],base,null);
    expect(suggestion).toContain('data-append-fix');
    expect(suggestion).toContain('3.0%');
    expect(noteEditor(p,experiments,suggestion)).toContain('Keep this</textarea>');
    expect(improvementHtml({...p,ads:[{stage:'D'}]},old,base,null)).toBe('');
  });

  it('makes all four cells, including blanks and the full unclipped text, editable on the row', () => {
    const text = 'Example line\n'.repeat(22);
    const p = post(27,{experimentNote:text,improvementNote:'Edit target'});
    const html = noteRow(p,experiments,false);
    expect(html.match(/role="cell"/g)).toHaveLength(6);
    expect(html).toMatch(/nb-s0[\s\S]*nb-s1[\s\S]*nb-s2[\s\S]*nb-s3/);
    for (const field of ['0','1','2','3','choice']) expect(html).toContain(`data-inline="${field}"`);
    const editor = noteRow(p,experiments,false,true);
    expect(editor.match(/<textarea/g)).toHaveLength(4);
    expect(editor).toContain(text);
    expect(editor).toContain('Edit target</textarea>');
    expect(editor).toContain('data-commit');
    expect(editor).toContain('data-revert');
    expect(editor).toContain('data-choice="trim"');
    expect(editor).not.toContain('nb-clip');
    expect(noteEditor(p,experiments)).toContain('data-choice="trim"');
  });

  it('preserves manual line breaks and blank lines in all four cells in both modes', () => {
    const p = post(47);
    const fields = ['memo','fix','one','two'].map(key => ({value: key + '\n\n- next line'}));
    const saved = normalizePost({ ...p, ...notePatch(p,fields,[]) });
    for (const full of [false,true]) {
      const html = noteRow(saved,experiments,full);
      for (const {value} of fields) {
        expect(html).toContain(`<span class="whitespace-pre-wrap${full ? '' : ' nb-clip'}">${value}</span>`);
      }
    }
  });

  it('saves each column back to the right content field and preserves unrelated choices and metrics', async () => {
    const p = post(45,{experimentNote:'first',improvementNote:'second',stageNotes:{d1:'third',d2:'fourth'},
      planningPin:true,experiments:{trim:'B',other:'C'}});
    await savePosts([p],{touch:false});
    const fields = ['first',' new idea ','','day two'].map(value => ({value}));
    const patch = notePatch(p,fields,[{value:'A',dataset:{choice:'trim'}}]);
    await saveNote(p,patch);
    const stored = await getPost(p.id);
    expect(stored).toMatchObject({experimentNote:'first',improvementNote:'new idea',planningPin:true,
      experiments:{trim:'A',other:'C'},d1:p.d1,d2:p.d2});
    expect(stored.stageNotes).toEqual({d2:'day two'});
    await savePosts([{...stored,experimentNote:'from detail',improvementNote:'combined'}]);
    const html = noteRow(await getPost(p.id),experiments,true);
    expect(html).toMatch(/nb-s0[\s\S]*from detail[\s\S]*nb-s1[\s\S]*combined/);
  });

  it('counts recurring topics once per post without inferring experimental choices', () => {
    const p = post(4,{experimentNote:'Narration',stageNotes:{d1:'narration'},experiments:{}});
    expect(recurringTopics([p])).toEqual([]);
    const rows = [p,post(1,{improvementNote:'Try voice over',experiments:{}})];
    expect(recurringTopics(rows)[0]).toEqual(['voice',rows]);
    expect(learnExperiments(rows,experiments).results[0].groups[0].n).toBe(0);
  });
});

describe('notebook learning', () => {
  it('uses D+1, ignores early or uncertain ads, invalid entries and nulls, keeps zero, separates formats', () => {
    const m = learnExperiments([
      post(2,{d1:{ctr:0},d2:{ctr:0.4}}),post(4,{d1:{}}),
      post(6,{ads:[{stage:'D'}]}),post(8,{ads:[{stage:''}]}),
      post(10,{validity:'미확인'}),post(12,{format:'image'}),
    ],experiments);
    expect(m.results[0].groups[0]).toMatchObject({median:0,n:1});
    expect(m.results[0].groups[1]).toMatchObject({median:null,n:0});
    expect(m.results.filter(r => r.format === 'image').map(r => r.key)).toEqual(['ctr']);
    expect(m.picks).toEqual([]);
  });
  it('shrinks and refreshes suggestions, handles lower-is-better and conflicts', () => {
    expect(learnExperiments(batch.slice(0,5),experiments).picks).toHaveLength(0);
    const m = learnExperiments(batch,experiments);
    expect(m.picks.map(r => r.pick)).toEqual(['A','A']);
    expect(m.results[1].score).toBeCloseTo(0.25);
    const flipped = batch.map(p => ({ ...p,d1:{...p.d1,exit2s:1-p.d1.exit2s} }));
    const conflict = learnExperiments(flipped,experiments);
    expect(conflict.picks).toHaveLength(0);
    expect(conflict.results.every(r => r.conflict)).toBe(true);
    const revised = flipped.map(p => ({...p,d1:{...p.d1,ctr:p.d1.exit2s > 0.5 ? 0.1 : 0.3}}));
    expect(learnExperiments(revised,experiments).picks.map(r => r.pick)).toEqual(['B','B']);
  });
  it('keeps observations while locked and removes the recommendation', () => {
    const m = learnModel(batch,null,{locked:{experiments:true}},{experiments});
    expect(signature(m).experiments).toBe('');
    const html = learningHtml(m.experiments,batch,'');
    expect(html).toContain('15.0%');
    expect(html).not.toContain('nb-best');
  });
  it.each(['ko','en','zh'])('renders translated fields, evidence, history and escaped notes in %s', lang => {
    applyLang(lang);
    const p = post(3,{experimentNote:'</textarea><svg onload=x>',improvementNote:'ABC',stageNotes:{d1:'hello',d2:'world'}});
    const m = learnModel(batch,null,{},{experiments});
    const log = [{ area:'experiments', from:'', to:signature(m).experiments, at:'2025-01-01' }];
    const html = noteEditor(p,experiments) + noteRow(p,experiments,false) + learningHtml(m.experiments,batch,'') +
      learningCardHtml(m,log) + trialSection(batch,[],[],null,m,'2025-01-02','video').html;
    expect(html).not.toContain('<svg onload');
    expect(html).not.toMatch(/\b(nb|lr|xp|today|sn)\.[a-z]/);
    expect(html).toContain('ABC');
    expect(html).toContain('nb-best');
    expect(html).toContain('#/c/synthetic-0');
    expect(html).toContain('data-next-trial');
  });
});
