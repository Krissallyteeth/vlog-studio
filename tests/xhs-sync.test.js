import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { closeXhsDB, getAll, getOutbox, putCheckpoint, setMetaValue } from '../src/xhs/db.js';
import { deletePost, listPosts, savePosts } from '../src/xhs/store.js';
import { changeFollower, listFollowers } from '../src/xhs/followers.js';
import { saveHypothesis, deleteHypothesis, listHypotheses } from '../src/xhs/hypotheses.js';
import { moveIdeaItem, newIdea, listIdeas, saveIdea, deleteIdea } from '../src/xhs/ideas.js';
import { xhsRound } from '../src/xhs/sync-xhs.js';

// Synthetic data only. A tiny in-memory stand-in for the Supabase table + push_xhs RPC.
function fakeServer() {
  const rows = new Map();
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const client = {
    rows,
    rpc(name, { rows: list }) {
      if (name !== 'push_xhs') throw new Error(name);
      for (const r of list) {
        const key = `${r.kind}:${r.id}`;
        const cur = rows.get(key);
        if (cur && !(r.updated_at > cur.updated_at)) continue; // newest edit wins
        rows.set(key, { kind: r.kind, id: r.id, data: r.deleted ? null : structuredClone(r.data), updated_at: r.updated_at, deleted: !!r.deleted, server_updated_at: new Date((clock += 1000)).toISOString() });
      }
      return Promise.resolve({ error: null });
    },
    from() {
      let since = null;
      let limit = Infinity;
      const q = {
        select: () => q,
        order: () => q,
        limit: (n) => ((limit = n), q),
        gt: (_col, v) => ((since = v), q),
        then(resolve) {
          const data = [...rows.values()].filter((r) => !since || r.server_updated_at > since).sort((a, b) => a.server_updated_at.localeCompare(b.server_updated_at)).slice(0, limit);
          resolve({ data: structuredClone(data), error: null });
        },
      };
      return q;
    },
  };
  return client;
}

const user = { id: 'user-1' };
const post = (id, title, date, extra = {}) => ({ id, title, date, validity: '유효', d1: { exposure: 100, views: 10 }, ...extra });

async function freshDevice() {
  await closeXhsDB();
  await new Promise((r) => {
    const req = indexedDB.deleteDatabase('vlog-studio-xhs');
    req.onsuccess = req.onerror = req.onblocked = () => r();
  });
}

describe('xhs sync between devices', () => {
  let server;
  beforeEach(async () => {
    server = fakeServer();
    await freshDevice();
  });

  it('indexes only tagged notes and syncs new hypotheses separately from source posts', async () => {
    const p = post('a','sample','2025-04-01',{
      stageNotes:{d1:'[가설] First',d2:'An unmarked hypothesis'},
      experimentNote:'假设：Test', nextExperimentNote:'Hypothesis: Next',
      checkpoints:[{kind:'cutoff',at:'2025-04-10T00:00',values:{views:8},
        note:'[관찰] Sample\n[가설 1 · A] One\n[가설 2 · B] Two\nNot a hypothesis'}],
    });
    const rows = await listHypotheses([p]);
    expect(rows.map(r=>r.text)).toEqual(['One','Two','First','Test','Next']);
    expect(rows[0]).toMatchObject({stage:'D+9',label:'A',evidence:'Sample'});
    expect(await getOutbox()).toHaveLength(0);
    await saveHypothesis(null,{text:'Manual',evidence:'Line\n\nBreak',postId:p.id});
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    const [item] = await listHypotheses([]);
    expect(item).toMatchObject({text:'Manual',evidence:'Line\n\nBreak'});
    expect((await listHypotheses([p])).find(r=>r.key).post.id).toBe(p.id);
    await saveHypothesis(item,{text:'Changed'});
    await expect(deleteHypothesis(item)).rejects.toThrow();
    await deleteHypothesis((await listHypotheses([]))[0]);
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    expect(await listHypotheses([])).toEqual([]);
  });

  it('syncs hypothesis settings, dated observations and rejects duplicate titles', async () => {
    const data = {text:'Sample idea',rule:'wide',status:'paused',scope:'A',topic:'B',next:'Try later',
      logs:[{note:'Sample',date:'2024-01-01',postId:'test'}]};
    await saveHypothesis(null,data);
    await expect(saveHypothesis(null,{text:'sample   IDEA.'})).rejects.toThrow('Duplicate');
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    expect(await listHypotheses([])).toMatchObject([data]);
  });

  it('syncs independent idea cells, multiline edits and deletions without creating posts', async () => {
    const a = {...newIdea(),topic:'Initial',items:[{text:'First\n\n第二行',done:false}]};
    const b = {...newIdea(),items:[{text:'Second',done:false}]};
    await saveIdea(a);
    await saveIdea(b);
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    const [second,first] = await listIdeas();
    expect([second.items,first.items]).toEqual([b.items,a.items]);
    expect(first.topic).toBe('Initial');
    first.topic = 'Revised';
    first.items.push({text:'Other',remark:'second note',done:false});
    first.items[0].remark = 'one\n\ntwo';
    first.items[0].done = true;
    first.items[0].text += '\nChanged';
    await saveIdea(first);
    await deleteIdea(second);
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    expect(await listIdeas()).toEqual([first]);
    expect(await listPosts()).toEqual([]);
  });

  it('syncs manual checklist order with remarks and completion intact', async () => {
    const idea = newIdea();
    idea.items = ['A','B','C'].map(text => ({text,remark:'note\n' + text,done:text === 'B'}));
    await saveIdea(idea);
    await xhsRound(server,user);
    const [a,b,c] = idea.items;
    idea.items = moveIdeaItem(idea.items,c,0);
    await saveIdea(idea);
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    expect((await listIdeas())[0].items).toEqual([c,b,a]);
  });

  it('syncs D+9 beside the previous readings while keeping the screenshot local', async () => {
    const earlier = {at:'2025-02-05T09:30',kind:'live',values:{views:40}};
    const [p] = await savePosts([post('p','Sample','2025-01-28',{checkpoints:[earlier]})]);
    const cutoff = {at:'2025-02-06T00:00',kind:'cutoff',values:{newFollowers:0}};
    const live = {at:'2025-02-06T09:00',kind:'live',values:{views:50}};
    const shot = {id:'p/D+9/test',postId:p.id,stage:'D+9',blob:new Blob(['test'])};
    await putCheckpoint({...p,checkpoints:[...p.checkpoints,cutoff,live],screenshots:[shot.id],
      updatedAt:p.updatedAt+1},[shot],p.updatedAt);
    expect(await getAll('shots')).toHaveLength(1);
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    const [synced] = await listPosts();
    expect(synced.checkpoints).toMatchObject([earlier,cutoff,live]);
    expect(await getAll('shots')).toHaveLength(0);
  });

  it('syncs the dated terms on the right post and propagates removal', async () => {
    const history = [{date:'2026-01-03',terms:[{term:'sample',count:4}]}];
    await savePosts([post('p','Sample','2026-01-01',{searchTraffic:history})]);
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    const [saved] = await listPosts();
    expect(saved.searchTraffic).toEqual(history);
    await savePosts([{...saved,updatedAt:saved.updatedAt+1,searchTraffic:[]}],{touch:false});
    await xhsRound(server,user);
    await freshDevice();
    await xhsRound(server,user);
    expect((await listPosts())[0].searchTraffic).toEqual([]);
  });

  it('syncs independent account snapshots, date corrections and deletions', async () => {
    await changeFollower(null, { date:'2024-01-01', count:82 });
    await xhsRound(server, user);
    await freshDevice();
    await xhsRound(server, user);
    const [old] = await listFollowers();
    expect(old.count).toBe(82);
    await changeFollower(old, { date:'2024-01-03', count:84 });
    await xhsRound(server, user);
    await freshDevice();
    await xhsRound(server, user);
    expect(await listFollowers()).toMatchObject([{date:'2024-01-03',count:84}]);
    await changeFollower((await listFollowers())[0], null);
    await xhsRound(server, user);
    await freshDevice();
    await xhsRound(server, user);
    expect(await listFollowers()).toEqual([]);
    expect(await listPosts()).toEqual([]);
  });

  it('rejects invalid dates, invalid counts, duplicate dates and stale changes atomically', async () => {
    await expect(changeFollower(null, {date:'2024-02-30', count:12})).rejects.toThrow();
    await expect(changeFollower(null, {date:'2024-01-01', count:-1})).rejects.toThrow();
    const one = {date:'2024-01-01', count:0};
    const two = {date:'2024-01-02', count:24};
    await changeFollower(null, one);
    await changeFollower(null, two);
    const [old] = await listFollowers();
    await expect(changeFollower(null, two)).rejects.toThrow();
    await expect(changeFollower(old, two)).rejects.toThrow();
    expect(await listFollowers()).toMatchObject([one, two]);
    await changeFollower(old, { ...one, count: 14 });
    await expect(changeFollower(old, null)).rejects.toThrow();
    expect((await listFollowers())[0].count).toBe(14);
  });

  it('uploads posts, then another device receives them', async () => {
    await savePosts([post('a', 'Seoul day', '2026-01-02')]);
    await xhsRound(server, user);
    expect(server.rows.get('post:a').data.title).toBe('Seoul day');
    expect(await getOutbox()).toEqual([]);

    await freshDevice(); // "the phone"
    await xhsRound(server, user);
    expect((await listPosts()).map((p) => p.title)).toEqual(['Seoul day']);
  });

  it('never uploads device-only meta keys', async () => {
    await setMetaValue('settings', { contentTypes: ['x'] });
    await xhsRound(server, user);
    expect([...server.rows.keys()].some((k) => k.startsWith('meta:local:'))).toBe(false);
    expect(server.rows.has('meta:settings')).toBe(true);
  });

  it('merges the same Excel imported on two devices instead of duplicating', async () => {
    await savePosts([post('pc-1', 'Seoul  Day', '2026-01-02')]);
    await xhsRound(server, user);

    await freshDevice();
    await savePosts([post('phone-1', 'seoul day', '2026-01-02'), post('phone-2', 'Busan', '2026-01-03')]);
    await xhsRound(server, user);
    const ids = (await listPosts()).map((p) => p.id).sort();
    expect(ids).toEqual(['pc-1', 'phone-2']);
    expect([...server.rows.keys()].filter((k) => k.startsWith('post:')).sort()).toEqual(['post:pc-1', 'post:phone-2']);
  });

  it('newer edit wins and deletions travel to the other device', async () => {
    await savePosts([post('a', 'Old', '2026-01-02')]);
    await xhsRound(server, user);
    // Another device edits later.
    const r = server.rows.get('post:a');
    await server.rpc('push_xhs', { rows: [{ kind: 'post', id: 'a', data: { ...r.data, title: 'New' }, updated_at: r.updated_at + 1, deleted: false }] });
    await xhsRound(server, user);
    expect((await listPosts())[0].title).toBe('New');

    await new Promise((res) => setTimeout(res, 5)); // the delete happens later
    await deletePost('a');
    await xhsRound(server, user);
    expect(server.rows.get('post:a').deleted).toBe(true);
    expect(await getAll('posts')).toEqual([]);
  });
});
