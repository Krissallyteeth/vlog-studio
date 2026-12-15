import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { newIdea, saveIdea, deleteIdea, listIdeas } from '../src/xhs/ideas.js';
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

  it('rejects a stale deletion and keeps both versions of a concurrent edit', async () => {
    const item = newIdea();
    await saveIdea(item);
    const old = {...item};
    item.text = 'newer';
    await saveIdea(item);
    await expect(deleteIdea(old)).rejects.toThrow('aborted');
    old.text = 'local draft';
    expect(await saveIdea(old)).toBe(true);
    expect(old.key).not.toBe(item.key);
    expect(await listIdeas()).toEqual([old,item]);
  });

  it.each(['ko','zh','en'])('puts ideas first and escapes untrusted free text in %s', lang => {
    applyLang(lang);
    const tabs = planningTabs('ideas');
    expect(tabs.match(/aria-current/g)).toHaveLength(1);
    expect(tabs).toMatch(/aria-current="page" href="#\/ideas".*href="#\/".*href="#\/experiments"/s);
    const cell = ideaCell({text:'\n\n</textarea><script>bad()</script>'},1);
    expect(cell).not.toContain('<script>');
    expect(cell).toContain('\n\n&lt;/textarea&gt;');
    expect(tabs + cell).not.toContain('ideas.');
  });
});
