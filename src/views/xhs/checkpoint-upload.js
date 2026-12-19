import { t } from '../../i18n/index.js';
import { esc, toast } from '../../ui/dom.js';
import { addDays } from '../../lib/dates.js';
import { now } from '../../lib/ids.js';
import { listShots, ownShot, readShot } from '../../xhs/shot-sync.js';
import { putCheckpoint } from '../../xhs/db.js';
import { chinaDay } from '../../xhs/decisions.js';
import { checkpointDays, counts, fields, normalizePoints, percents, pointKey } from '../../xhs/checkpoints.js';
import { normalizePost, notifyChanged, stageFromDates } from '../../xhs/store.js';
import { extractMetrics, mergeResults, confirmByPeer } from '../../xhs/ocr-parse.js';
import { metricLines, noteExtras } from '../../xhs/ocr-note.js';

const live = ['views','likes','comments','favorites','shares','danmaku'];
const groups = {cutoff:fields.filter(k => !live.includes(k)), live};
const say = (key, vars) => esc(t(key,vars));

function review(kind) {
  const inputs = groups[kind].map(k => '<label class="field"><span class="field-label">'+say('m.'+k)+(percents.includes(k)?' (%)':'')+'</span><input class="input" name="'+k+'" type="number" min="0" step="'+(counts.includes(k)?'1':'any')+'" '+(percents.includes(k)?'max="100"':'')+'></label>').join('');
  return '<fieldset class="rounded-lg border border-line p-3"><legend class="font-semibold">'+say('br.'+kind)+'</legend><label class="field"><span class="field-label">'+say('br.at')+'</span><input class="input" name="'+kind+'" type="time" '+(kind==='cutoff'?'value="00:00"':'')+'></label><div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">'+inputs+'</div></fieldset>';
}

export function checkpointUploadHtml() {
  return '<form data-checkpoint-upload class="mt-3 grid gap-3 rounded-lg border border-line p-3">'+
    '<h4 class="font-semibold">'+say('br.photoTitle')+'</h4><select class="input" name="day" aria-label="'+say('ocr.stage')+'"></select>'+
    '<div data-drop tabindex="0" class="grid gap-2 rounded-lg border-2 border-dashed border-line p-4"><p class="text-sm">'+say('ocr.pickHint')+'</p><label class="btn btn-secondary w-fit">'+say('ocr.pick')+'<input class="sr-only" type="file" name="captures" accept="image/*" multiple></label><div data-thumbs class="flex flex-wrap gap-2"></div></div>'+
    '<button class="btn btn-secondary w-fit" data-read type="button" disabled>'+say('ocr.run')+'</button><p data-status role="status" class="text-sm"></p>'+
    '<div data-review hidden><p class="mb-2 text-sm">'+say('br.photoReview')+' '+say('pc.attachHint')+'</p><div class="grid gap-2">'+review('cutoff')+review('live')+
    '<label class="field"><span class="field-label">'+say('br.note')+'</span><textarea class="input" name="note" maxlength="4500"></textarea></label></div>'+
    '<button class="btn btn-primary mt-2" type="submit">'+say('common.save')+'</button></div>'+
    '<details data-gallery><summary class="link-btn cursor-pointer">'+say('br.savedPhotos')+'</summary><div class="mt-2 flex flex-wrap gap-2" data-saved></div></details></form>';
}

export function bindCheckpointUpload(root, post, captureDay) {
  const form = root.querySelector('[data-checkpoint-upload]');
  const el = form.elements;
  const dayOf = day => addDays(post.date,Number(day));
  const files = [];
  const suggested = new Map();
  const clearSuggestions = () => {
    for (const [key,value] of suggested) if (el[key].value===value) el[key].value='';
    suggested.clear();
    status.textContent='';
  };
  let busy = false, disposed = false;
  const read = form.querySelector('[data-read]');
  const status = form.querySelector('[data-status]');
  const zone = form.querySelector('[data-drop]');
  const gallery = form.querySelector('[data-gallery]');
  const saved = form.querySelector('[data-saved]');
  let savedUrls = [];
  const clearGallery = () => {
    saved.replaceChildren();
    savedUrls.forEach(url=>URL.revokeObjectURL(url));
    savedUrls = [];
  };
  gallery.ontoggle = async () => {
    clearGallery();
    if (!gallery.open) return;
    const stage = 'D+'+el.day.value;
    try {
      const shots = (await listShots()).filter(s=>s.postId===post.id && s.stage===stage);
      const blobs = await Promise.all(shots.map(readShot));
      if (disposed || !gallery.open || stage!=='D+'+el.day.value) return;
      clearGallery();
      savedUrls = blobs.map(blob=>URL.createObjectURL(blob));
      saved.innerHTML = shots.map((s,i)=>'<a href="'+esc(savedUrls[i])+'" target="_blank" rel="noopener"><img class="h-24 w-20 rounded object-cover object-top" src="'+esc(savedUrls[i])+'" alt="'+esc(s.name)+'"></a>').join('') || say('br.noLocalPhotos');
    } catch { saved.textContent=t('br.failed'); }
  };
  const today = chinaDay();
  for (const day of checkpointDays) {
    const date = dayOf(day);
    el.day.add(new Option('D+'+day+' · '+date,String(day)));
    if (date && date <= today) el.day.value = String(day);
  }
  if (captureDay) el.day.value = captureDay.slice(1);
  const draw = () => {
    form.querySelector('[data-thumbs]').innerHTML = files.map((item,i) => '<figure><a target="_blank" rel="noopener" href="'+esc(item.url)+'"><img class="h-20 w-16 rounded object-cover object-top" src="'+esc(item.url)+'" alt="'+esc(item.file.name)+'"></a><button type="button" class="link-btn text-xs" data-remove="'+i+'">'+say('common.delete')+'</button></figure>').join('');
    read.disabled = busy || !files.length;
    form.querySelector('[data-review]').hidden = !files.length;
    form.querySelector('[type=submit]').disabled = busy;
    el.day.disabled = busy;
  };
  const add = incoming => {
    if (busy) return;
    clearSuggestions();
    for (const file of incoming) if (file.type.startsWith('image/') && !files.some(x => x.file.name===file.name && x.file.size===file.size && x.file.lastModified===file.lastModified)) {
      files.push({file,url:URL.createObjectURL(file)});
    }
    draw();
  };
  el.captures.onchange = () => { add(el.captures.files); el.captures.value=''; };
  el.day.onchange = () => { clearSuggestions(); gallery.open=false; };
  zone.ondragover = e => e.preventDefault();
  zone.ondrop = e => { e.preventDefault(); add(e.dataTransfer.files); };
  form.onpaste = e => { if (e.clipboardData?.files.length) { e.preventDefault(); add(e.clipboardData.files); } };
  form.onclick = e => {
    const button = e.target.closest('[data-remove]');
    if (!busy && button) { clearSuggestions(); URL.revokeObjectURL(files.splice(Number(button.dataset.remove),1)[0].url); draw(); }
  };
  read.onclick = async () => {
    if (busy || !files.length) return;
    busy = true; draw();
    try {
      const { recognize } = await import('../../xhs/ocr-engine.js');
      for (const [i,item] of files.entries()) {
        if (disposed) return;
        status.textContent = t('br.reading',{n:i+1,total:files.length});
        if (!item.lines) item.lines = (await recognize(item.file)).lines;
      }
      if (disposed) return;
      const lines = files.map(f=>f.lines);
      const extras = noteExtras(lines,{year:Number(dayOf(el.day.value).slice(0,4))});
      if (extras.snapshotAt && extras.snapshotAt.slice(0,10)!==dayOf(el.day.value)) {
        status.textContent=t('br.dateMismatch',{at:extras.snapshotAt}); return;
      }
      const merged = confirmByPeer(mergeResults(lines.map(l=>extractMetrics(metricLines(l)))),extras.peer);
      for (const k of fields) if (merged[k]?.status==='ok' && el[k].value==='') {
        el[k].value = percents.includes(k) ? Number((100*merged[k].value).toFixed(4)) : merged[k].value;
        suggested.set(k,el[k].value);
      }
      if (extras.snapshotAt && el.cutoff.value==='00:00') el.cutoff.value=extras.snapshotAt.slice(11,16);
      status.textContent=t('br.readDone',{n:fields.filter(k=>merged[k]?.status==='ok').length});
    } catch { status.textContent=t('ocr.engineFail'); }
    finally { busy=false; if (!disposed) draw(); }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy || !files.length) return;
    const date = dayOf(el.day.value);
    const records = [];
    for (const [kind,keys] of Object.entries(groups)) {
      const values = Object.fromEntries(keys.filter(k=>el[k].value!=='').map(k=>[k,el[k].valueAsNumber]));
      if (!Object.keys(values).length) continue;
      const at = date+'T'+el[kind].value;
      const [point] = normalizePoints([{at,kind,values}]);
      if (!point || stageFromDates(post.date,at)!=='D+'+el.day.value) { status.textContent=t('br.checkTime'); return; }
      const previous = (post.checkpoints ?? []).find(p=>pointKey(p)===pointKey(point));
      if (previous && Object.entries(values).some(([k,v])=>previous.values[k]!=null && previous.values[k]!==v)) {
        status.textContent=t('br.duplicate'); return;
      }
      records.push({...point,...previous, values:{...previous?.values,...values}});
    }
    // Attach photos to an existing day without asking for the same readings again.
    if (!records.length) {
      const existing = normalizePoints(post.checkpoints).find(p => p.at.slice(0,10) === date);
      if (!existing) { status.textContent=t('br.invalid'); return; }
      records.push(existing);
    }
    const primary = records[0];
    if (el.note.value && !primary.note.includes(el.note.value)) primary.note=[primary.note,el.note.value].filter(Boolean).join('\n');
    busy=true; draw();
    try {
      const stage='D+'+el.day.value;
      const previousKeys = new Set(records.map(pointKey));
      const shots=[];
      for (const {file} of files) {
        const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
        const id = [post.id,stage,digest].join('/');
        shots.push({id,postId:post.id,stage,pointKey:pointKey(primary),name:file.name,blob:file,createdAt:now()});
      }
      const updated=normalizePost({...post,checkpoints:[...(post.checkpoints??[]).filter(p=>!previousKeys.has(pointKey(p))),...records],
        screenshots:[...new Set([...(post.screenshots??[]),...shots.map(s=>s.id)])],updatedAt:Math.max(now(),post.updatedAt+1)});
      await putCheckpoint(updated,shots.map(ownShot),post.updatedAt);
      notifyChanged(); toast(t('common.saved'));
    } catch { status.textContent=t('br.failed'); }
    finally { busy=false; if (!disposed) draw(); }
  };
  return () => { disposed=true; clearGallery(); files.forEach(f=>URL.revokeObjectURL(f.url)); };
}
