import { expect, it } from 'vitest';
import { breakout, followUpState } from '../src/xhs/breakout.js';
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
