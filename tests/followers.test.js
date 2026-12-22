import { describe, expect, it } from 'vitest';
import { followerHistory, recentFollowers, followerLookup, withFollowerEstimates } from '../src/xhs/followers.js';

describe('account history independent of post performance', () => {
  it('keeps both sources but shows a manual total for the same date, including zero', () => {
    const posts = [{date:'2024-05-01', followers:71}, {date:'2024-05-03', followers:null}, {date:'',followers:15}];
    const { daily, rows } = followerHistory(posts, [{ date:'2024-05-01', count:0 }]);
    expect(rows).toHaveLength(2);
    expect(daily.map(r => r.count)).toEqual([0]);
    expect(posts[0].followers).toBe(71);
  });

  it('uses calendar dates and only exact new highs, not intermediate observations', () => {
    const { milestones } = followerHistory([{date:'2024-02-29', followers:5347}], [
      {date:'2024-03-01',count:6000}, {date:'2024-02-28',count:5000},
      {date:'2024-03-03',count:6000}, {date:'2024-03-04',count:7212},
    ]);
    expect(milestones.map(r => [r.count,r.days])).toEqual([[5000,null],[6000,2]]);
  });

  it('ends a period at the most recent recorded day and includes its first day', () => {
    const {daily} = followerHistory([], ['2024-01-01','2024-03-01','2024-03-02','2024-03-31'].map((date,count) => ({date,count})));
    expect(recentFollowers(daily,30).map(r => r.count)).toEqual([2,3]);
    expect(recentFollowers(daily,90).map(r => r.count)).toEqual([1,2,3]);
    expect(recentFollowers(daily,0)).toHaveLength(4);
    expect(recentFollowers([],30)).toEqual([]);
  });
});

it('recognizes a dated milestone even when the same day has a publish record', () => {
  const date = '2024-02-23';
  const result = followerHistory([{date, followers:5012}], [{date,count:5000}]);
  expect(result.milestones.map(m => m.count)).toEqual([5000]);
  expect(result.rows).toHaveLength(2);
});

describe('estimated publishing totals', () => {
  const daily = [{date:'2024-02-28',count:100}, {date:'2024-03-02',count:130}];
  const lookup = followerLookup(daily);
  it('interpolates by calendar day, including leap days and declines', () => {
    expect(lookup({date:'2024-02-29'})).toMatchObject({count:110,method:'between'});
    expect(followerLookup([daily[0],{...daily[1],count:80}])({date:'2024-03-01'}).count).toBe(87);
  });
  it('uses recent measurements temporarily, with no reverse or long projections', () => {
    expect(lookup({date:'2024-03-04'})).toMatchObject({count:150,method:'trend'});
    for (const date of ['2024-02-27','2024-03-10','']) expect(lookup({date})).toBeNull();
    expect(followerLookup(daily.slice(1))({date:'2024-03-03'})).toBeNull();
    expect(followerLookup([{date:'2024-01-01',count:0},daily[1]])({date:'2024-03-03'})).toBeNull();
  });
  it('keeps zero and date-matched entries, and never records a guessed milestone', () => {
    expect(lookup({date:'2024-03-04',followers:0})).toBeNull();
    expect(lookup({date:daily[0].date})).toMatchObject({count:100,method:'sameDay'});
    const posts = [{date:'2024-03-03'},{date:'2024-03-04'},{date:'2024-03-04'}];
    const raw = followerHistory(posts,[{...daily[0],count:960},{...daily[1],count:990}]);
    const shown = withFollowerEstimates(posts,raw);
    expect(shown.daily.map(r => r.count)).toEqual([960,990,1000,1010]);
    expect(shown.milestones).toEqual([]);
    expect(raw.rows.length).toBe(2);
    expect(posts[0].followers).toBeUndefined();
  });
  it('supersedes a dated estimate with new evidence and ignores stale baselines', () => {
    const post = {date:'2024-03-04',time:'13:30',extra:{followersEstimate:{estimated:true,at:'2024-03-04T13:30',value:155,baselineAt:'2024-03-02T12:00',baseline:130}}};
    expect(lookup(post).count).toBe(155);
    expect(lookup({...post,time:'15:10'}).count).toBe(150);
    expect(followerLookup([...daily,{date:'2024-03-06',count:140}])(post).count).toBe(135);
    expect(followerLookup([...daily,{date:post.date,count:142}])(post).method).toBe('sameDay');
    expect(lookup({...post,followers:143})).toBeNull();
    expect(followerLookup([daily[0],{...daily[1],observedCount:132}])(post).count).toBe(153);
    expect(followerLookup([daily[0],{...daily[1],observedCount:136}])(post).count).toBe(160);
  });
});
