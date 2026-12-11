import { expect, it } from 'vitest';
import { followerCosts, coverResults, checkpointDue, organicExample } from '../src/xhs/post-comparison.js';
import { normalizePost } from '../src/xhs/store.js';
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

it('asks only for missing D+3 or D+4 data on tracked posts and accepts real zero counts',()=>{
  const p=post('tracked');
  expect(checkpointDue(p,'2025-08-13',false)).toBeNull();
  expect(checkpointDue(p,'2025-08-13',true)).toMatchObject({stage:'D+3',missing:'both'});
  p.checkpoints=[{at:'2025-08-14T14:00',values:{views:15}}];
  expect(checkpointDue(p,'2025-08-14',false).missing).toBe('fans');
  p.checkpoints.push({at:'2025-08-14T00:00',values:{newFollowers:0}});
  expect(checkpointDue(p,'2025-08-14',false)).toBeNull();
  expect(checkpointDue(p,'2025-08-15',true)).toBeNull();
});
