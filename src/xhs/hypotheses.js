import { uid, now } from '../lib/ids.js';
import { addDays, isValidDate } from '../lib/dates.js';
import { hypothesisRecords, putMany, deleteOne } from './db.js';
import { stageFromDates, notifyChanged } from './store.js';
import { chinaDay } from './decisions.js';

// Only explicitly marked lines are hypotheses. Never copy them into another record:
// editing or deleting the original note changes the index on the next render.
const marker = /^(?:\[(?:가설|假设|hypothesis)(?:\s*\d+)?(?:\s*[·:：-]\s*([^\]]+))?\]|(?:가설|假设|hypothesis)\s*[:：])\s*(.+)$/i;
const observation = /^(?:\[(?:관찰|观察|observation)\]|(?:관찰|观察|observation)\s*[:：])\s*(.+)$/i;

export function hypothesisList(posts, records) {
  const byId = new Map(posts.map(p => [p.id, p]));
  const entries = [];
  for (const { key, value, updatedAt } of records) {
    if (!isValidDate(value?.date) || typeof value.text !== 'string' || !value.text.trim()) continue;
    entries.push({ key, updatedAt, date:value.date, text:value.text, post:byId.get(value.postId),
      evidence:String(value.evidence ?? ''), order:Number(value.createdAt) || 0 });
  }
  for (const post of posts) {
    function read(note, date, stage = '', checkpoint = false) {
      const lines = String(note ?? '').split(/\r?\n/).map(line => line.trim());
      const evidence = lines.map(line => line.match(observation)?.[1]).filter(Boolean).join('\n');
      for (const line of lines) {
        const match = line.match(marker);
        if (!match || !match[2].trim()) continue;
        entries.push({ post, date, stage, checkpoint, label:match[1]?.trim(), text:match[2].trim(), evidence, order:0 });
      }
    }
    for (const field of ['experimentNote','improvementNote','nextExperimentNote']) read(post[field],post.date);
    for (const day of [1,2]) read(post.stageNotes?.['d'+day],addDays(post.date,day),'D+'+day);
    for (const point of post.checkpoints ?? []) {
      read(point.note,point.at.slice(0,10),stageFromDates(post.date,point.at),true);
    }
  }
  return entries.sort((a,b) => String(b.date ?? '').localeCompare(a.date ?? '') || b.order - a.order);
}

export async function listHypotheses(posts) {
  return hypothesisList(posts,await hypothesisRecords());
}

const editable = row => row?.key?.startsWith('hypothesis:') && Number.isFinite(row.updatedAt);
export async function saveHypothesis(previous, {text, evidence = '', postId = ''}) {
  if (!text.trim() || (previous && !editable(previous))) throw new Error('Invalid hypothesis');
  const key = previous?.key ?? 'hypothesis:' + uid();
  const updatedAt = now();
  const value = { text:text.trim(), evidence:evidence.trim(), postId,
    date:previous?.date ?? chinaDay(updatedAt), createdAt:previous?.order ?? updatedAt };
  await putMany('meta', [{key,value,updatedAt}], new Map([[key,previous?.updatedAt]]));
  notifyChanged();
}

export async function deleteHypothesis(row) {
  if (!editable(row)) throw new Error('Invalid hypothesis');
  await deleteOne('meta',row.key,row.updatedAt);
  notifyChanged();
}
