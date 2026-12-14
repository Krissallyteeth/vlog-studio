import { decision } from '../src/xhs/decisions.js';
import { chartMarker, metricGroups, periodGap, visiblePoints } from '../src/views/xhs/charts.js';
import { expect, it } from 'vitest';
import { accountHit, breakout, followUpState, learnHits } from '../src/xhs/breakout.js';
import { normalizePoints, pointsTrend } from '../src/xhs/checkpoints.js';
import { normalizePost } from '../src/xhs/store.js';

const peers = Array.from({length:6},(_,i) => ({id:'ref'+i, validity:'유효', date:'2025-01-01', d1:{views:30+i,newFollowers:1}}));
const post = { id:'new', validity:'유효', date:'2025-02-01', d1:{views:100,newFollowers:3} };
const point = (day, values, kind='live', since='') => ({at:'2025-02-'+day+'T10:00', kind, values, cleanSince:since});
const a = point('04',{views:300,newFollowers:10});
const b = point('05',{views:500,newFollowers:19},'live',a.at);

it('compares both metrics with earlier same-format valid peers', () => {
  expect(breakout(post,peers)).toMatchObject({n:6,stage:'d1'});
  expect(breakout({...post,d1:{views:300,newFollowers:1}},peers)).toBeNull();
  expect(breakout(post,peers.slice(0,4))).toBeNull();
  expect(breakout({...post,format:'image'},peers)).toBeNull();
  expect(breakout({...post,validity:'광고혼입'},peers)).toBeNull();
});
it('keeps a blank distinct from zero, drops invalid timestamps and preserves old posts', () => {
  expect(normalizePost({}).checkpoints).toEqual([]);
  expect(normalizePoints([a,{...b,at:'bad'},point('05',{likes:0,ctr:110,newFollowers:null})])[1].values).toEqual({likes:0});
});
it('only measures a verified interval on the same reporting clock', () => {
  expect(followUpState({...post,checkpoints:[a,b]},'2025-02-05')).toBe('growing');
  expect(followUpState({...post,checkpoints:[a,{...b,kind:'cutoff'}]},'2025-02-05')).toBe('observe');
  expect(followUpState({...post,checkpoints:[a,{...b,values:{views:500,newFollowers:10}}]},'2025-02-05')).toBe('review');
  expect(pointsTrend({...post,checkpoints:[a,b],ads:[{start:'2025-02-04T09:00',hours:4}]},'live').clean).toBe(false);
  expect(followUpState({...post,checkpoints:[a,b]},'2025-02-09')).toBe('observe');
  expect(followUpState({...post,checkpoints:[a,{...b,values:{views:500}}]},'2025-02-05')).toBe('observe');
});

it('keeps all core charts in the combined view and preserves order within a format', () => {
  const image = { format:'image', id:'photo' };
  const video = { format:'video', id:'later' };
  const groups = metricGroups([post,image,video]);
  expect(groups).toEqual([
    {format:'video', rows:[post,video], keys:['views','ctr','exit2s','retain5s','avgWatchRatio','completion']},
    {format:'image', rows:[image], keys:['views','ctr','retain5s','avgWatch','interactionRate']},
  ]);
  expect(metricGroups([image])).toEqual([groups[1]]);
  expect(metricGroups([post,video])).toEqual([groups[0]]);
  expect(metricGroups([])).toEqual([]);
});

const early = peers.map(p=>({...p,d2:p.d1}));
const winner = {...post, d2:{views:120,newFollowers:7}};
const later = {...winner,id:'later',date:'2025-02-08',d2:{views:200,newFollowers:8}};

it('keeps the achievement while ranks and thresholds update, with shared ranks on ties', () => {
  const before = [...early,winner];
  const after = [...before,later];
  expect(accountHit(winner,before)).toMatchObject({day:2,n:6,viewRank:1,fanRank:1});
  expect(accountHit(winner,after)).toMatchObject({day:2,n:6,viewRank:2,fanRank:2,total:8});
  expect(accountHit(later,after)).toMatchObject({n:7,viewRank:1,fanRank:1});
  expect(accountHit(winner,[...before,{...later,d2:winner.d2}])).toMatchObject({viewRank:1,fanRank:1});
  expect(learnHits(before).groups[0].views).toBe(120);
  expect(learnHits(after).groups[0].views).toBe(200);
});

it('requires two strict gains, five earlier valid peers, same day and format', () => {
  expect(accountHit(post,early)).toBeNull();
  expect(accountHit({...winner,d2:{views:200,newFollowers:1}},early)).toBeNull();
  expect(accountHit({...winner,d2:{views:35,newFollowers:6}},early)).toBeNull();
  expect(accountHit(winner,[...early.slice(0,4),{...early[4],format:'image'},
    {...early[5],validity:'광고혼입'},later])).toBeNull();
  expect(accountHit(winner,early.map(p=>({...p,d2:{views:10,newFollowers:0}})))).toBeTruthy();
  expect(accountHit(winner,early.map(p=>({...p,d2:{views:10,newFollowers:null}})))).toBeNull();
});

it('supports delayed hits using separate live and cutoff readings on the same day', () => {
  const refs = peers.map(p=>({...p,checkpoints:[{at:'2025-01-07T10:00',kind:'live',values:p.d1}]}));
  const late = {...post,checkpoints:[point('07',{views:400}),point('07',{newFollowers:10},'cutoff')]};
  expect(accountHit(late,refs)).toMatchObject({day:6,actualViews:400,actualFans:10});
  expect(accountHit({...post,checkpoints:[point('06',{views:400,newFollowers:10})]},refs)).toBeNull();
});

it('keeps the original candidate and ad decision when account hits are locked', () => {
  const entries = [...early,winner];
  const unlocked = decision(winner,entries,null);
  const locked = decision(winner,entries,null,{model:{hits:{locked:true}}});
  expect(unlocked.hit).toBeTruthy();
  expect(locked.hit).toBeNull();
  expect(locked.breakout).toBeTruthy();
  expect(locked.action).toBe(unlocked.action);
});

it('labels another day as a reference without carrying it into the selected period', () => {
  const photo = {id:'photo',format:'image',date:'2025-01-31',d1:{ctr:.12,newFollowers:0},d2:{views:80}};
  expect(periodGap('d2','ctr',[photo])).toMatchObject({other:'d1',value:.12,cutoff:'2025-02-02',id:'photo'});
  expect(periodGap('d2','newFollowers',[photo])).toMatchObject({count:1,value:0});
  expect(periodGap('d2','avgWatch',[photo])).toMatchObject({count:0,value:null});
  expect(periodGap('d1','views',[photo])).toMatchObject({other:'d2',value:80,cutoff:'2025-02-01'});
  expect(photo.d2).toEqual({views:80});
});

it('does not attribute a single alternative reading to an entire group', () => {
  expect(periodGap('d2','ctr',[{d1:{ctr:.14}},{}])).toMatchObject({count:1,value:null,id:undefined,cutoff:''});
});

it('filters missing values per series without renumbering or dropping recorded zeros', () => {
  const points = [{label:'#1',y:0},{label:'#2',y:null},{label:'#3',y:4},{label:'#4',y:undefined}];
  expect(visiblePoints(points,true)).toEqual([points[0],points[2]]);
  expect(visiblePoints(points,false)).toHaveLength(4);
  expect(visiblePoints([{y:null,y2:0}],true)).toHaveLength(1);
});

it('can hide a chart with no readings even if a different period has values', () => {
  const points = [{y:null,other:8},{y:NaN},{y:undefined}];
  expect(visiblePoints(points,true)).toEqual([]);
  expect(visiblePoints(points,false)).toEqual(points);
});

it('splits Korean markers and keeps Chinese markers solid with or without an ad ring', () => {
  for (const admixed of [true,false]) {
    const kr = chartMarker({shootRegion:'kr',admixed},10,20);
    const cn = chartMarker({shootRegion:'cn',admixed},10,20);
    for (const dot of [kr,cn]) {
      expect(dot).toContain('chart-region-red');
      expect(dot.includes('chart-dot-ad')).toBe(admixed);
    }
    expect(kr).toContain('chart-kr-lower');
    expect(cn).not.toContain('chart-kr-lower');
  }
});

it('keeps the original blue marker for mixed or unspecified locations', () => {
  for (const shootRegion of ['other','',undefined]) {
    const dot = chartMarker({shootRegion},0,0);
    expect(dot).toContain('class="chart-dot"');
    expect(dot).not.toContain('chart-kr-lower');
  }
});
