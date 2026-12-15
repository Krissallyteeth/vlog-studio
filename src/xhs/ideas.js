import { uid, now } from '../lib/ids.js';
import { ideaRecords, putMany, deleteOne } from './db.js';
import { notifyChanged } from './store.js';

export function newIdeaItem() {
  return {text:'',remark:'',done:false};
}

export function newIdea() {
  return {key:'idea:' + uid(), topic:'', items:[newIdeaItem()], createdAt:now()};
}

export function compareIdeas(a,b) {
  const complete = idea => idea.items.every(item => item.done);
  return Number(complete(a)) - Number(complete(b)) || b.createdAt - a.createdAt || a.key.localeCompare(b.key);
}

// Reorder only the slots in the dragged item's group. Hidden rows keep their positions.
export function moveIdeaItem(items,item,to) {
  const group = items.filter(entry => entry.done === item.done);
  const from = group.indexOf(item);
  if (from < 0 || from === to || !Number.isInteger(to) || to < 0 || to >= group.length) return items;
  group.splice(from,1);
  group.splice(to,0,item);
  let i = 0;
  return items.map(entry => entry.done === item.done ? group[i++] : entry);
}

// Display completed items last without rewriting the manual order.
export function ideaChecklist(items,filter) {
  const open = items.filter(item => !item.done);
  const done = items.filter(item => item.done);
  return {
    all:items.length, open:open.length, done:done.length,
    visible:filter === 'open' ? open : filter === 'done' ? done : [...open,...done]
  };
}

export async function listIdeas() {
  const ideas = [];
  for (const {key,value,updatedAt} of await ideaRecords()) {
    const base = {key,createdAt:value?.createdAt ?? updatedAt,updatedAt};
    const topic = typeof value?.topic === 'string' ? value.topic : '';
    if (Array.isArray(value?.items) && value.items.length &&
        value.items.every(item => typeof item?.text === 'string' && typeof item.done === 'boolean')) {
      ideas.push({...base,topic,items:value.items});
    } else if (typeof value?.text === 'string') {
      // Both legacy formats are displayed as one item without rewriting storage.
      const titleOnly = typeof value.topic !== 'string' && !/[\r\n]/.test(value.text);
      ideas.push({...base,topic:titleOnly ? value.text : topic,
        items:[{text:titleOnly ? '' : value.text,done:value.done === true}]});
    }
  }
  return ideas.sort(compareIdeas);
}

// One synced record per topic. Snapshot mutable items before an asynchronous write.
export async function saveIdea(idea, origin) {
  const write = async ({key,createdAt,updatedAt}) => {
    const at = now();
    const value = {topic:idea.topic, items:idea.items.map(item => ({...item})), createdAt};
    await putMany('meta', [{key,value,updatedAt:at}], new Map([[key,updatedAt]]));
    Object.assign(idea,{key,createdAt,updatedAt:at});
  };
  let copied = false;
  try {
    await write(idea);
  } catch (err) {
    if (err.message !== 'aborted') throw err;
    await write(newIdea());
    copied = true;
  }
  notifyChanged(origin);
  return copied;
}

export async function deleteIdea(idea,origin) {
  if (idea.updatedAt === undefined) return;
  await deleteOne('meta', idea.key, idea.updatedAt);
  notifyChanged(origin);
}
