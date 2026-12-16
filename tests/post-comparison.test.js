import { expect, it } from 'vitest';
import { followerCosts, coverResults, checkpointDue, organicExample } from '../src/xhs/post-comparison.js';
import { normalizePost } from '../src/xhs/store.js';
import { contentIdeas } from '../src/xhs/content-ideas.js';
import { trackCheckpoints } from '../src/xhs/breakout.js';
import { pickFormat } from '../src/views/xhs/stage-notes.js';

const post = (id,extra={}) => normalizePost({id,date:'2025-08-10',validity:'유효',...extra});
const ad = (spend,result,status='good',goal='follow') => ({spend,result,status,goal,cost:result ? spend/result : null});

it('adds cash and follows across completed single-post follower orders, including zero-result spend',()=>{
  const posts = [post('a'),post('b'),post('c'),post('d',{format:'image'}),post('e')];
  const perf = [[ad(20,20),ad(30,0,'zeroResult'),ad(18,0,'wait'),{...ad(90,90,'bundle'),cost:null},ad(20,6,'good','likeFav')],[ad(10,5)],[ad(20,5)],[ad(5,5)],[]];
  const choices=new Map(posts.map((p,i)=>[p.id,{performance:perf[i],goal:'follow',amount:i===4?60:0}]));
  const rows=followerCosts(posts,choices);
  expect(rows[0]).toMatchObject({post:{id:'e'},recommended:true,cost:null});
  expect(rows.find(r=>r.post.id==='a')).toMatchObject({n:2,reference:3,spend:50,cost:2.5,orders:2});
  expect(rows.find(r=>r.post.id==='d').reference).toBeNull();
});

it('keeps unknown cover ratios unknown and excludes pre-cutoff paid clicks',()=>{
  const a=post('a',{coverOrient:'portrait',d1:{ctr:.1}});
  const b=post('b',{...pickFormat({},'coverRatio','9:16'),d1:{ctr:.2}});
  expect(coverResults([a,b,{...b,id:'c',ads:[{stage:'D',executed:true}]}],'coverRatio').groups).toEqual([{n:1,ctr:.2,value:'9:16'}]);
  expect(pickFormat(b,'coverOrient','landscape').coverRatio).toBe('');
  expect(normalizePost({...a,...pickFormat(a,'coverRatio','1:1')})).toMatchObject({coverRatio:'1:1',coverOrient:''});
});

it('finds an editorial example from observed pre-ad follows and preserves ties and zeros',()=>{
  const a=post('a',{d1:{views:320,newFollowers:7}});
  const b=post('b',{d1:{views:80,newFollowers:7}});
  const c=post('c',{d1:{views:55,newFollowers:0}});
  const afterCutoff={...a,ads:[{stage:'D+1',goal:'关注'}]};
  const mixed={...a,ads:[{stage:'D',goal:'关注'}]};
  const unknown=post('unknown',{d1:{views:120}});
  expect(organicExample([afterCutoff,b,c,mixed,unknown])).toMatchObject({post:{id:'a'},tied:2,total:3});
  expect(organicExample([a,b])).toBeNull();
  expect(organicExample([a,mixed,unknown])).toBeNull();
  expect(organicExample([c,unknown])).toBeNull();
});

it('uses measured topic signals for filming ideas and revises them after repeated pairings',()=>{
  const sample=(id,type,fans,ctr,saves,extra={})=>post(id,{contentType:type,d1:{views:100,newFollowers:fans,ctr,favorites:saves},...extra});
  const seed=sample('seed','원예',16,.1,1);
  const a=sample('a','공예',5,.4,0);
  const b=sample('b','공예',5,.15,0);
  const other=sample('other','그림',3,.11,8);
  const ignored=sample('bad','제외',95,.96,70,{ads:[{stage:'D',executed:true}]});
  const rows=[seed,a,b,other,ignored,{...ignored,id:'image',format:'image',ads:[]}];
  const result=contentIdeas(rows,'video');
  expect(result.best.post.id).toBe('seed');
  expect(result.ideas.map(i=>[i.topic,i.metric,i.paired])).toEqual([['공예','ctr',0],['그림','saveRate',0]]);
  const trial=sample('trial','공예',1,.08,0,{subTypes:['원예']});
  expect(contentIdeas([...rows,trial],'video').ideas[0]).toMatchObject({topic:'공예',paired:1,fans:1});
  const repeated=[...rows,{...b,id:'single3'},trial,{...trial,id:'again'},{...trial,id:'third'}];
  expect(contentIdeas(repeated,'video').ideas.map(i=>i.topic)).not.toContain('공예');
  expect(contentIdeas(repeated,'video',false).ideas.map(i=>i.topic)).toContain('공예');
  expect(contentIdeas(rows,'image')).toBeNull();
  expect(contentIdeas([{...seed,title:'슬로우 한국어'},a,b,other],'video').slow).toBe(true);
});

it('forecasts the next checkpoint and only requests missing observations for a qualifying post',()=>{
  const p=post('tracked');
  expect(checkpointDue(p,'2025-08-13',false)).toBeNull();
  expect(checkpointDue(p,'2025-08-12',true)).toMatchObject({stage:'D+3',upcoming:true});
  expect(checkpointDue(p,'2025-08-13',true)).toMatchObject({stage:'D+3',missing:'both'});
  p.checkpoints=[{at:'2025-08-13T14:00',values:{views:15,newFollowers:1}}];
  expect(checkpointDue(p,'2025-08-13',true)).toMatchObject({stage:'D+4',upcoming:true,date:'2025-08-14'});
  p.checkpoints.push({at:'2025-08-14T14:00',values:{views:15}});
  expect(checkpointDue(p,'2025-08-14',true).missing).toBe('fans');
  expect(checkpointDue(p,'2025-08-14',false)).toBeNull();
  p.checkpoints.push({at:'2025-08-14T00:00',values:{newFollowers:0}});
  expect(checkpointDue(p,'2025-08-14',true)).toMatchObject({stage:'D+5',upcoming:true,date:'2025-08-15'});
  expect(checkpointDue(p,'2025-08-15',false)).toBeNull();
  expect(checkpointDue(p,'2025-08-15',true)).toMatchObject({stage:'D+5',upcoming:false,missing:'both'});
  p.checkpoints.push({at:'2025-08-15T00:00',values:{newFollowers:0}});
  expect(checkpointDue(p,'2025-08-15',true).missing).toBe('views');
  p.checkpoints.push({at:'2025-08-15T14:00',values:{views:23}});
  expect(checkpointDue(p,'2025-08-15',true)).toMatchObject({stage:'D+6',upcoming:true,date:'2025-08-16'});
  expect(checkpointDue(p,'2025-08-16',true)).toMatchObject({stage:'D+6',upcoming:false,missing:'both'});
  p.checkpoints.push({at:'2025-08-16T00:00',values:{newFollowers:0}});
  expect(checkpointDue(p,'2025-08-16',true).missing).toBe('views');
  p.checkpoints.push({at:'2025-08-16T09:00',values:{views:28}});
  expect(checkpointDue(p,'2025-08-16',true)).toMatchObject({stage:'D+7',upcoming:true});
});

it('prompts for D+9 after D+8, then stops once live views and cutoff followers are saved',()=>{
  const p = post('tracked',{checkpoints:[
    {at:'2025-08-18T09:00',kind:'live',values:{views:31,newFollowers:2}},
  ]});
  expect(checkpointDue(p,'2025-08-17',true).stage).toBe('D+7');
  expect(checkpointDue({...p,checkpoints:[]},'2025-08-18',true).stage).toBe('D+8');
  expect(checkpointDue(p,'2025-08-18',true)).toMatchObject({stage:'D+9',date:'2025-08-19',upcoming:true});
  expect(checkpointDue(p,'2025-08-19',false)).toBeNull();
  expect(checkpointDue(p,'2025-08-19',true)).toMatchObject({stage:'D+9',upcoming:false,missing:'both'});
  p.checkpoints.push({at:'2025-08-19T00:00',kind:'cutoff',values:{newFollowers:0}});
  expect(checkpointDue(p,'2025-08-19',true).missing).toBe('views');
  p.checkpoints.push({at:'2025-08-19T09:00',kind:'live',values:{views:37}});
  expect(checkpointDue(p,'2025-08-19',true)).toBeNull();
  expect(checkpointDue(p,'2025-08-20',true)).toBeNull();
});

it('retires a first-day candidate when both day-two measures trail its previous matched group',()=>{
  const peers=Array.from({length:5},(_,i)=>post('old'+i,{date:'2025-07-10',d2:{views:150,newFollowers:4}}));
  const p=post('p',{d2:{views:123,newFollowers:2}});
  expect(trackCheckpoints(p,peers,{stage:'d1'})).toBe(false);
  expect(trackCheckpoints(p,peers.slice(1),{stage:'d1'})).toBe(true);
  expect(trackCheckpoints({...p,d2:{views:123,newFollowers:8}},peers,{stage:'d1'})).toBe(true);
  expect(trackCheckpoints(p,peers,null)).toBe(false);
});
