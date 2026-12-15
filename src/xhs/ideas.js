import { uid, now } from '../lib/ids.js';
import { ideaRecords, putMany, deleteOne } from './db.js';
import { notifyChanged } from './store.js';

export function newIdea() {
  return { key:'idea:' + uid(), text:'', createdAt:now() };
}

export async function listIdeas() {
  return (await ideaRecords())
    .filter(row => typeof row.value?.text === 'string')
    .map(({key,value,updatedAt}) => ({ key, text:value.text, createdAt:value.createdAt ?? updatedAt, updatedAt }))
    .sort((a,b) => b.createdAt - a.createdAt || a.key.localeCompare(b.key));
}

// One synced meta record per idea. Keep the draft if a newer revision arrived during typing.
export async function saveIdea(idea, origin) {
  const write = async ({key,text,createdAt,updatedAt}) => {
    const at = now();
    await putMany('meta', [{key, value:{text,createdAt}, updatedAt:at}], new Map([[key,updatedAt]]));
    Object.assign(idea,{key,createdAt,updatedAt:at});
  };
  let copied = false;
  try {
    await write(idea);
  } catch (err) {
    if (err.message !== 'aborted') throw err;
    await write({...newIdea(),text:idea.text});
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
