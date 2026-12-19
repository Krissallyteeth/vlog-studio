import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { getAll, putMany, replaceStores, setMetaValue } from '../src/xhs/db.js';
import { backupShots, bindLegacyShots, listShots, ownShot, readShot, removeShot, screenshotsRound, setShotSession } from '../src/xhs/shot-sync.js';

function fakeServer() {
  const rows = [];
  const server = {
    rows, reads: 0, inserts: 0,
    from(name) {
      expect(name).toBe('xhs_screenshots');
      let found = rows, patch;
      const q = {
        select(columns) { if (columns === 'payload') server.reads++; return q; },
        eq(k,v) { found = found.filter(r => r[k] === v); return q; },
        order() { return q; },
        range(a,b) { return { data: found.slice(a,b+1).map(({ payload, ...r }) => r) }; },
        update(value) { patch = value; return q; },
        single() {
          if (patch) Object.assign(found[0], patch, { nbytes: null });
          return { data: found[0] };
        },
        insert(row) {
          server.inserts++;
          if (server.fail) return { error: { code: 'offline' } };
          rows.push({ ...row, nbytes: (row.payload.length - 2) / 2 });
          return {};
        },
      };
      return q;
    },
  };
  return server;
}

let client;
const sample = () => ({ id: 'local', stage: 'D+7', postId: 'p', createdAt: 1, name: 'sample.png',
  blob: new Blob([Uint8Array.from([0,127,255])], { type: 'image/png' }), text: 'local OCR' });

beforeEach(async () => {
  await replaceStores({ shots: [], meta: [], posts: [{ id: 'p' }] });
  client = fakeServer();
  setShotSession(client, 'one');
});

it('uploads legacy blobs once, checks metadata and loads original bytes on another device', async () => {
  await putMany('shots', [sample(), { ...sample(), id: 'duplicate' }]);
  await bindLegacyShots('one');
  await screenshotsRound('one');
  await screenshotsRound('one');
  expect(client.inserts).toBe(1);
  expect(client.rows[0].payload).toBe('\\x007fff');
  expect(client.rows[0]).not.toHaveProperty('text');
  expect(await listShots()).toHaveLength(1);
  await replaceStores({ shots: [] });
  setShotSession(client, 'one');
  await screenshotsRound('one');
  const [photo] = await listShots();
  expect(photo.cloud).toBe(true);
  expect(client.reads).toBe(0);
  expect([...new Uint8Array(await (await readShot(photo)).arrayBuffer())]).toEqual([0,127,255]);
  expect((await backupShots(blob => blob.size))[0]).not.toHaveProperty('owner');
  client.rows[0].payload = '\\x007ffe';
  await expect(readShot(photo)).rejects.toThrow(/checksum/);
  await expect(backupShots(blob => blob.size)).rejects.toThrow();
});

it('never transfers a previous account’s screenshots to a new login', async () => {
  await setMetaValue('local:syncUser','two');
  await putMany('shots',[sample()]);
  await bindLegacyShots('one');
  await screenshotsRound('one');
  expect(client.inserts).toBe(0);
  expect(await listShots()).toHaveLength(0);
  setShotSession(client,'two');
  await screenshotsRound('two');
  expect(client.rows[0].user_id).toBe('two');
  setShotSession(null, null);
  expect(await listShots()).toHaveLength(0);
});

it('retries without losing local images and respects deletion on stale devices', async () => {
  const file = ownShot({ ...sample(), stage:'ad' });
  await putMany('shots',[file]);
  client.fail = true;
  await expect(screenshotsRound('one')).rejects.toThrow();
  expect((await listShots())[0].cloud).toBeFalsy();
  client.fail = false;
  await screenshotsRound('one');
  expect((await listShots())[0].cloud).toBe(true);
  await removeShot(file.id);
  expect(await getAll('shots')).toHaveLength(0);
  await putMany('shots',[file]);
  await screenshotsRound('one');
  expect(client.rows[0].payload).toBeNull();
  expect(await listShots()).toHaveLength(0);
});

it('keeps distinct dates and uses all pages without downloading image bodies', async () => {
  await putMany('shots',[ownShot(sample()), ownShot({...sample(),id:'second',stage:'d2'})]);
  await screenshotsRound('one');
  expect(client.rows).toHaveLength(2);
  for (let n=0;n<260;n++) client.rows.push({...client.rows[0],id:'r'+n,stage:'test'+n});
  await screenshotsRound('one');
  expect(await listShots()).toHaveLength(262);
  expect(client.reads).toBe(0);
});
