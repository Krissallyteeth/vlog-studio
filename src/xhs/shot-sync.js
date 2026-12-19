import { deleteOne, getAll, getMetaValue, putMany } from './db.js';

const TABLE = 'xhs_screenshots';
const COLUMNS = 'id,post_id,stage,point_key,name,created_at,mime,sha256,nbytes';
const PAGE = 250;
let session = null;
const listeners = new Set();
const changed = () => listeners.forEach(fn => fn());
export function onShotsChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setShotSession(client, owner) {
  session = owner ? { client, owner, rows: new Map(), hashes: new Map(), ready: false } : null;
  changed();
}

const key = (postId, stage, hash) => JSON.stringify([postId, stage, hash]);
const assertCurrent = ctx => {
  if (session !== ctx) throw new Error('Screenshot session changed');
};
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
const digest = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
async function fingerprint(ctx, shot) {
  const previous = ctx.hashes.get(shot.id);
  if (previous && previous.createdAt === shot.createdAt && previous.size === shot.blob.size) return previous.hash;
  const hash = await digest(await shot.blob.arrayBuffer());
  ctx.hashes.set(shot.id, { hash, createdAt: shot.createdAt, size: shot.blob.size });
  return hash;
}

// Stamp new images at write time. Never copy an account id out of a backup.
export function ownShot(shot) {
  return { ...shot, owner: session?.owner ?? null };
}

async function catalogue(ctx) {
  const rows = new Map();
  for (;;) {
    const start = rows.size;
    const { data, error } = await ctx.client.from(TABLE).select(COLUMNS)
      .eq('user_id', ctx.owner).order('id').range(start, start + PAGE - 1);
    assertCurrent(ctx);
    if (error) throw error;
    for (const row of data) rows.set(row.id, row);
    if (data.length < PAGE) break;
    if (rows.size <= start) throw new Error('Incomplete screenshot list');
  }
  return rows;
}

function publish(ctx, rows) {
  assertCurrent(ctx);
  const different = !ctx.ready || rows.size !== ctx.rows.size ||
    [...rows].some(([id,r]) => r.nbytes !== ctx.rows.get(id)?.nbytes || r.sha256 !== ctx.rows.get(id)?.sha256);
  ctx.rows = rows;
  ctx.ready = true;
  if (different) changed();
}

function byHash(rows) {
  return new Map([...rows.values()].map(r => [key(r.post_id, r.stage, r.sha256), r]));
}

// Bind older device-only images before the records sync changes local:syncUser.
export async function bindLegacyShots(owner) {
  const ctx = session;
  if (ctx?.owner !== owner) return;
  const previous = await getMetaValue('local:syncUser');
  const unbound = (await getAll('shots')).filter(s => !s.owner);
  assertCurrent(ctx);
  if (unbound.length) await putMany('shots', unbound.map(s => ({ ...s, owner: previous || owner })));
}

// The table enforces both the digest and account ownership. Read back metadata before
// showing the cloud badge. A failed insert leaves the local blob available for retry.
export async function screenshotsRound(owner) {
  const ctx = session;
  if (ctx?.owner !== owner) return;
  const rows = await catalogue(ctx);
  publish(ctx, rows);
  const index = byHash(rows);
  const posts = new Set((await getAll('posts')).map(p => p.id));
  let dirty = false, failed = false;
  for (const shot of await getAll('shots')) {
    if (!shot.blob || shot.owner !== owner || !posts.has(shot.postId)) continue;
    try {
      const hash = await fingerprint(ctx, shot);
      const k = key(shot.postId, shot.stage, hash);
      if (index.has(k) || rows.get(shot.id)?.nbytes === null) continue;
      const bytes = new Uint8Array(await shot.blob.arrayBuffer());
      const chunks = [];
      for (let i = 0; i < bytes.length; i += 32768) chunks.push(hex(bytes.subarray(i, i + 32768)));
      assertCurrent(ctx);
      // Older checkpoints sometimes used the original's id for a compressed copy.
      const id = rows.has(shot.id) ? [shot.postId, shot.stage, hash].join('/') : shot.id;
      const { error } = await ctx.client.from(TABLE).insert({
        user_id: owner, id, post_id: shot.postId, stage: shot.stage, name: shot.name || '',
        point_key: shot.pointKey || null, created_at: shot.createdAt || Date.now(),
        mime: shot.blob.type, payload: '\\x' + chunks.join(''), sha256: hash,
      });
      if (error && error.code !== '23505') throw error;
      index.set(k, true);
      dirty = true;
    } catch {
      assertCurrent(ctx);
      failed = true;
    }
  }
  if (dirty) {
    const after = await catalogue(ctx);
    publish(ctx, after);
    const confirmed = byHash(after);
    for (const [k, v] of index) if (v === true && !confirmed.get(k)?.nbytes) failed = true;
  }
  if (failed) throw new Error('Screenshot upload incomplete');
}

export async function listShots({ refresh = false } = {}) {
  const ctx = session;
  if (refresh && ctx) publish(ctx, await catalogue(ctx));
  const local = (await getAll('shots')).filter(s => s.blob && (!s.owner || s.owner === ctx?.owner));
  if (session !== ctx) return listShots({ refresh });
  if (!ctx?.ready) return local;
  const index = byHash(ctx.rows);
  const result = new Map();
  for (const r of ctx.rows.values()) {
    if (r.nbytes == null) continue;
    result.set(r.id, {
      id: r.id, postId: r.post_id, stage: r.stage, pointKey: r.point_key, name: r.name,
      createdAt: Number(r.created_at), sizeBytes: r.nbytes, cloud: true, sha256: r.sha256,
    });
  }
  for (const s of local) {
    if (ctx.rows.get(s.id)?.nbytes === null) continue;
    const r = index.get(key(s.postId, s.stage, await fingerprint(ctx, s)));
    if (!r) {
      if (!result.has(s.id)) result.set(s.id, s);
    } else if (r.nbytes != null) {
      const entry = result.get(r.id);
      result.set(r.id, { ...s, ...entry, blob: s.blob, localIds: [...(entry.localIds || []), s.id] });
    }
  }
  if (session !== ctx) return listShots({ refresh });
  return [...result.values()];
}

export async function readShot(shot) {
  const ctx = session;
  if (!shot || (shot.owner && shot.owner !== ctx?.owner)) throw new Error('Screenshot unavailable');
  if (shot.blob) return shot.blob;
  if (!ctx || !shot.cloud) throw new Error('Screenshot offline');
  const { data, error } = await ctx.client.from(TABLE).select('payload')
    .eq('user_id', ctx.owner).eq('id', shot.id).single();
  if (error || !data?.payload?.startsWith('\\x')) throw new Error('Screenshot unavailable');
  const r = ctx.rows.get(shot.id);
  const bytes = new Uint8Array(r.nbytes);
  if (data.payload.length !== 2 + 2 * bytes.length) throw new Error('Incomplete screenshot');
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(data.payload.slice(2 + i*2, 4 + i*2), 16);
  if (await digest(bytes) !== r.sha256) throw new Error('Screenshot checksum mismatch');
  assertCurrent(ctx);
  return new Blob([bytes], { type: r.mime });
}

export async function removeShot(id) {
  const ctx = session;
  const shot = (await listShots({ refresh: true })).find(s => s.id === id);
  assertCurrent(ctx);
  if (!shot) throw new Error('Screenshot unavailable');
  if (shot.cloud) {
    const { error, data } = await ctx.client.from(TABLE).update({ payload: null })
      .eq('user_id', ctx.owner).eq('id', id).select('id').single();
    assertCurrent(ctx);
    if (error || data?.id !== id) throw new Error('Screenshot deletion failed');
    ctx.rows.set(id, { ...ctx.rows.get(id), nbytes: null });
  }
  const ids = new Set([id, ...(shot.localIds || [])]);
  for (const localId of shot.localIds || (shot.cloud ? [] : [id])) await deleteOne('shots', localId);
  changed();
  return ids;
}

export async function backupShots(toDataUrl) {
  const ctx = session;
  const output = [];
  for (const s of await listShots({ refresh: true })) {
    const { owner, localIds, cloud, sizeBytes, sha256, ...item } = s;
    output.push({ ...item, blob: await toDataUrl(await readShot(s)) });
  }
  assertCurrent(ctx);
  return output;
}
