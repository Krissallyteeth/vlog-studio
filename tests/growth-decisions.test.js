import { describe, expect, it } from 'vitest';
import { normalizePost } from '../src/xhs/store.js';
import { growthReport, growthSummary, windowOf } from '../src/xhs/growth.js';
import { chinaDay, decision, monthly, orderFacts, policy } from '../src/xhs/decisions.js';
import { applyLang } from '../src/i18n/index.js';
import { budgetHtml, decisionHtml, growthHtml, groupHtml } from '../src/views/xhs/decisions.js';

const day = (n) => '2025-05-' + String(n).padStart(2,'0');
const ad = (n, overrides = {}) => ({ id: 'a'+n, stage:'D+1', start: day(n+1)+'T10:00', spend:45, goal:'关注', order:{ follows:9 }, ...overrides });
const p = (n, ads = [], data = {}) => normalizePost({ id:'p'+n, date:day(n), time:'18:00', validity:'유효', d1:{views:100, ctr:0.12,newFollowers:2}, d2:{views:150,ctr:0.13,newFollowers:3},ads,...data });
const prior = [1,3,5].map(n=>p(n,[ad(n)]));
const decide = (post, settings={}, posts=prior) => decision(post,[...posts,post],null,{ today:day(12),settings });

describe('calendar cutoffs and like-for-like growth',()=>{
  it('uses China calendar midnight',()=>expect(chinaDay(Date.parse('2025-05-10T16:00Z'))).toBe(day(11)));
  it.each([
    [[], 'organic'],[[ad(8,{start:day(10)+'T00:00',stage:'D+2'})],'organic'],
    [[ad(8,{start:day(9)+'T23:59'})],'follow'],[[ad(8,{goal:'点赞收藏量'})],'likeFav'],
    [[ad(8),ad(8,{goal:'点赞收藏'})],'mixed'],[[ad(8,{stage:'D',start:day(8)+'T20:10'})],'early'],
    [[ad(8,{start:day(8)+'T20:00'})],'check'],[[ad(8,{start:day(7)+'T19:00'})],'check'],
    [[ad(8,{start:'',stage:''})],'check'],[[ad(8,{executed:false})],'organic'],
    [[ad(8,{noteCount:2})],'check'],[[ad(8,{start:day(8)+'T11:00',stage:'D'})],'check']
  ])('groups %j as %s',(ads,group)=>expect(windowOf(p(8,ads)).group).toBe(group));
  it('excludes the subject, future dates, missing pairs and different formats or goals',()=>{
    const post=p(7), list=[post,p(1),p(2),p(3,[],{format:'image'}),p(5,[ad(5)]),p(4,[],{d2:{}}),p(9)];
    const r=growthReport(post,list);
    expect(r.ref.n).toBe(2);
    expect(r.ref.stats.growth.median).toBe(0.5);
    expect(r.delta.ctr).toBeCloseTo(.01);
    expect(r.delta.newFollowers).toBe(1);
    expect(r.delta.likeFav).toBeNull();
    expect(r.delta.conversion).toBe(0);
  });
  it('does not divide by zero or infer missing counts',()=>{
    const r=growthReport(p(7,[],{d1:{views:0}}),[p(1),p(2)]);
    expect(r.trend).toBe('zero');
    expect(r.delta.growth).toBeNull();
    expect(r.delta.views).toBe(150);
    expect(r.delta.conversion).toBeNull();
  });
  it('computes per-post growth before aggregation',()=>{
    const rows=[p(1),p(2,[],{d1:{views:10},d2:{views:30}})];
    expect(growthSummary(rows)[0].stats.growth.median).toBe(1.25);
  });
});
describe('goal, cash limits and order sequence',()=>{
  const strong=p(10,[ad(10,{order:{follows:24},credit:12})]);
  it('uses only past comparison costs and real spend',()=>{
    const d=decide(strong,{},[...prior,p(15,[ad(15,{spend:500})])]);
    expect(d).toMatchObject({action:'more',goal:'follow',usual:5,amount:45,credit:12,minResult:9});
  });
  it('says why the amount: last spend, or capped by the standard amount',()=>{
    expect(decide(strong).basis).toEqual({key:'sameLast',last:45,cap:60});
    expect(decide(strong,{normal:30})).toMatchObject({amount:30,basis:{key:'capNormal',last:45,cap:30}});
  });
  it.each([{month:200},{post:50},{repeat:0},{month:0},{follow:1}])('respects %j',settings=>expect(decide(strong,settings).amount).toBe(0));
  it('does not hide a weak last order behind earlier orders',()=>{
    const r=decide(p(10,[ad(10,{order:{follows:33}}),ad(11,{stage:'D+2',order:{follows:3}})]));
    expect(r.action).toBe('stop');
    expect(r.performance[1].change).toBeGreaterThan(0);
  });
  it('uses likes and saves for a reaction order',()=>{
    const react=(n,x)=>p(n,[ad(n,{goal:'点赞收藏量',order:{likes:x,favorites:5,follows:0}})]);
    const d=decide(react(10,25),{},[react(1,4),react(3,4)]);
    expect(d.performance[0]).toMatchObject({goal:'likeFav',status:'good',cost:1.5});
    expect(d.action).toBe('more');
  });
  it('waits for missing reports but stops at a real zero',()=>{
    expect(decide(p(10,[ad(10,{order:{}})])).action).toBe('wait');
    expect(decide(p(10,[ad(10,{order:{follows:0}})])).reason).toBe('zeroResult');
  });
  it('counts a shared order once and does not assign it to one post',()=>{
    const a=ad(10,{groupKey:'g',orderSpend:75,share:0.5});
    const list=[p(10,[a]),p(9,[a])];
    expect(monthly(orderFacts(list),day(12),policy()).spent).toBe(75);
    expect(decide(list[0],{},list.slice(1)).amount).toBe(0);
  });
  it.each(['ko','zh','en'])('renders all views in %s',lang=>{
    applyLang(lang);
    const html=decisionHtml(decide(strong))+growthHtml(growthReport(strong,prior))+groupHtml(prior)+budgetHtml(prior);
    expect(html).not.toMatch(/\b(coach|m|fn)\.[a-z]|undefined|NaN|\{\w+\}/);
  });
});
