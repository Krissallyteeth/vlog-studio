import { draftSaver } from '../data/draft-saver.js';
import { t } from '../i18n/index.js';
import { navigate, settleScroll } from '../router.js';
import { $, confirmDialog, esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { planningTabs } from '../ui/layout.js';
import { newIdea, listIdeas, saveIdea, deleteIdea } from '../xhs/ideas.js';
import { onXhsChange } from '../xhs/store.js';
import { xhsPage } from './xhs/shell.js';

export function ideaCell(idea, n) {
  const title = t('ideas.label',{n});
  return `<li class="idea-cell">
    <div class="nb-value">
      <span aria-hidden="true">${esc(idea.text)}</span>
      <textarea rows="1" aria-label="${esc(title)}" placeholder="${esc(t('ideas.placeholder'))}">\n${esc(idea.text)}</textarea>
    </div>
    <button type="button" class="icon-btn text-muted" data-remove aria-label="${esc(title)} · ${esc(t('common.delete'))}">${icon('trash','size-4')}</button>
    <div role="alert" class="col-span-2 text-xs text-danger" hidden>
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
    <button class="idea-empty text-muted text-sm" type="button" data-first ${ideas.length ? 'hidden' : ''}>${esc(t('ideas.placeholder'))}</button>
    <ul class="idea-list" data-ideas></ul>`});
  const list = $('[data-ideas]',root);
  const status = $('[role=status]',root);
  const empty = $('[data-first]',root);
  const origin = Symbol('ideas');
  const writers = new Map();
  const busy = () => [...writers.keys()].some(w => w.pending());
  let external = false, dialog = false, seq = 0;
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
    const field = $('textarea',cell);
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
      if (err) $('span',error).textContent = t('common.saveFailed',{msg:err.message});
      if (key === 'saved') queueMicrotask(refresh);
    });
    writers.set(writer,'idle');
    field.oninput = e => {
      field.previousElementSibling.textContent = field.value;
      writer.update({text:field.value},e.isComposing);
    };
    field.addEventListener('compositionend',field.oninput);
    field.onblur = () => {
      writer.flush();
      setTimeout(refresh,0);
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
        if (field.value.trim() && !await confirmDialog({title:t('ideas.delete'),message:field.value.slice(0,100),
          confirmText:t('common.delete'),danger:true})) return;
        if (!isCurrent()) return;
        field.readOnly = true;
        if (!await writer.flush()) return;
        await deleteIdea(idea,origin);
        writers.delete(writer);
        cell.remove();
        empty.hidden = !!list.childElementCount;
        showStatus();
      } catch (err) {
        if (err.message === 'aborted') external = true;
        toast(err.message === 'aborted' ? t('ideas.changed') : t('common.deleteFailed',{msg:err.message}),{tone:'error'});
      } finally {
        field.readOnly = false;
        dialog = false;
        refresh();
      }
    };
    if (prepend) writer.update({text:''});
    return field;
  }

  for (const idea of ideas) insert(idea);
  empty.onclick = $('[data-add]',root).onclick = () => {
    empty.hidden = true;
    const field = insert(newIdea(),true);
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
