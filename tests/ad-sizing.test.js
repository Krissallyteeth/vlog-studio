import { describe, expect, it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { normalizePost } from '../src/xhs/store.js';
import { decision } from '../src/xhs/decisions.js';
import { sizeOrder } from '../src/xhs/ad-sizing.js';
import { decisionHtml } from '../src/views/xhs/decisions.js';

const day = n => '2025-07-' + String(n).padStart(2, '0');
const ad = (n, spend, result, extra = {}) => ({
  id: 'ad-' + n, start: day(n) + 'T11:00', goal: '关注', spend, order: { follows: result }, ...extra,
});
const post = (n, ads, format = 'video') => normalizePost({
  id: 'example-' + n, date: day(n), validity: '유효', d1: { views: 175 }, ads, format,
});
const current = post(24, [ad(25, 85, 40)]);
const history = (cash = 100) => [1,4,7,10,13,16].map((n,i) => post(n, [
  ad(n+1, 80, 16), ...(i < 2 ? [ad(n+2, cash, cash/2)] : []),
]));
const run = (posts, settings = {}, p = current) => decision(p, [...posts,p], null, { today: day(27), settings });

describe('cash sizing and proof for repeat orders', () => {
  it.each([60,70,80,100,150])('selects a supported %i cash tier', cash => {
    const d = run(history(cash));
    expect(d).toMatchObject({ amount: cash, action:'more', minResult: Math.ceil(cash/5) });
    expect(d.basis.best).toMatchObject({ hits:2, n:2 });
  });
  it('restricts to the available cash in ten-yuan steps and never rounds above a cap', () => {
    expect(run(history(150), { post: 164 }).amount).toBe(70);
    expect(run(history(150), { month: 944 }).amount).toBe(70);
    expect(run(history(150), { normal: 99 }).amount).toBe(90);
    expect(run(history(), { post: 144 })).toMatchObject({ action:'stop', amount:0, reason:'minimum' });
    expect(run(history(), { normal:60, trial:30 }).amount).toBe(60);
    expect(run(history(180)).amount).toBe(150);
  });
  it('does not use cheaper first rounds, pending reports, future orders or a different format to scale', () => {
    const past = history();
    past[0].ads[1].pending = true;
    const other = post(19, [ad(20,80,16),ad(21,100,50)], 'image');
    const future = post(22, [ad(23,80,16),ad(28,100,50)]);
    expect(run([...past,other,future])).toMatchObject({ amount:60, basis:{reason:'sparse'}, renewal:{n:1} });
  });
  it('counts zero results against a larger tier and excludes bonus from cash limits', () => {
    const past = history();
    for (const i of [2,3]) past[i].ads.push(ad(3*i+3,100,0));
    const d = run(past);
    expect(d).toMatchObject({ amount:60, basis:{reason:'weak', higher:{n:4,hits:2}} });
    const bonus = post(24, [ad(25,85,40,{credit:25})]);
    expect(run(history(),{post:185},bonus).amount).toBe(100);
  });
  it('rejects a repeat when the bonus-free scenario erases the cost advantage', () => {
    const p = post(24,[ad(25,80,25,{credit:40})]);
    expect(run(history().slice(2),{},p)).toMatchObject({ amount:0, reason:'margin', renewal:{base:4.8} });
  });
  it('does not scale a weak first-order test even with ample history', () => {
    const next = [{spend:120,result:60},{spend:120,result:65}];
    const cfg = { next, limit:150, ceiling:4, target:4 };
    expect(sizeOrder({...cfg,full:false}).best.amount).toBe(60);
    expect(sizeOrder({...cfg,full:true}).best.amount).toBe(120);
    expect(sizeOrder({...cfg,full:true,limit:59})).toBeNull();
  });
  it.each(['ko','en','zh'])('shows the same amount and target on compact and detailed screens in %s',lang=>{
    applyLang(lang);
    const d = run(history());
    for (const compact of [true,false]) {
      const html = decisionHtml(d,compact);
      expect(html).toContain('100');
      expect(html).toContain('20');
      expect(html).not.toMatch(/coach\.|NaN|Infinity|undefined|\{\w+\}/);
      expect(html.includes('<table')).toBe(!compact);
    }
    applyLang('ko');
  });
});
