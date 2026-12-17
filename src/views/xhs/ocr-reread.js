import { AGES, audienceFromRows, noteNames } from '../../xhs/ocr-note.js';
import { nameChars, nameGuess } from '../../xhs/ocr-ad-parse.js';

/*
 * Second readings of a part of a screenshot (shared by the ad report and the note screens).
 */

/**
 * Crop → enlarge → keep only dark, neutral pixels (text) as black on white: the coloured bar and the
 * grey track of a chart row disappear. `ink0`: how light a pixel may be and still count as text (a
 * higher value keeps the soft edges of thin strokes, which some browsers draw lighter when enlarging).
 */
export function cleanCrop(bmp, x0, y0, x1, y1, scale = 2, ink0 = 150) {
  const w = Math.max(1, Math.round(x1 - x0));
  const h = Math.max(1, Math.round(y1 - y0));
  // The crop is copied pixel for pixel (no browser scaling: browsers smooth an enlargement
  // differently, so the same screenshot read differently on a phone), then judged as text / not
  // text and enlarged here, the same way in every browser.
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sg = src.getContext('2d', { willReadFrequently: true });
  sg.fillStyle = '#fff';
  sg.fillRect(0, 0, w, h);
  sg.drawImage(bmp, Math.round(x0), Math.round(y0), w, h, 0, 0, w, h);
  const a = sg.getImageData(0, 0, w, h).data;
  const inkAt = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const mx = Math.max(a[i], a[i + 1], a[i + 2]);
    const mn = Math.min(a[i], a[i + 1], a[i + 2]);
    inkAt[p] = mx < ink0 && mx - mn < 45 ? 1 : 0; // dark grey/black text; the red bar and grey track are not
  }
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const g = c.getContext('2d', { willReadFrequently: true });
  const out = g.createImageData(c.width, c.height);
  const o = out.data;
  for (let y = 0; y < c.height; y++) {
    const row = Math.min(h - 1, Math.floor(y / scale)) * w;
    for (let x = 0; x < c.width; x++) {
      const v = inkAt[row + Math.min(w - 1, Math.floor(x / scale))] ? 0 : 255;
      const k = (y * c.width + x) * 4;
      o[k] = o[k + 1] = o[k + 2] = v;
      o[k + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return c;
}

/** A share read from a cleaned crop: "7%", "31%", "11.1%"; digits only ("48") when the % was lost. */
export function shareOf(text, { digitsOnly = false } = {}) {
  // Letters read inside a number ("1M1%" for 11%) are dropped; the digits and the % remain.
  const t = String(text ?? '').replace(/[^\d.%]/g, '');
  const m = /(\d{1,3}(?:\.\d)?)%/.exec(t);
  if (m && Number(m[1]) <= 100) return Math.round(Number(m[1]) * 10) / 1000;
  const d = digitsOnly ? /^(\d{1,2}(?:\.\d)?)$/.exec(t) : null;
  return d ? Math.round(Number(d[1]) * 10) / 1000 : null;
}

/** A name read from a cleaned crop; cities only when a known name is in the reading as it is. */
export function nameFromRead(text, sec) {
  const t = String(text ?? '').replace(/[^一-鿿]/g, '');
  if (sec === 'city') return [...noteNames('city')].sort((a, b) => b.length - a.length).find((c) => t.includes(c)) ?? '';
  const g = nameGuess(t, sec, noteNames(sec));
  return g.sure ? g.name : '';
}

/**
 * Note audience charts (age, city, city tier, interest): rows whose name or share was not read are
 * cut out of the screenshot and read again, a few times at different sizes, the name also limited to
 * the characters of the known names. Only a known name is taken. Rebuilds extras.audience.city /
 * interest and fills a missing age share. Returns the lines read (for "인식 원문 복사").
 */
export async function refineNoteAudience(extras, sources) {
  const rows = (extras?.rows ?? []).filter((r) => !r.name || r.value == null);
  const log = [];
  if (!rows.length || typeof document === 'undefined') return log;
  const { recognizeLine } = await import('../../xhs/ocr-engine.js');
  const bitmaps = new Map();
  const bitmapOf = async (i) => {
    if (!bitmaps.has(i)) {
      const src = sources[i];
      const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src;
      bitmaps.set(i, await createImageBitmap(blob));
    }
    return bitmaps.get(i);
  };
  for (const r of rows) {
    const bmp = await bitmapOf(r.img).catch(() => null);
    if (!bmp) continue;
    const W = bmp.width;
    const y0 = Math.max(0, r.y0 - 8);
    const y1 = Math.min(bmp.height, r.y1 + 8);
    if (!r.name && r.sec !== 'age') {
      const chars = nameChars(r.sec, noteNames(r.sec));
      for (const [scale, ink, only] of [[2, 150, ''], [3, 150, ''], [1, 150, ''], [2, 190, ''], [2, 150, chars], [3, 190, chars], [1, 190, chars]]) {
        const read = await recognizeLine(cleanCrop(bmp, W * 0.04, y0, W * 0.25, y1, scale, ink), { chars: only }).catch(() => null);
        const name = nameFromRead(read?.text, r.sec);
        log.push(`${r.sec} y${r.y0} name x${scale}/${ink}${only ? '/chars' : ''}: "${read?.text ?? ''}" → ${name || '-'}`);
        if (name) {
          r.name = name;
          break;
        }
      }
    }
    if (r.value == null && (r.name || r.sec === 'age')) {
      for (const [scale, ink, digits] of [[2, 150, false], [3, 190, true], [2, 150, true], [1, 150, true]]) {
        const read = await recognizeLine(cleanCrop(bmp, W * 0.8, y0, W, y1, scale, ink), { digits }).catch(() => null);
        const v = shareOf(read?.text, { digitsOnly: digits });
        log.push(`${r.sec} ${r.name} share x${scale}/${ink}${digits ? '/digits' : ''}: "${read?.text ?? ''}" → ${v ?? '-'}`);
        if (v != null) {
          r.value = v;
          r.reread = true;
          break;
        }
      }
    }
  }
  extras.audience.city = audienceFromRows(extras.rows, 'city');
  extras.audience.interest = audienceFromRows(extras.rows, 'interest');
  // Age: a re-read share is kept only when the five then add up to 100% (±1 for rounding).
  const age = { ...extras.audience.age };
  for (const r of extras.rows.filter((x) => x.sec === 'age' && x.reread && AGES.includes(x.name))) age[r.name] ??= r.value;
  const total = Object.values(age).reduce((a, b) => a + b, 0);
  if (AGES.every((a) => age[a] != null) && Math.abs(total - 1) <= 0.021) extras.audience.age = age;
  return log;
}

// On narrow screenshots the engine may treat the two counts below 评论 / 收藏
// as one unreadable word. Retry just those two boxes, keeping the original lines intact.
export async function rereadChannelCounts(lines, readBox) {
  const text = line => line.words.map(w => w.text).join('').replace(/\s/g,'');
  let detail = false;
  for (let i = 0; i < lines.length - 1; i++) {
    const label = text(lines[i]);
    if (label.includes('渠道详细')) detail = true;
    if (/搜索热词|观众画像|性别分布/.test(label)) detail = false;
    if (!detail || label !== '评论收藏') continue;
    const next = lines[i+1];
    if (next.words.length !== 1 || /\d/.test(text(next))) continue;
    const box = next.words[0].bbox;
    const left = lines[i].words[0]?.bbox?.x0;
    const right = lines[i].words.find(w => w.text.includes('收'))?.bbox?.x0;
    const gap = right - left;
    if (!box || !(gap > 100) || Math.abs(box.x0-left) > 50 || box.x1 < right) continue;
    const pad = Math.round(gap * 0.032);
    const words = [];
    for (const x of [left,right]) {
      const bbox = {x0:x-pad,x1:x-pad+Math.round(gap/2),y0:box.y0-10,y1:box.y1+11};
      const result = await readBox(bbox);
      const digits = result?.text?.trim();
      if (!(result?.confidence >= 65) || !/^\d{1,7}$/.test(digits)) break;
      words.push({text:digits,confidence:result.confidence,bbox});
    }
    if (words.length === 2) {
      const copy = lines.slice();
      copy[i+1] = { ...next, words, text:words.map(w=>w.text).join(' ') };
      return copy;
    }
  }
  return lines;
}

export async function channelLines(lines, file) {
  let bmp;
  try {
    return await rereadChannelCounts(lines, async ({x0,y0,x1,y1}) => {
      const { recognizeLine } = await import('../../xhs/ocr-engine.js');
      bmp ??= await createImageBitmap(file);
      return recognizeLine(cleanCrop(bmp,x0,y0,x1,y1), { digits:true });
    });
  } catch {
    return lines;
  } finally {
    bmp?.close?.();
  }
}
