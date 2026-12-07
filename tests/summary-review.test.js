import { expect, it } from 'vitest';
import { normalizePost } from '../src/xhs/store.js';
import { editKey, review, weekly } from '../src/xhs/review.js';
import { applyLang } from '../src/i18n/index.js';
import { reviewHtml, instruction, weeklyHtml } from '../src/views/xhs/review.js';
const stats = { views:100, exposure:500, ctr:.2, retain5s:.6, interactionRate:.1, completion:.1, exit2s:.2 };
const base = {version:2,medians:stats};
const example=(n,d={},opts={})=>normalizePost({id:String(n),date:'2025-04-0'+n,validity:'유효',contentType:'여행',d1:{...stats,...d},...opts});
const before = [1,2,3,4].map(i=>example(i));
const post=example(5,{views:150,ctr:.3,exposure:160,exit2s:.39,interactionRate:.3},{experiments:{intro:'없음'}});
it('explains strengths while prioritising the opening over low exposure with strong clicks',()=>{
  const r=review(post,[...before,post,example(6,{views:800})],base);
  expect(r.grade).toBe('great');
  expect(r.keep.key).toBe('ctr');
  expect(r.edit.step).toBe('opening');
  expect(r.facts[0].n).toBe(4);
});
it('uses conditional instructions for recorded editing choices',()=>{
  expect(editKey(post,'opening')).toBe('startScene');
  expect(editKey({...post,experiments:{intro:'있음'}},'opening')).toBe('overlay');
  expect(editKey({...post,title:'Slow Korean'},'opening')).toBe('slowKorean');
  expect(editKey({...post,format:'image'},'opening')).toBe('imgOpening');
  expect(editKey(post,'click')).toBe('travel');
});
it('excludes paid starts, missing references and other formats',()=>{
  expect(review({...post,validity:'광고혼입'},before,base).grade).toBe('verify');
  expect(review({...post,format:'image'},before,base).grade).toBe('few');
  expect(review(post,[],null).grade).toBe('few');
});
it.each(['ko','zh','en'])('renders evidence and the next experiment in %s',lang=>{
  applyLang(lang);
  const recent=before.map(p=>({...p,d1:{...stats,ctr:.07}}));
  expect(weekly(recent,base).key).toBe('ctr');
  const html=reviewHtml(post,before,base)+weeklyHtml(recent,base)+instruction(post,'click','ctr')+instruction(post,'engage','saveRate');
  expect(html).not.toMatch(/\b(coach|fn|m|fb)\.[a-z]|NaN|undefined|\{\w+\}/);
  expect(html).toContain('30.0%');
});
