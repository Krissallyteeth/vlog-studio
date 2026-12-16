import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { applyLang } from '../src/i18n/index.js';
import { normalizeSearchTraffic, searchReading } from '../src/xhs/search-traffic.js';
import { searchTrafficHtml } from '../src/views/xhs/search-traffic.js';
import { exportAll, getPost, importAll, normalizePost, savePosts } from '../src/xhs/store.js';

const date = '2026-01-01';
const term = (term,count) => ({term,count});
const first = searchReading(date,[term(' A ',2),term('B',6),term('C',6),term('D',0),term(' ',null)]);
const next = searchReading('2026-01-03',[term('A',3)]);

describe('search traffic readings', () => {
  it('keeps ties in display order and distinguishes blanks, zero and missing reports', () => {
    expect(first.terms).toEqual([term('B',6),term('C',6),term('A',2),term('D',0)]);
    expect(normalizePost({}).searchTraffic).toEqual([]);
    expect(normalizeSearchTraffic([first,null,next,first])).toEqual([next,first]);
    expect(normalizeSearchTraffic([{date,terms:[term('A',null)]}])).toEqual([]);
  });
  it('rejects invalid dates, repeats, missing pairs, excess rows and invalid counts', () => {
    expect(searchReading('2026-02-30',first.terms).error).toBe('dateError');
    expect(searchReading(date,[term('A',1),term(' A ',2)]).error).toBe('repeat');
    for (const rows of [[],[term('',0)],[term('A',null)],[term('A',-1)],[term('A',1.5)],
      [term('A','2')],Array.from('abcdef',key => term(key,1))]) {
      expect(searchReading(date,rows).error).toBe('pairError');
    }
  });
  it('preserves separate dates through post edits, backups and restore', async () => {
    const [post] = await savePosts([{date,searchTraffic:[first,next]}]);
    const snapshot = await exportAll();
    await savePosts([{...post,searchTraffic:[]}]);
    await importAll(snapshot,'replace');
    const restored = await getPost(post.id);
    expect(restored.searchTraffic).toEqual([next,first]);
    await savePosts([{...restored,memo:'edit'}]);
    expect((await getPost(post.id)).searchTraffic).toEqual([next,first]);
  });
  it.each(['ko','zh','en'])('renders each report separately and escapes input in %s',lang => {
    applyLang(lang);
    const html = searchTrafficHtml({date,searchTraffic:[next,searchReading(date,[term('<b>test</b>',0)])]});
    expect(html).toContain('D+2');
    expect(html).toContain('&lt;b&gt;test&lt;/b&gt;');
    expect(html).not.toContain('NaN');
    expect(html.indexOf(next.date)).toBeLessThan(html.indexOf(date));
    expect(html + searchTrafficHtml({date})).not.toContain('trafficTerms.');
  });
});
