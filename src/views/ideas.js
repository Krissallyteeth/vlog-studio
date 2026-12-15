import { draftSaver } from '../data/draft-saver.js';
import { t } from '../i18n/index.js';
import { navigate, settleScroll } from '../router.js';
import { $, confirmDialog, esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { planningTabs } from '../ui/layout.js';
import { compareIdeas, ideaChecklist, moveIdeaItem, newIdea, newIdeaItem, listIdeas, saveIdea, deleteIdea } from '../xhs/ideas.js';
import { onXhsChange } from '../xhs/store.js';
import { xhsPage } from './xhs/shell.js';

let ideaFilter = 'all';

function ideaField(name,text,title) {
  const label = t('ideas.' + name);
  const value = esc(text);
  return `<div class="nb-value idea-${name}">
    <span aria-hidden="true">${value}</span>
    <textarea rows="1" name="${name}" aria-label="${esc(title)} · ${esc(label)}" placeholder="${esc(label)}">\n${value}</textarea>
  </div>`;
}

function ideaRow(item,title,n) {
  const label = title + ' · ' + t('ideas.item',{n});
  return `<li class="idea-row">
    <div class="idea-controls">
      <button type="button" class="idea-grip" title="${esc(t('ideas.move'))}" aria-label="${esc(label)} · ${esc(t('ideas.move'))}"></button>
      <label class="idea-check">
        <input type="checkbox" aria-label="${esc(label)} · ${esc(t('ideas.done'))}" ${item.done ? 'checked' : ''}>
      </label>
    </div>
    ${ideaField('text',item.text,label)}
    ${ideaField('remark',item.remark ?? '',label)}
    <button type="button" class="icon-btn text-muted" data-remove aria-label="${esc(label)} · ${esc(t('common.delete'))}">${icon('trash','size-4')}</button>
  </li>`;
}

// Preview the insertion point without detaching the captured grip or any live editors.
function dragIdeaRow(event,group,from,finish) {
  const grip = event.currentTarget;
  const {pointerId} = event;
  const source = group[from];
  const win = grip.ownerDocument.defaultView;
  let y = event.clientY, frame, marker, active = false;
  grip.setPointerCapture(pointerId);
  function preview() {
    marker?.classList.remove('drop-before','drop-after');
    marker = null;
    const first = group[0].getBoundingClientRect();
    const last = group[group.length-1].getBoundingClientRect();
    if (y < first.top - 16 || y > last.bottom + 16) return from;
    let to = 0;
    for (const row of group) {
      if (row === source) continue;
      const rect = row.getBoundingClientRect();
      if (y < rect.top + rect.height/2) break;
      to++;
    }
    if (to !== from) {
      marker = group[to];
      marker.classList.add(to < from ? 'drop-before' : 'drop-after');
    }
    return to;
  }
  function scroll() {
    const step = y < 48 ? -9 : y > win.innerHeight - 96 ? 9 : 0;
    const edge = group[step < 0 ? 0 : group.length-1].getBoundingClientRect();
    if (!step || (step < 0 ? edge.top >= 0 : edge.bottom <= win.innerHeight - 60)) return;
    const before = win.scrollY;
    win.scrollBy(0,step);
    if (win.scrollY !== before) {
      preview();
      frame = win.requestAnimationFrame(scroll);
    }
  }
  function track(e) {
    if (e.pointerId !== pointerId) return;
    y = e.clientY;
    if (!active && Math.abs(y - event.clientY) >= 4) {
      active = true;
      source.classList.add('is-moving');
    }
    if (e.type === 'pointerup') return end(active ? preview() : from);
    if (active) {
      preview();
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(scroll);
    }
  }
  function cancel() { end(null); }
  function escape(e) { if (e.key === 'Escape') cancel(); }
  function end(to) {
    win.cancelAnimationFrame(frame);
    win.removeEventListener('keydown',escape);
    win.removeEventListener('blur',cancel);
    grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null;
    if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
    marker?.classList.remove('drop-before','drop-after');
    source.classList.remove('is-moving');
    finish(to);
  }
  grip.onpointermove = grip.onpointerup = track;
  grip.onpointercancel = grip.onlostpointercapture = cancel;
  win.addEventListener('keydown',escape);
  win.addEventListener('blur',cancel);
  return cancel;
}

export function ideaCell(idea, n) {
  const title = t('ideas.label',{n});
  return `<li class="idea-cell">
    <div class="idea-name">
      ${ideaField('topic',idea.topic,title)}
      <span class="text-xs text-muted" data-progress></span>
    </div>
    <div class="idea-items">
      <ul data-items>${idea.items.map((item,i) => ideaRow(item,title,i+1)).join('')}</ul>
      <button type="button" class="idea-add" data-add-item>${icon('plus','size-4')}${esc(t('ideas.addItem'))}</button>
    </div>
    <div role="alert" class="col-span-full text-xs text-danger" hidden>
      <span></span> <button type="button" class="link-btn" data-retry>${esc(t('nb.retry'))}</button>
      <button type="button" class="link-btn" data-discard>${esc(t('nb.discard'))}</button>
    </div>
  </li>`;
}

export async function renderIdeas({isCurrent,keepY}) {
  const ideas = await listIdeas();
  if (!isCurrent()) return null;
  const root = xhsPage({nav:'home',title:t('ideas.title'),body:`
    ${planningTabs('ideas')}
    <div class="flex items-center justify-between gap-3 my-4">
      <p class="text-muted text-xs" role="status">${esc(t('ideas.hint'))}</p>
      <button type="button" class="btn btn-primary btn-sm shrink-0" data-add>${icon('plus','size-4')}${esc(t('ideas.add'))}</button>
    </div>
    <div class="segmented segmented-3 idea-filters" role="group" aria-label="${esc(t('ideas.filter'))}">
      ${['all','open','done'].map(key => `<button type="button" class="seg" data-filter="${key}">${esc(t('ideas.' + key))} <span></span></button>`).join('')}
    </div>
    <button class="idea-empty text-muted text-sm" type="button" data-first ${ideas.length ? 'hidden' : ''}>${esc(t('ideas.placeholder'))}</button>
    <p class="text-muted text-sm text-center py-6" data-none hidden>${esc(t('ideas.none'))}</p>
    <div class="idea-table" hidden>
      <div class="idea-head" aria-hidden="true">
        <span>${esc(t('ideas.topic'))}</span><span>${esc(t('ideas.done'))}</span><span>${esc(t('ideas.text'))}</span><span>${esc(t('ideas.remark'))}</span>
      </div>
      <ul data-ideas></ul>
    </div>`});
  $('.view',root).classList.add('view-ideas');
  const list = $('[data-ideas]',root);
  const status = $('[role=status]',root);
  const empty = $('[data-first]',root);
  const origin = Symbol('ideas');
  const writers = new Map();
  const busy = () => [...writers.keys()].some(w => w.pending());
  let external = false, dialog = false, seq = 0;
  const cells = new Map();
  const filters = root.querySelectorAll('[data-filter]');
  let cancelDrag = null;
  function arrange() {
    cancelDrag?.();
    const counts = {all:0,open:0,done:0};
    // Reuse editors and their draft writers across sorting and filtering.
    const groups = [...cells].sort((a,b) => compareIdeas(a[1].idea,b[1].idea));
    groups.forEach(([cell,{idea,rows,items}],i) => {
      const result = ideaChecklist(idea.items,ideaFilter);
      for (const key of Object.keys(counts)) counts[key] += result[key];
      cell.hidden = !result.visible.length;
      const progress = $('[data-progress]',cell);
      progress.hidden = result.all < 2;
      progress.textContent = `${t('ideas.done')} ${result.done}/${result.all}`;
      const visible = new Set(result.visible);
      for (const [item,row] of rows) {
        row.hidden = !visible.has(item);
        $('.idea-grip',row).disabled = (item.done ? result.done : result.open) < 2;
        row.classList.toggle('is-done',item.done);
      }
      result.visible.forEach((item,j) => {
        const row = rows.get(item);
        if (items.children[j] !== row) items.insertBefore(row,items.children[j] ?? null);
      });
      if (list.children[i] !== cell) list.insertBefore(cell,list.children[i] ?? null);
    });
    for (const button of filters) {
      const key = button.dataset.filter;
      button.classList.toggle('is-active',key === ideaFilter);
      button.setAttribute('aria-pressed',String(key === ideaFilter));
      $('span',button).textContent = counts[key];
    }
    empty.hidden = cells.size > 0;
    $('[data-none]',root).hidden = !cells.size || !!counts[ideaFilter];
    $('.idea-table',root).hidden = !counts[ideaFilter];
  }
  for (const button of filters) button.onclick = () => {
    ideaFilter = button.dataset.filter;
    arrange();
  };

  function refresh() {
    if (external && !cancelDrag && !dialog && !busy() && !list.querySelector('textarea:focus') && isCurrent()) {
      external = false;
      navigate('/ideas',{replace:true});
    }
  }
  const off = onXhsChange(source => {
    if (source !== origin) {
      external = true;
      refresh();
    }
  });

  function showStatus() {
    const states = new Set(writers.values());
    const key = ['error','saving','pending','saved'].find(v => states.has(v));
    status.textContent = t(key ? 'save.' + key : 'ideas.hint');
  }

  function insert(idea, prepend = false) {
    list.insertAdjacentHTML(prepend ? 'afterbegin' : 'beforeend',ideaCell(idea,++seq));
    const cell = prepend ? list.firstElementChild : list.lastElementChild;
    const title = t('ideas.label',{n:seq});
    const topic = $('textarea[name=topic]',cell);
    const items = $('[data-items]',cell);
    const rows = new Map();
    cells.set(cell,{idea,rows,items});
    const error = $('[role=alert]',cell);
    const writer = draftSaver(idea,async record => {
      if (await saveIdea(record,origin)) {
        external = true;
        toast(t('ideas.fork'));
      }
    },(key,err) => {
      writers.set(writer,key);
      showStatus();
      error.hidden = !err;
      if (err) {
        $('span',error).textContent = t('common.saveFailed',{msg:err.message});
        if (cell.hidden) {
          ideaFilter = 'all';
          arrange();
        }
      }
      if (key === 'saved') queueMicrotask(refresh);
    });
    writers.set(writer,'idle');
    function bindField(field,patch) {
      field.oninput = e => {
        field.previousElementSibling.textContent = field.value;
        writer.update(patch(field.value),e.isComposing);
      };
      field.addEventListener('compositionend',field.oninput);
      field.onblur = () => {
        writer.flush();
        setTimeout(refresh,0);
      };
    }
    bindField(topic,value => ({topic:value}));

    function bindItem(item,row) {
      rows.set(item,row);
      const check = $('input',row);
      const grip = $('.idea-grip',row);
      const peers = () => idea.items.filter(entry => entry.done === item.done);
      function move(to) {
        const next = moveIdeaItem(idea.items,item,to);
        if (next === idea.items) return;
        writer.update({items:next});
        arrange();
        writer.flush();
        grip.focus({preventScroll:true});
      }
      grip.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0 || cancelDrag || dialog || grip.disabled) return;
        const group = peers();
        cancelDrag = dragIdeaRow(e,group.map(entry => rows.get(entry)),group.indexOf(item),to => {
          cancelDrag = null;
          if (to !== null) move(to);
          queueMicrotask(refresh);
        });
      };
      grip.onkeydown = e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        if (cancelDrag) return;
        move(peers().indexOf(item) + (e.key === 'ArrowUp' ? -1 : 1));
        grip.scrollIntoView({block:'nearest'});
      };
      for (const field of row.querySelectorAll('textarea')) {
        bindField(field,value => {
          item[field.name] = value;
          return {items:idea.items};
        });
      }
      check.onchange = () => {
        item.done = check.checked;
        writer.update({items:idea.items});
        arrange();
        writer.flush();
        const target = row.hidden ? $('.idea-filters [aria-pressed="true"]',root) : check;
        target.focus({preventScroll:true});
      };
      $('[data-remove]',row).onclick = () => remove(item,row);
    }
    idea.items.forEach((item,i) => bindItem(item,items.children[i]));
    let serial = idea.items.length;
    $('[data-add-item]',cell).onclick = () => {
      if (ideaFilter === 'done') ideaFilter = 'all';
      const item = newIdeaItem();
      items.insertAdjacentHTML('beforeend',ideaRow(item,title,++serial));
      const row = items.lastElementChild;
      bindItem(item,row);
      writer.update({items:[...idea.items,item]});
      arrange();
      const field = $('textarea',row);
      field.focus({preventScroll:true});
      field.scrollIntoView({block:'nearest'});
    };
    $('[data-retry]',cell).onclick = writer.flush;
    $('[data-discard]',cell).onclick = () => {
      writers.delete(writer);
      external = true;
      refresh();
    };
    async function remove(item,row) {
      if (dialog) return;
      dialog = true;
      const last = idea.items.length === 1;
      try {
        const message = [idea.topic,item.text,item.remark].join('\n').trim();
        if ((message || item.done) && !await confirmDialog({
          title:t(last ? 'ideas.last' : 'ideas.delete'),message:message.slice(0,100),
          confirmText:t('common.delete'),danger:true})) return;
        if (!isCurrent()) return;
        if (!last) {
          rows.delete(item);
          row.remove();
          writer.update({items:idea.items.filter(other => other !== item)});
          arrange();
          await writer.flush();
          return;
        }
        cell.inert = true;
        if (!await writer.flush()) return;
        await deleteIdea(idea,origin);
        writers.delete(writer);
        cells.delete(cell);
        cell.remove();
        arrange();
        showStatus();
      } catch (err) {
        if (err.message === 'aborted') external = true;
        toast(err.message === 'aborted' ? t('ideas.changed') : t('common.deleteFailed',{msg:err.message}),{tone:'error'});
      } finally {
        cell.inert = false;
        dialog = false;
        refresh();
      }
    }
    if (prepend) writer.update({topic:''});
    return topic;
  }

  for (const idea of ideas) insert(idea);
  arrange();
  empty.onclick = $('[data-add]',root).onclick = () => {
    if (ideaFilter === 'done') ideaFilter = 'all';
    const field = insert(newIdea(),true);
    arrange();
    field.focus({preventScroll:true});
    field.scrollIntoView({block:'nearest'});
  };
  const flush = async () => (await Promise.all([...writers.keys()].map(w => w.flush()))).every(Boolean) && !busy();
  const hide = () => { if (document.visibilityState === 'hidden') flush(); };
  const leave = e => {
    if (!busy()) return;
    flush();
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('beforeunload',leave);
  settleScroll({keepY});
  return {kind:'ideas',flush,destroy() {
    off();
    cancelDrag?.();
    window.removeEventListener('pagehide',flush);
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('beforeunload',leave);
  }};
}
