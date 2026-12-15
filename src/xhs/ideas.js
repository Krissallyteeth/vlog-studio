import { uid, now } from '../lib/ids.js';
import { ideaRecords, putMany, deleteOne } from './db.js';
import { notifyChanged } from './store.js';

export function newIdea() {
  return { key:'idea:' + uid(), topic:'', text:'', done:false, createdAt:now() };
}

export function compareIdeas(a,b) {
  return Number(a.done) - Number(b.done) || b.createdAt - a.createdAt || a.key.localeCompare(b.key);
}

export async function listIdeas() {
  return (await ideaRecords())
    .filter(row => typeof row.value?.text === 'string')
    .map(({key,value,updatedAt}) => {
      // Display legacy one-line notes as topics without rewriting stored records.
      const legacyTitle = typeof value.topic !== 'string' && !/[\r\n]/.test(value.text);
      return {
        key, topic:legacyTitle ? value.text : value.topic ?? '', text:legacyTitle ? '' : value.text,
        done:value.done === true, createdAt:value.createdAt ?? updatedAt, updatedAt
      };
    })
    .sort(compareIdeas);
}

// One synced meta record per idea. Keep the draft if a newer revision arrived during typing.
export async function saveIdea(idea, origin) {
  const write = async ({key,topic,text,done,createdAt,updatedAt}) => {
    const at = now();
    await putMany('meta', [{key, value:{topic,text,done,createdAt}, updatedAt:at}], new Map([[key,updatedAt]]));
    Object.assign(idea,{key,createdAt,updatedAt:at});
  };
  let copied = false;
  try {
    await write(idea);
  } catch (err) {
    if (err.message !== 'aborted') throw err;
    await write({...newIdea(),topic:idea.topic,text:idea.text,done:idea.done});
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
