import { describe, expect, it } from 'vitest';
import { buildBoard } from '../src/xhs/hypothesis-board.js';
import { hypothesisList } from '../src/xhs/hypotheses.js';

function sample(id, videoOrient='landscape', views=100) {
  return { id, videoOrient, contentType:'A', subTypes:['B'], date:'2024-01-01', validity:'유효',
    d1:{ duration:60 }, d1Meta:{channels:{
      home:{ avgWatch:12, interactionRate:0.2, favs:4, views:50 },
      videoRec:{ avgWatch:6, interactionRate:0.1, favs:0, views },
    }} };
}
const assess = (rule,posts,options={}) => buildBoard([{key:'test',text:'Test',rule,...options}],posts)[0];

describe('hypothesis evidence', () => {
  it('counts videos only once, excludes invalid, paid and image samples and does not count a future order', () => {
    const a = sample('a');
    const posts = [a,a,{...sample('b'),ads:[{start:'2024-01-01T13:00'}]},
      {...sample('c'),validity:'미확인'}, {...sample('d'),format:'image'},
      {...sample('e'),ads:[{start:'2024-01-02T13:00'}]}];
    expect(assess('reach',posts)).toMatchObject({positive:2,state:'testing'});
    expect(assess('reach',[...posts,sample('f')])).toMatchObject({positive:3,state:'support'});
    expect(assess('reach',[...posts,sample('f')],{status:'paused'})).toMatchObject({calculated:'support',state:'paused'});
  });
  it('re-evaluates contradictions, tie and missing metrics without guessing', () => {
    const list = [1,2,3].map(i=>sample(String(i),'portrait',10));
    list[0].d1Meta.channels.videoRec.views=50;
    expect(assess('reach',list)).toMatchObject({negative:2,state:'oppose'});
    delete list[1].d1Meta.channels.home.views;
    expect(assess('reach',list)).toMatchObject({negative:1,skipped:1,state:'testing'});
  });
  it('uses per-channel saves and ignores implausible watch times', () => {
    const a = sample('a');
    a.d1Meta.channels.home.avgWatch=100;
    const row = assess('quality',[a]);
    expect(row.samples[0]).toMatchObject({home:{watch:null,save:0.08},video:{save:0},sign:1});
    a.d1Meta.channels.videoRec.favs=10;
    expect(assess('quality',[a]).samples[0].sign).toBe(0);
    delete a.d1Meta.channels.videoRec.favs;
    expect(assess('quality',[a]).samples).toHaveLength(0);
  });
  it('checks both tags and uses video rather than cover orientation', () => {
    const list = [sample('a'),{...sample('b','portrait'),coverOrient:'landscape'}, {...sample('c'),subTypes:[]}];
    expect(assess('wide',list,{scope:'A',topic:'B'}).positive).toBe(1);
    expect(assess('wide',list,{scope:'C'}).samples).toHaveLength(0);
    expect(assess('manual',list)).toMatchObject({samples:[],state:'waiting'});
  });
  it('requires enough videos in both groups before comparing medians', () => {
    const list = [1,2,3].flatMap(i=>[sample('p'+i,'portrait',150),sample('l'+i)]);
    expect(assess('tall',list.slice(0,5)).state).toBe('testing');
    expect(assess('tall',list).state).toBe('support');
    expect(assess('tall',list.slice(1)).groups.map(g=>g.count)).toEqual([2,3]);
  });
  it('combines marked observations under one managed title while retaining links', () => {
    const posts = [1,2].map(id=>({...sample(String(id)),experimentNote:'[가설] A   B.\n[관찰] Note '+id}));
    const records = [{key:'hypothesis:t',value:{text:'a b',date:'2024-01-01',next:'Next'}}];
    const cards = buildBoard(hypothesisList(posts,records),posts);
    expect(cards).toHaveLength(1);
    expect(cards[0].sources.map(s=>s.post.id)).toEqual(['1','2']);
    expect(cards[0].next).toBe('Next');
    expect(buildBoard(hypothesisList(posts,[]),posts)).toHaveLength(1);
  });
});
