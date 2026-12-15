import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ideaChecklist, moveIdeaItem, newIdea, saveIdea, deleteIdea, listIdeas } from '../src/xhs/ideas.js';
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
    writer.update({items:[{text:'early',done:false}]});
    writer.flush();
    const text = '  one\n\n  two\n';
    writer.update({items:[{text,done:false}]});
    expect(await writer.flush()).toBe(true);
    const saved = (await listIdeas()).find(i => i.key === item.key);
    expect(saved.items[0].text).toBe(text);
    expect((await exportAll()).meta.find(row => row.key === item.key).value.items[0].text).toBe(text);
    await deleteIdea(saved);
  });

  it('displays legacy notes without rewriting them or reclassifying new body-only notes', async () => {
    const rows = ['old topic','old\n\nbody'].map((text,i) => ({
      key:'idea:legacy' + i, value:{text}, updatedAt:20 + i
    }));
    await putMany('meta',rows);
    const note = {...newIdea(),items:[{text:'just details',done:false}]};
    await saveIdea(note);
    const items = await listIdeas();
    expect(items).toMatchObject([
      {topic:'',items:[{text:'just details',done:false}]},
      {topic:'',items:[{text:rows[1].value.text,done:false}]},
      {topic:'old topic',items:[{text:'',done:false}]}
    ]);
    expect((await ideaRecords()).filter(r => r.key.startsWith('idea:legacy'))).toEqual(rows);
    for (const item of items) await deleteIdea(item);
  });

  it('keeps open notes first and restores creation order when reopened', async () => {
    const a = {...newIdea(),topic:'A'};
    const b = {...newIdea(),topic:'B',items:[{text:'details\n',done:true}]};
    await saveIdea(a);
    await saveIdea(b);
    expect(await listIdeas()).toEqual([a,b]);
    b.items[0].done = false;
    await saveIdea(b);
    expect(await listIdeas()).toEqual([b,a]);
    await deleteIdea(a);
    await deleteIdea(b);
  });

  it('keeps existing checkbox notes intact and saves multiple items under the same topic', async () => {
    const first = {text:'one\n\ntwo',done:true};
    const second = {text:'three',done:false};
    const key = 'idea:single';
    await putMany('meta',[{key,value:{topic:'A',...first},updatedAt:30}]);
    const [idea] = await listIdeas();
    expect(idea.items).toEqual([first]);
    idea.items.push(second);
    await saveIdea(idea);
    expect(await listIdeas()).toEqual([idea]);
    expect((await exportAll()).meta.find(r => r.key === key).value.items).toEqual([first,second]);
    idea.items.splice(0,1);
    await saveIdea(idea);
    expect(await listIdeas()).toMatchObject([{key,topic:'A',items:[second]}]);
    await deleteIdea(idea);
  });

  it('keeps each remark with its item across filtering, backup, editing and clearing', async () => {
    const idea = newIdea();
    const {key} = idea;
    const remark = '  line 1\n\nline 2\n';
    idea.items = [{text:'A',done:true,remark},{text:'B',done:false}];
    await saveIdea(idea);
    const [saved] = await listIdeas();
    expect(ideaChecklist(saved.items,'done').visible[0].remark).toBe(remark);
    expect((await exportAll()).meta.find(row => row.key === key).value.items).toEqual(idea.items);
    saved.items[1].remark = 'separate';
    saved.items[0].remark = '';
    await saveIdea(saved);
    expect(await listIdeas()).toEqual([saved]);
    await deleteIdea(saved);
  });

  it('filters and counts individual checkboxes without reordering the stored list', () => {
    const items = ['a','b','c','d','e'].map((text,i) => ({text,done:i === 0 || i === 2}));
    const [a,b,c,d,e] = items;
    expect(ideaChecklist(items,'all')).toEqual({all:5,open:3,done:2,visible:[b,d,e,a,c]});
    expect(ideaChecklist(items,'open').visible).toEqual([b,d,e]);
    expect(ideaChecklist(items,'done').visible).toEqual([a,c]);
    a.done = false;
    expect(ideaChecklist(items,'open').visible).toEqual([a,b,d,e]);
    expect(items).toEqual([a,b,c,d,e]);
    const html = ideaCell({topic:'One topic',items},1);
    expect(html.match(/name="topic"/g)).toHaveLength(1);
    expect(html.match(/class="idea-grip"/g)).toHaveLength(5);
    expect(html.match(/type="checkbox"/g)).toHaveLength(5);
    expect(html.match(/name="text"/g)).toHaveLength(5);
    expect(html.match(/name="remark"/g)).toHaveLength(5);
  });

  it('moves whole items within each state and persists manual order through reload and backup', async () => {
    const idea = newIdea();
    const items = ['a','b','c','d','e'].map((text,i) => ({text,done:i%2 === 1,remark:text + '\n\nmore'}));
    const [a,b,c,d,e] = items;
    idea.items = items;
    await saveIdea(idea);
    const writer = draftSaver(idea,record => saveIdea(record),() => {});
    writer.update({items:moveIdeaItem(idea.items,e,0)});
    expect(idea.items).toEqual([e,b,a,d,c]);
    expect(idea.items[0]).toBe(e);
    writer.flush();
    writer.update({items:moveIdeaItem(idea.items,b,1)});
    expect(await writer.flush()).toBe(true);
    expect(items).toEqual([a,b,c,d,e]);
    const [saved] = await listIdeas();
    expect(saved.items).toEqual([e,d,a,b,c]);
    expect(ideaChecklist(saved.items,'all').visible).toEqual([e,a,c,d,b]);
    expect(ideaChecklist(saved.items,'open').visible).toEqual([e,a,c]);
    expect(ideaChecklist(saved.items,'done').visible).toEqual([d,b]);
    expect((await exportAll()).meta.find(r => r.key === idea.key).value.items).toEqual(saved.items);
    await deleteIdea(saved);
  });

  it('ignores out-of-group moves, unrelated items and unchanged positions', () => {
    const items = [false,true,false].map(done => ({text:'same',done}));
    for (const index of [-1,0,2]) expect(moveIdeaItem(items,items[0],index)).toBe(items);
    expect(moveIdeaItem(items,{...items[0]},1)).toBe(items);
    expect(moveIdeaItem(items,items[0],1)[0]).toBe(items[2]);
  });

  it('rejects a stale deletion and keeps both versions of a concurrent edit', async () => {
    const item = newIdea();
    await saveIdea(item);
    const old = structuredClone(item);
    item.items[0].text = 'newer';
    await saveIdea(item);
    await expect(deleteIdea(old)).rejects.toThrow('aborted');
    old.items = [{text:'local draft',remark:'extra',done:true},{text:'more',done:true}];
    old.topic = 'my topic';
    expect(await saveIdea(old)).toBe(true);
    expect(old.key).not.toBe(item.key);
    expect(await listIdeas()).toEqual([item,old]);
  });

  it.each(['ko','zh','en'])('puts ideas first and escapes untrusted free text in %s', lang => {
    applyLang(lang);
    const tabs = planningTabs('ideas');
    expect(tabs.match(/aria-current/g)).toHaveLength(1);
    expect(tabs).toMatch(/aria-current="page" href="#\/ideas".*href="#\/".*href="#\/experiments"/s);
    const cell = ideaCell({topic:'<script>',items:[{done:true,remark:'</textarea><script>extra()</script>',text:'\n\n</textarea><script>bad()</script>'}]},1);
    expect(cell).not.toContain('<script>');
    expect(cell).toContain('&lt;script&gt;extra()');
    expect(cell).toContain('name="topic"');
    expect(cell).toMatch(/type="checkbox"[^>]+checked/);
    expect(cell).toContain('\n\n&lt;/textarea&gt;');
    expect(tabs + cell).not.toContain('ideas.');
  });
});
