import { expect,it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { normalizePost } from '../src/xhs/store.js';
import { decision } from '../src/xhs/decisions.js';
import { snapshot, matchResults, outcomeStats, patterns } from '../src/xhs/outcomes.js';
import { logHtml, learningBrief, trackingHtml } from '../src/views/xhs/outcomes.js';

const p = (i,overrides={}) => normalizePost({id:'sample'+i,title:'example',contentType:'일상',date:'2025-09-0'+i,validity:'유효',d1:{views:100,likes:3,favorites:3,newFollowers:1,ctr:.11},d2:{views:210},...overrides});
const order = (s={}) => ({id:'o1',start:'2025-09-09T16:45',goal:'关注',spend:45,order:{follows:12},...s});
const data = {action:'start', d:'d1', ceiling:4, usual:4, amount:45, goal:'follow', n:3, reason:'test',range:[10,18],performance:[]};
const log=snapshot(p(8),data,Date.parse('2025-09-09T08:15Z'));
const results=(ads,logs=[log])=>matchResults([p(8,{ads})],logs);
it('freezes the decision evidence and checks against the actual order',()=>{
  expect(log).toMatchObject({at:'2025-09-09T16:15',views:100,ctr:.11});
  expect(results([order()])[0]).toMatchObject({efficient:true,evaluated:true,inRange:true});
  expect(results([order({spend:50})])[0].inRange).toBeNull();
});
it('never grades an unobserved outcome or an earlier or different order',()=>{
  for(const ads of [[],[order({start:'2025-09-09T16:10'})],[order({goal:'点赞收藏'})],[order({noteCount:3})],[order({pending:true})]]) expect(results(ads)[0].evaluated).toBe(false);
});
it('an order belongs to at most one snapshot',()=>{
  const x=outcomeStats(results([order()],[log,{...log,at:'2025-09-09T16:17'}]));
  expect(x.followed).toEqual({good:1,n:1});
  expect(x.skipped).toBe(1);
});
it('zero results remain measurable and following a hold is not counted as a success',()=>{
  const x=outcomeStats(results([order({order:{follows:0}})],[{...log,action:'hold',amount:0}]));
  expect(x.against).toEqual({good:0,n:1});
  expect(x.predicted.n).toBe(0);
});
it('separates slow Korean and image posts',()=>{
  const x=patterns([p(1,{title:'慢速韩语'}),p(2,{title:'슬로우 코리안'}),p(3,{format:'image'}),p(4),p(5)]);
  expect(x.types.map((r)=>r.n)).toEqual([2,2]);
});
it('respects quote choices and current limits',()=>{
  const base={capturedAt:'2025-09-09T13:30',stage:'D+1',estimate:[5,8]};
  for(const [choice,action] of [['skipped','hold'],['bought','wait']]) {
    const post=p(8,{adQuotes:[{...base,decision:choice}]});
    expect(decision(post,[post],null,{today:'2025-09-09'}).action).toBe(action);
  }
});
it.each(['ko','en','zh'])('renders tracking and topic evidence in %s',lang=>{
  applyLang(lang);
  const post=p(8,{ads:[order()]});
  const posts=[p(1),p(2),p(3),post];
  const html=learningBrief(posts)+logHtml(post,data,[log],posts)+trackingHtml(posts,[log]);
  expect(html).not.toMatch(/\b(coach|fn|m)\.[a-z]|NaN|undefined|\{\w+\}/);
  expect(html).toContain('1/1');
});
