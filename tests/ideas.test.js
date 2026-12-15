import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { newIdea, saveIdea, deleteIdea, listIdeas } from '../src/xhs/ideas.js';
import { putMany, ideaRecords } from '../src/xhs/db.js';
import { exportAll } from '../src/xhs/store.js';
import { draftSaver } from '../src/data/draft-saver.js';
import { ideaCell } from '../src/views/ideas.js';
import { planningTabs } from '../src/ui/layout.js';
import { applyLang } from '../src/i18n/index.js';

describe('content ideas', () => {
  it('keeps rapid edits and their whitespace in the existing backup', async () => {
    const item = newIdea();
    const writer = draftSaver(item,record => saveIdea(record),() => {});
    writer.update({text:'early'});
    writer.flush();
    const text = '  one\n\n  two\n';
    writer.update({text});
    expect(await writer.flush()).toBe(true);
    const saved = (await listIdeas()).find(i => i.key === item.key);
    expect(saved.text).toBe(text);
    expect((await exportAll()).meta.find(row => row.key === item.key).value.text).toBe(text);
    await deleteIdea(saved);
  });

  it('displays legacy notes without rewriting them or reclassifying new body-only notes', async () => {
    const rows = ['old topic','old\n\nbody'].map((text,i) => ({
      key:'idea:legacy' + i, value:{text}, updatedAt:20 + i
    }));
    await putMany('meta',rows);
    const note = {...newIdea(),text:'just details'};
    await saveIdea(note);
    const items = await listIdeas();
    expect(items).toMatchObject([
      {topic:'',text:'just details',done:false},
      {topic:'',text:rows[1].value.text,done:false},
      {topic:'old topic',text:'',done:false}
    ]);
    expect((await ideaRecords()).filter(r => r.key.startsWith('idea:legacy'))).toEqual(rows);
    for (const item of items) await deleteIdea(item);
  });

  it('keeps open notes first and restores creation order when reopened', async () => {
    const a = {...newIdea(),topic:'A'};
    const b = {...newIdea(),topic:'B',text:'details\n',done:true};
    await saveIdea(a);
    await saveIdea(b);
    expect(await listIdeas()).toEqual([a,b]);
    b.done = false;
    await saveIdea(b);
    expect(await listIdeas()).toEqual([b,a]);
    await deleteIdea(a);
    await deleteIdea(b);
  });

  it('rejects a stale deletion and keeps both versions of a concurrent edit', async () => {
    const item = newIdea();
    await saveIdea(item);
    const old = {...item};
    item.text = 'newer';
    await saveIdea(item);
    await expect(deleteIdea(old)).rejects.toThrow('aborted');
    old.text = 'local draft';
    old.topic = 'my topic';
    old.done = true;
    expect(await saveIdea(old)).toBe(true);
    expect(old.key).not.toBe(item.key);
    expect(await listIdeas()).toEqual([item,old]);
  });

  it.each(['ko','zh','en'])('puts ideas first and escapes untrusted free text in %s', lang => {
    applyLang(lang);
    const tabs = planningTabs('ideas');
    expect(tabs.match(/aria-current/g)).toHaveLength(1);
    expect(tabs).toMatch(/aria-current="page" href="#\/ideas".*href="#\/".*href="#\/experiments"/s);
    const cell = ideaCell({topic:'<script>',done:true,text:'\n\n</textarea><script>bad()</script>'},1);
    expect(cell).not.toContain('<script>');
    expect(cell).toContain('name="topic"');
    expect(cell).toMatch(/type="checkbox"[^>]+checked/);
    expect(cell).toContain('\n\n&lt;/textarea&gt;');
    expect(tabs + cell).not.toContain('ideas.');
  });
});
