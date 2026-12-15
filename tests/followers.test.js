import { describe, expect, it } from 'vitest';
import { followerHistory, recentFollowers } from '../src/xhs/followers.js';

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
