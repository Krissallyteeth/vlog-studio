import 'fake-indexeddb/auto';
import { describe, it, expect, afterEach } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { getOutbox } from '../src/xhs/db.js';
import { getPost, normalizePost, savePosts, onXhsChange } from '../src/xhs/store.js';
import { postColumns, postValue } from '../src/views/xhs/post-columns.js';
import { learnExperiments, noteMatches } from '../src/xhs/experiment-notes.js';
import { learnModel, signature } from '../src/xhs/learning.js';
import { noteRow, noteEditor, learningHtml, saveNote, notePatch, noteSaver } from '../src/views/xhs/experiment-notes.js';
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
  it('keeps capture analysis on the post and out of manual planning fields', async () => {
    const extra = { captureNotes: 'Source\nDetails' };
    const p = post(501, { extra });
    await savePosts([p], { touch:false });
    expect(noteMatches(p)).toBe(false);
    expect(noteRow(p, experiments)).not.toContain('Details');
    expect(noteEditor(p, experiments)).not.toContain('Details');
    await saveNote(p, { experimentNote:'Mine', stageNotes:{ d2:'My note' } });
    const saved = await getPost(p.id);
    const col = postColumns({ contentTypes:[], extraKeys:Object.keys(extra) }).find(c => c.extra === 'captureNotes');
    expect(col.editable).toBe(false);
    expect(postValue(saved, col)).toBe(extra.captureNotes);
    expect(noteRow(saved, experiments)).toContain('My note');
    expect(noteMatches(saved, { q:'Details' })).toBe(false);
  });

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
      expect(noteRow(current,experiments)).toContain('changed in detail');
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

  it('shows all five notes in editable auto-sizing cells with no clipping or row save button', () => {
    const text = 'Example line\n'.repeat(22);
    const p = post(27,{experimentNote:text,improvementNote:'Edit target',nextExperimentNote:'Next idea'});
    const html = noteRow(p,experiments);
    expect(html.match(/role="cell"/g)).toHaveLength(7);
    expect(html).toMatch(/nb-s0[\s\S]*nb-s1[\s\S]*nb-s2[\s\S]*nb-s3[\s\S]*nb-s4/);
    expect(html.match(/<textarea/g)).toHaveLength(5);
    expect(html).toContain(text + '</textarea>');
    expect(html).toContain('Edit target</textarea>');
    expect(html).toContain('Next idea</textarea>');
    expect(html).not.toMatch(/data-commit|nb-clip/);
    expect(html).toContain('data-choice="trim"');
    expect(noteEditor(p,experiments)).toContain('Next idea</textarea>');
  });

  it('preserves manual line breaks and blank lines in all five cells', () => {
    const p = post(47);
    const fields = ['memo','fix','next','one','two'].map(key => ({value: key + '\n\n- next line'}));
    const saved = normalizePost({ ...p, ...notePatch(p,fields,[]) });
    const html = noteRow(saved,experiments);
    for (const {value} of fields) {
      expect(html).toContain(`class="whitespace-pre-wrap">${value}</span>`);
      expect(html).toContain(`${value}</textarea>`);
    }
  });

  it('flushes quick edits in order and keeps drafts on a stale write', async () => {
    const p = post(49);
    await savePosts([p],{touch:false});
    const states = [];
    const writer = noteSaver(p,Symbol(),key => states.push(key));
    writer.update({nextExperimentNote:'test\n\nnew cut'});
    const first = writer.flush();
    writer.update({stageNotes:{d1:'different field'}});
    expect(await writer.flush()).toBe(true);
    expect(await first).toBe(true);
    expect(writer.pending()).toBe(false);
    const saved = await getPost(p.id);
    expect(saved).toMatchObject({nextExperimentNote:'test\n\nnew cut',stageNotes:{d1:'different field'}});
    expect(states.at(-1)).toBe('saved');
    await savePosts([{...saved,updatedAt:saved.updatedAt + 1,nextExperimentNote:'elsewhere'}],{touch:false});
    writer.update({nextExperimentNote:'draft'});
    expect(await writer.flush()).toBe(false);
    expect(writer.pending()).toBe(true);
    expect(states.at(-1)).toBe('error');
    expect(p.nextExperimentNote).toBe('draft');
    expect((await getPost(p.id)).nextExperimentNote).toBe('elsewhere');
  });

  it('saves paused typing without requiring a separate save action', async () => {
    const p = post(50);
    await savePosts([p],{touch:false});
    await new Promise(resolve => {
      const writer = noteSaver(p,Symbol(),key => { if (key === 'saved') resolve(); },5);
      writer.update({nextExperimentNote:'first'});
      writer.update({nextExperimentNote:'last'});
    });
    expect((await getPost(p.id)).nextExperimentNote).toBe('last');
  });

  it('saves each column back to the right content field and preserves unrelated choices and metrics', async () => {
    const p = post(45,{experimentNote:'first',improvementNote:'second',stageNotes:{d1:'third',d2:'fourth'},
      planningPin:true,experiments:{trim:'B',other:'C'}});
    await savePosts([p],{touch:false});
    const fields = ['first',' new idea ','future','','day two'].map(value => ({value}));
    const patch = notePatch(p,fields,[{value:'A',dataset:{choice:'trim'}}]);
    await saveNote(p,patch);
    const stored = await getPost(p.id);
    expect(stored).toMatchObject({experimentNote:'first',improvementNote:'new idea',nextExperimentNote:'future',planningPin:true,
      experiments:{trim:'A',other:'C'},d1:p.d1,d2:p.d2});
    expect(stored.stageNotes).toEqual({d2:'day two'});
    await savePosts([{...stored,experimentNote:'from detail',improvementNote:'combined',nextExperimentNote:'from plan'}]);
    const html = noteRow(await getPost(p.id),experiments);
    expect(html).toMatch(/nb-s0[\s\S]*from detail[\s\S]*nb-s1[\s\S]*combined[\s\S]*nb-s2[\s\S]*from plan/);
  });

  it('searches future plans independently of observed stages and learned choices', () => {
    const p = post(4,{nextExperimentNote:'Try voice over',experiments:{}});
    expect(noteMatches(p,{tab:'next',q:'voice'})).toBe(true);
    expect(noteMatches(p,{tab:'stage'})).toBe(false);
    expect(noteMatches(p,{tab:'improve'})).toBe(false);
    expect(noteMatches(post(5),{tab:'next'})).toBe(false);
    expect(learnExperiments([p],experiments).results[0].groups[0].n).toBe(0);
  });

  it('describes split intro medians with one concrete trial only when supported', () => {
    applyLang('ko');
    const ex = [{ id:'intro', name:'Intro', options:['있음','없음'], metrics:['exit2s','retain5s'] }];
    const ps = batch.map((p,i) => ({...p,experiments:{intro:i%2 ? '있음' : '없음'},
      d1:{exit2s:i%2 ? 0.21 : 0.24,retain5s:i%2 ? 0.59 : 0.64}}));
    const model = learnExperiments(ps,ex);
    const html = learningHtml(model,ps,'');
    expect(html).toContain('3%p 낮아요');
    expect(html).toContain('5%p 높아요');
    expect(html.match(/data-opening-test/g)).toHaveLength(1);
    expect(html).toContain('인트로 없이');
    expect(learningHtml({...model,locked:true},ps,'')).not.toContain('data-opening-test');
    expect(learningHtml(learnExperiments(ps.slice(1),ex),ps,'')).not.toContain('data-opening-test');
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
    const html = noteEditor(p,experiments) + noteRow(p,experiments) + learningHtml(m.experiments,batch,'') +
      learningCardHtml(m,log) + trialSection(batch,[],[],null,m,'2025-01-02','video').html;
    expect(html).not.toContain('<svg onload');
    expect(html).not.toMatch(/\b(nb|lr|xp|today|sn)\.[a-z]/);
    expect(html).toContain('ABC');
    expect(html).toContain('nb-best');
    expect(html).toContain('#/c/synthetic-0');
    expect(html).toContain('data-next-trial');
  });
});
