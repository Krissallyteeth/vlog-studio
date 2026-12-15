import { draftSaver } from '../data/draft-saver.js';
import { t } from '../i18n/index.js';
import { navigate, settleScroll } from '../router.js';
import { $, confirmDialog, esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { planningTabs } from '../ui/layout.js';
import { compareIdeas, newIdea, listIdeas, saveIdea, deleteIdea } from '../xhs/ideas.js';
import { onXhsChange } from '../xhs/store.js';
import { xhsPage } from './xhs/shell.js';

let ideaFilter = 'all';

export function ideaCell(idea, n) {
  const title = t('ideas.label',{n});
  const field = name => {
    const label = t('ideas.' + name);
    const value = esc(idea[name]);
    return `<div class="nb-value idea-${name}">
      <span aria-hidden="true">${value}</span>
      <textarea rows="1" name="${name}" aria-label="${esc(title)} · ${esc(label)}" placeholder="${esc(label)}">\n${value}</textarea>
    </div>`;
  };
  return `<li class="idea-cell">
    ${field('topic')}
    <label class="idea-check">
      <input type="checkbox" aria-label="${esc(title)} · ${esc(t('ideas.done'))}" ${idea.done ? 'checked' : ''}>
      <span>${esc(t('ideas.done'))}</span>
    </label>
    ${field('text')}
    <button type="button" class="icon-btn text-muted" data-remove aria-label="${esc(title)} · ${esc(t('common.delete'))}">${icon('trash','size-4')}</button>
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
        <span>${esc(t('ideas.topic'))}</span><span>${esc(t('ideas.done'))}</span><span>${esc(t('ideas.text'))}</span>
      </div>
      <ul data-ideas></ul>
    </div>`});
  const list = $('[data-ideas]',root);
  const status = $('[role=status]',root);
  const empty = $('[data-first]',root);
  const origin = Symbol('ideas');
  const writers = new Map();
  const busy = () => [...writers.keys()].some(w => w.pending());
  let external = false, dialog = false, seq = 0;
  const cells = new Map();
  const filters = root.querySelectorAll('[data-filter]');
  function arrange() {
    const counts = {all:cells.size,open:0,done:0};
    // Move existing nodes so unsaved edits and their writers stay together.
    const rows = [...cells].sort((a,b) => compareIdeas(a[1],b[1]));
    rows.forEach(([cell,idea],i) => {
      const state = idea.done ? 'done' : 'open';
      counts[state]++;
      cell.hidden = ideaFilter !== 'all' && state !== ideaFilter;
      cell.classList.toggle('is-done',idea.done);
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
    if (external && !dialog && !busy() && !list.querySelector('textarea:focus') && isCurrent()) {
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
    cells.set(cell,idea);
    const fields = cell.querySelectorAll('textarea');
    const check = $('input',cell);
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
    for (const field of fields) {
      field.oninput = e => {
        field.previousElementSibling.textContent = field.value;
        writer.update({[field.name]:field.value},e.isComposing);
      };
      field.addEventListener('compositionend',field.oninput);
      field.onblur = () => {
        writer.flush();
        setTimeout(refresh,0);
      };
    }
    check.onchange = () => {
      writer.update({done:check.checked});
      arrange();
      writer.flush();
      const target = cell.hidden ? $('[aria-pressed="true"]',$('.idea-filters',root)) : check;
      target.focus({preventScroll:true});
    };
    $('[data-retry]',cell).onclick = writer.flush;
    $('[data-discard]',cell).onclick = () => {
      writers.delete(writer);
      external = true;
      refresh();
    };
    $('[data-remove]',cell).onclick = async () => {
      dialog = true;
      try {
        const message = [idea.topic,idea.text].join('\n').trim();
        if (message && !await confirmDialog({title:t('ideas.delete'),message:message.slice(0,100),
          confirmText:t('common.delete'),danger:true})) return;
        if (!isCurrent()) return;
        for (const field of fields) field.readOnly = true;
        check.disabled = true;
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
        for (const field of fields) field.readOnly = false;
        check.disabled = false;
        dialog = false;
        refresh();
      }
    };
    if (prepend) writer.update({text:''});
    return fields[0];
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
    window.removeEventListener('pagehide',flush);
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('beforeunload',leave);
  }};
}
