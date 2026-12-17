import { describe, expect, it } from 'vitest';
import { orderAds, placeOrder } from '../src/xhs/ad-orders.js';
import { normalizePost } from '../src/xhs/store.js';
import { adInWindow, adOrders, adSummary, postRows } from '../src/xhs/ad-report.js';
import { followerReport, paidFollowers } from '../src/xhs/attribution.js';
import { attributionHtml } from '../src/views/xhs/attribution.js';

const ad = { start:'2025-03-02T10:00', hours:24, spend:24, credit:12, goal:'关注', order:{follows:6,reads:20} };
const post = (ads,extra={}) => normalizePost({
  id:'item', title:'<sample>', date:'2025-03-01', ads,
  d1:{newFollowers:2}, d2:{newFollowers:10,views:75},
  checkpoints:[{at:'2025-03-04T00:00',kind:'cutoff',values:{newFollowers:15}},
    {at:'2025-03-04T07:00',kind:'live',values:{views:120}}], ...extra,
});

describe('attribution by cumulative cutoff', () => {
  it('recomputes every historical point after adding an order without rewriting totals', () => {
    const p = post([{stage:'D+1',pending:true}]);
    expect(followerReport(p).latest.reason).toBe('pending');
    p.ads = [ad];
    const report = followerReport(p);
    expect(report.rows.map(r=>r.reason)).toEqual(['before','later','']);
    expect(report.latest).toMatchObject({stage:'D+3',natural:9,paid:6,total:15});
    expect(report).toMatchObject({reported:6,cpf:4});
    expect(adInWindow(p,'d2')).toMatchObject({any:true,naturalViews:null,naturalFollowers:null});
    expect(p.d2.newFollowers).toBe(10);
    expect(attributionHtml([p])).toContain('&lt;sample&gt;');
    p.ads = [];
    expect(followerReport(p)).toBeNull();
  });
  it('includes an exact ending boundary and excludes an order that starts at the cutoff', () => {
    const p = post([{...ad,end:'2025-03-03T00:00'}, {...ad,start:'2025-03-03T00:00'}]);
    expect(adInWindow(p,'d2')).toMatchObject({naturalViews:55,naturalFollowers:4});
    expect(followerReport(p).latest.natural).toBe(3);
    p.d2Meta = {snapshotAt:'2025-03-02T23:00'};
    expect(adInWindow(p,'d2').naturalFollowers).toBeNull();
  });
  it('keeps incomplete, shared and mismatched results out of the split', () => {
    for (const [extra,reason] of [[{hours:null},'timing'],[{status:'running'},'pending'],[{order:{}},'pending'],
      [{noteCount:3,share:1/3},'shared'],[{order:{follows:22}},'conflict']]) {
      expect(followerReport(post([{...ad,...extra}])).latest).toMatchObject({reason,natural:null});
    }
    expect(followerReport(post([ad,{...ad,order:{}}])).latest.natural).toBeNull();
    expect(followerReport(post([{...ad,executed:false}]))).toBeNull();
  });
  it('keeps zero distinct from missing and uses only matching spend for CPF', () => {
    const p = post([{...ad,order:{follows:0}}]);
    expect(followerReport(p)).toMatchObject({reported:0,cpf:null,latest:{natural:15}});
    expect(paidFollowers({...ad,order:{},goal:'阅读',goalResult:5})).toBeNull();
    expect(paidFollowers({...ad,actualFollowers:1})).toBe(6);
    const manual = post([{...ad,order:{},actualFollowers:3}]);
    expect(postRows([manual])[0].follows).toBe(3);
    expect(adSummary(adOrders([manual])).perFollow).toBe(8);
    expect(followerReport(post([ad,{...ad,spend:null}])).cpf).toBe(4);
  });
  it('reuses order timing and cash for a later results capture, including a replacement memo', () => {
    const p = post([{...ad,order:{},pending:true}]);
    const ingest = values => placeOrder([p], orderAds({values:{orderNo:'sample',...values},posts:[p],postIds:[p.id]}));
    ingest({status:'running',follows:2,paid:24});
    expect(followerReport(p).latest.reason).toBe('pending');
    ingest({status:'done',follows:6,spend:36});
    expect(p.ads).toHaveLength(1);
    expect(p.ads[0]).toMatchObject({spend:24,credit:12,hours:24,start:ad.start});
    expect(followerReport(p)).toMatchObject({cpf:4,latest:{natural:9}});
    ingest({status:'done',follows:5});
    expect(followerReport(p)).toMatchObject({cpf:4.8,latest:{natural:10}});
  });
  it('counts one campaign once and excludes group totals from individual followers', () => {
    const a = {...ad,orderNo:'sample'};
    const group = {...ad,groupKey:'group',share:0.5,noteCount:2};
    expect(followerReport(post([a,a]))).toMatchObject({reported:6,latest:{natural:9}});
    expect(followerReport(post([a,group]))).toMatchObject({shared:true,reported:6,latest:{reason:'shared',natural:null}});
    expect(adOrders([post([group]),post([group],{id:'another'})])).toHaveLength(1);
  });
});
