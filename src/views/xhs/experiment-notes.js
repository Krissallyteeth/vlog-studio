import { t } from '../../i18n/index.js';
import { navigate, settleScroll } from '../../router.js';
import { $, $$, esc, openSheet, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { listProjects } from '../../data/repo.js';
import { listTrials } from '../../xhs/db.js';
import { chinaDay } from '../../xhs/decisions.js';
import { activeBaseline, getSettings, listPosts, onXhsChange, savePosts } from '../../xhs/store.js';
import { expsFor, FORMATS, isImage, isVideo, noteFormat } from '../../xhs/note-format.js';
import { ordered } from '../../xhs/stats.js';
import { fmt } from '../../xhs/format.js';
import { METRIC } from '../../xhs/metrics.js';
import { learnModel } from '../../xhs/learning.js';
import { EXP_MIN, hasMemo, learnExperiments, noteMatches, notesOf, recurringTopics } from '../../xhs/experiment-notes.js';
import { loadLearning, bindLearning } from './learning.js';
import { trialSection } from './today.js';
import { improvementHtml } from './review.js';
import { xhsPage } from './shell.js';

const tx = (key, vars) => esc(t(key, vars));
const url = p => '#/c/' + encodeURIComponent(p.id);
const initial = () => ({ q: '', tab: 'all', format: '', type: '', region: '', full: false, showEmpty: false });
let filters = initial();
const label = i => i < 2 ? tx(i ? 'nb.improve' : 'xp.memo') : tx('sn.noteLabel', { stage: i === 2 ? 'D+1' : 'D+2' });
const options = (values, selected, name = v => v) => values.map(v =>
  `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(name(v))}</option>`).join('');
const link = p => `<a class="link-btn" href="${url(p)}">${esc(p.title || p.date || '–')}</a>`;
const sourceList = posts => `<ul class="mt-1 grid gap-1 text-[13px]">${posts.map(p => `<li>${esc(p.date)} · ${link(p)}</li>`).join('')}</ul>`;

const expChoices = (p,experiments) => expsFor(experiments,isImage(p)).map(e => {
  const v = p.experiments?.[e.id] || '';
  return `<label class="field"><span class="field-label">${esc(e.name)}</span><select class="input" data-choice="${esc(e.id)}">${options([...new Set(['', ...e.options, v])],v,x => x || '–')}</select></label>`;
}).join('');

export function noteRow(p, experiments, full, editing = false) {
  const choices = expsFor(experiments,isImage(p)).filter(e => p.experiments?.[e.id])
    .map(e => `<button type="button" data-inline="choice" data-item="${esc(e.id)}">${esc(e.name)} · ${esc(p.experiments[e.id])}</button>`).join('');
  const cells = notesOf(p).map((v,i) => {
    const title = `${label(i)} · ${esc(p.title)}`;
    const editor = `<textarea class="textarea" name="note${i}" rows="3" maxlength="1000" aria-label="${title}">${esc(v)}</textarea>`;
    const view = `<button type="button" data-inline="${i}" class="nb-value" aria-label="${title} · ${esc(v || t('nb.edit'))}">
      ${v ? `<span class="whitespace-pre-wrap${full ? '' : ' nb-clip'}">${esc(v)}</span>` : `<span class="nb-blank">＋ ${tx('nb.add')}</span>`}</button>`;
    const tags = i ? '' : editing ? `<div class="nb-selects">${expChoices(p,experiments)}</div>`
      : choices ? `<div class="nb-chips">${choices}</div>` : '';
    return `<div role="cell" class="nb-field nb-s${i}"><b class="nb-mobile">${label(i)}</b>${editing ? editor : view}${tags}</div>`;
  }).join('');
  const button = (action, title, glyph) => `<button type="button" class="icon-btn" data-nb="${action}" title="${title}" aria-label="${title} · ${esc(p.title)}" ${action === 'pin' ? `aria-pressed="${!!p.planningPin}"` : ''}>${icon(glyph,'size-5')}</button>`;
  const actions = editing ? `<button type="button" class="btn btn-primary btn-sm" data-commit>${tx('common.save')}</button>
    <button type="button" class="btn btn-secondary btn-sm" data-revert>${tx('common.cancel')}</button>` :
    button('edit',tx('nb.edit'),'edit') + button('pin',tx(p.planningPin ? 'nb.unpin' : 'nb.pin'),'bookmark');
  return `<div role="row" class="nb-row${editing ? ' nb-editing' : ''}" data-post="${esc(p.id)}">
    <div role="cell"><div class="text-xs text-muted">${p.no != null ? '#' + esc(p.no) + ' · ' : ''}${esc(p.date)} · ${tx('nf.' + noteFormat(p))}</div>
      <a class="mt-1 block font-semibold hover:underline" href="${url(p)}">${esc(p.title || '–')}</a>
      ${editing ? '<p role="status" class="text-danger text-xs mt-2"></p>' : ''}</div>
    ${cells}<div role="cell" class="nb-actions">${actions}</div>
  </div>`;
}

// Both the row and the sheet write exactly the same four fields and experiment choices.
export function notePatch(p, fields, selects) {
  const [experimentNote, improvementNote, d1, d2] = fields.map(a => a.value.trim());
  const experiments = { ...p.experiments };
  for (const s of selects) {
    if (s.value) experiments[s.dataset.choice] = s.value;
    else delete experiments[s.dataset.choice];
  }
  return { experimentNote, improvementNote, stageNotes:{ d1,d2 }, experiments };
}

const readPatch = (p,el) => notePatch(p,$$('textarea',el),$$('[data-choice]',el));


export function noteEditor(p, experiments, suggestion = '') {
  const fields = notesOf(p).map((v,i) => `<label class="field ${i < 2 ? 'sm:col-span-2' : ''}"><span class="field-label">${label(i)}</span>
    <textarea class="input" name="note${i}" maxlength="1000" rows="${i ? 3 : 4}" placeholder="${i === 1 ? tx('nb.ph') : ''}">${esc(v)}</textarea></label>`);
  if (suggestion) fields.splice(2,0,suggestion);
  const choices = expChoices(p,experiments);
  return `<form class="grid gap-3"><b class="break-words">${esc(p.title)}</b><div class="grid gap-3 sm:grid-cols-2">${fields.join('')}${choices}</div>
    <p class="text-xs text-muted" role="status">${tx('nb.shared')}</p><div class="flex gap-2"><button type="button" class="btn btn-secondary flex-1" data-cancel>${tx('common.cancel')}</button>
    <button type="submit" class="btn btn-primary flex-1">${tx('common.save')}</button></div></form>`;
}

export async function saveNote(p, patch) {
  await savePosts([{ ...p, ...patch }], { expectedStamps: new Map([[p.id,p.updatedAt]]) });
}
const errorText = e => e?.message === 'aborted' || e?.name === 'AbortError' ? t('nb.stale') : t('common.saveFailed', { msg: e?.message ?? '' });

function edit(p, experiments, suggestion) {
  openSheet({ title: t('nb.edit'), body: noteEditor(p,experiments,suggestion), onMount(el,close) {
    const append = $('[data-append-fix]',el);
    if (append) append.onclick = () => {
      const field = $('[name=note1]',el);
      const advice = $('[data-fix-text]',el).textContent;
      const next = [field.value.trimEnd(), advice].filter(Boolean).join('\n');
      if (next.length > field.maxLength) return toast(t('nb.long'),{tone:'error'});
      if (!field.value.includes(advice)) field.value = next;
      field.focus();
    };
    $('[data-cancel]',el).onclick = () => close();
    $('form',el).onsubmit = async event => {
      event.preventDefault();
      const submit = $('button[type=submit]',el);
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        await saveNote(p,readPatch(p,el));
        close();
        toast(t('common.saved'));
      } catch (e) {
        const msg = $('[role=status]',el);
        msg.className = 'text-danger';
        msg.textContent = errorText(e);
        submit.disabled = false;
      }
    };
  } });
}

const pick = r => tx('nb.try',{ format:t('nf.' + r.format), name:r.name, option:r.pick, metric:t('m.' + r.key) });
function comparison(r, locked) {
  const max = Math.max(0,...r.groups.map(g => g.median ?? 0));
  const advice = locked ? tx('lr.status.locked') : r.conflict ? tx('nb.conflict') : r.min < 2 ? tx('xp.wait')
    : r.min < EXP_MIN ? tx('nb.few') : r.pick ? pick(r) : tx('nb.retest');
  return `<article class="card text-sm">
    <h3 class="font-semibold">${esc(r.name)} · ${tx('m.' + r.key)} ${METRIC[r.key].dir < 0 ? '↓' : '↑'}</h3>
    ${r.groups.map(g => `<div class="mt-3"><div class="flex justify-between gap-2"><span>${esc(g.option)} <small class="text-muted">${tx('xp.n',{ n:g.n })}</small></span><b>${esc(fmt(r.key,g.median)) || '—'}</b></div>
      <div class="nb-track" ${r.min < 2 ? 'hidden' : ''}><div class="${!locked && r.pick === g.option ? 'nb-best' : ''}" style="width:${max ? 100 * (g.median ?? 0) / max : 0}%"></div></div></div>`).join('')}
    <p class="mt-3">${advice}</p>
    <details class="mt-2 text-xs"><summary class="cursor-pointer text-muted">${tx('nb.sources')}</summary>
      ${r.groups.map(g => g.n ? `<div class="mt-2"><b>${esc(g.option)}</b>${sourceList(g.posts)}</div>` : '').join('') || '—'}</details></article>`;
}

export function learningHtml(model, posts, format) {
  const groups = FORMATS.filter(f => (!format || f === format) && posts.some(p => noteFormat(p) === f));
  return `<div class="mt-6 flex flex-wrap items-center gap-3"><h2 class="text-lg font-bold">${tx('xp.results')} · D+1</h2>
    <button class="link-btn text-xs" data-lr-lock="experiments">${tx(model.locked ? 'lr.unlock' : 'lr.lock')}</button>
    <a class="link-btn ml-auto text-sm" href="#/data/rules">${tx('xp.manage')} ↗</a></div>
    <p class="mt-1 text-[13px] text-muted">${tx('nb.basis')}</p>
    ${groups.map(f => {
      const topics = recurringTopics(posts.filter(p => noteFormat(p) === f));
      const results = model.results.filter(r => r.format === f);
      return `<h3 class="mt-4 mb-2 font-semibold">${tx('nf.' + f)}</h3>
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">${results.map(r => comparison(r,model.locked)).join('') || tx('xp.none')}</div>
        ${topics.length ? `<div class="card mt-3 text-sm"><b>${tx('nb.topics')}</b><p class="text-muted text-xs my-1">${tx('nb.topicHelp')}</p>
          ${topics.map(([key,ps]) => `<details class="py-1"><summary class="cursor-pointer">${tx('sn.topic.' + key)} · ${tx('xp.n',{ n:ps.length })}</summary>${sourceList(ps)}</details>`).join('')}</div>` : ''}`;
    }).join('')}`;
}

export function mountPlanning(pane) {
  const host = document.createElement('section');
  host.className = 'card mb-3 text-sm';
  pane.prepend(host);
  let version = 0;
  async function draw() {
    const token = ++version;
    const [posts, settings, state] = await Promise.all([listPosts(),getSettings(),loadLearning()]);
    if (token !== version || !host.isConnected) return;
    const pins = ordered(posts).reverse().filter(p => p.planningPin);
    const best = state.locked.experiments ? [] : learnExperiments(posts, settings.experiments).picks;
    host.innerHTML = `<div class="flex justify-between gap-2"><b>${tx('nb.before')}</b><a href="#/experiments" class="link-btn">${tx('nb.title')} ↗</a></div>
      ${FORMATS.map(f => best.find(r => r.format === f)).filter(Boolean).map(r => `<p class="mt-2 nb-blue">${pick(r)}</p>`).join('')}
      ${pins.map(p => `<div class="mt-2 border-t border-line pt-2 break-words">${link(p)}
        ${expsFor(settings.experiments,isImage(p)).filter(e => p.experiments?.[e.id]).map(e => `<span class="ml-2 text-xs text-muted">${esc(e.name)} · ${esc(p.experiments[e.id])}</span>`).join('')}
        ${notesOf(p).map((v,i) => v ? `<p class="mt-1 whitespace-pre-wrap"><b class="${i === 1 ? 'nb-amber' : 'text-muted'}">${label(i)} · </b>${esc(v)}</p>` : '').join('')}</div>`).join('')}
      ${!pins.length ? `<p class="mt-1 text-muted">${tx('nb.pinHint')}</p>` : ''}`;
  }
  draw();
  return onXhsChange(draw);
}


// Keep the open editor mounted during sync. The stamp check in saveNote rejects
// concurrent changes to this post without replacing the user's draft.
function bindInline(root, rows, posts, experiments, refresh) {
  let active = null;
  let pending = false;
  const dirty = () => active && active.initial !== JSON.stringify(readPatch(active.post,active.row));
  const leave = e => {
    if (!dirty()) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload',leave);
  const off = onXhsChange(() => {
    if (active) pending = true;
    else refresh();
  });
  function finish(focus) {
    const { row,post,field } = active;
    active = null;
    if (pending) return refresh();
    const parent = row.parentElement;
    const index = [...parent.children].indexOf(row);
    row.outerHTML = noteRow(post,experiments,filters.full);
    if (focus) $(`[data-inline="${field}"]`,parent.children[index])?.focus({preventScroll:true});
  }
  function begin(button) {
    const row = button.closest('[data-post]');
    const post = posts.find(r => r.id === row.dataset.post);
    if (!post) return;
    const { inline:field, item } = button.dataset;
    const index = [...rows.children].indexOf(row);
    row.outerHTML = noteRow(post,experiments,filters.full,true);
    const editor = rows.children[index];
    active = { row:editor, post, field, initial:JSON.stringify(readPatch(post,editor)) };
    const input = field === 'choice' ? $$('[data-choice]',editor).find(s => s.dataset.choice === item)
      : $(`[name="note${field}"]`,editor);
    for (const el of $$('textarea',editor)) el.style.height = Math.min(260,el.scrollHeight + 3) + 'px';
    input?.focus({preventScroll:true});
    input?.scrollIntoView({block:'nearest'});
    const save = $('[data-commit]', editor);
    const cancel = $('[data-revert]', editor);
    cancel.onclick = () => finish(true);
    save.onclick = async () => {
      if (save.disabled) return;
      if (!dirty()) return finish(true);
      const patch = readPatch(post,editor);
      const controls = $$('button, textarea, select',editor);
      controls.forEach(el => el.disabled = true);
      try {
        await saveNote(post,patch);
        active = null;
        toast(t('common.saved'));
        refresh();
      } catch (error) {
        controls.forEach(el => el.disabled = false);
        $('[role=status]',editor).textContent = errorText(error);
        toast(errorText(error),{tone:'error'});
      }
    };
    editor.addEventListener('keydown',e => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); cancel.click(); }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save.click(); }
    });
  }
  function guard(e) {
    if (!active || active.row.contains(e.target) && !e.target.closest('a')) return;
    if (!e.target.closest('button,a,input,label,select,summary')) return;
    if (dirty() || $('[data-commit]',active.row).disabled) {
      e.preventDefault();
      e.stopPropagation();
      toast(t('nb.finish'));
      active.row.scrollIntoView({block:'nearest'});
    } else {
      if (pending) { e.preventDefault(); e.stopPropagation(); }
      finish(false);
    }
  }
  root.addEventListener('click',guard,true);
  root.addEventListener('beforeinput',guard,true);
  root.addEventListener('input',e => {
    if (!active || !e.target.matches('[data-query]')) return;
    guard(e);
    if (active) e.target.value = filters.q;
  },true);
  root.addEventListener('change',e => {
    if (active && !active.row.contains(e.target) && e.target.matches('[data-filter],[data-empty]')) {
      guard(e);
      if (active && e.target.matches('[data-filter]')) e.target.value = filters[e.target.dataset.filter];
      if (active && e.target.matches('[data-empty]')) e.target.checked = filters.showEmpty;
    }
  },true);
  rows.addEventListener('click',e => {
    const button = e.target.closest('[data-inline]');
    if (button && !active) begin(button);
  });
  return () => { off(); window.removeEventListener('beforeunload',leave); };
}


export async function renderNotes({ isCurrent, keepY }) {
  const [all,settings,learning,projects,trials,baseline] = await Promise.all([
    listPosts(),getSettings(),loadLearning(),listProjects(),listTrials(),activeBaseline(),
  ]);
  if (!isCurrent()) return null;
  const posts = ordered(all);
  const newest = [...posts].reverse();
  const { experiments } = settings;
  const model = learnModel(posts.filter(isVideo),baseline,learning,{ experiments,trials,accountPosts:posts });
  const types = [...new Set(posts.map(p => p.contentType).filter(Boolean))];
  if (!types.includes(filters.type)) filters.type = '';
  if (!posts.some(hasMemo)) filters.showEmpty = true;
  const select = (key, values, title) => `<select class="input" data-filter="${key}" aria-label="${tx('nb.' + key)}">${options(['',...values],filters[key],v => v ? title(v) : t('nb.' + key))}</select>`;
  const root = xhsPage({ nav:'home',wide:true,title:t('nb.title'),body:`
    <nav class="segmented segmented-2 mb-4 max-w-md"><a class="seg" href="#/">${tx('nb.plan')}</a><a class="seg is-active" aria-current="page" href="#/experiments">${tx('nb.title')}</a></nav>
    <div class="nb-tools">
      <div class="segmented segmented-4" data-tabs>${['all','stage','improve','pins'].map(tab => `<button class="seg" data-tab="${tab}">${tx('nb.' + tab)} <span></span></button>`).join('')}</div>
      <input class="input" type="search" value="${esc(filters.q)}" aria-label="${tx('nb.search')}" placeholder="${tx('nb.search')}" data-query>
      <div class="segmented segmented-2">${['summary','full'].map(key => `<button class="seg" data-mode="${key}">${tx('nb.' + key)}</button>`).join('')}</div>
    </div>
    <div class="nb-filters my-3">
      ${select('format',FORMATS,v => t('nf.'+v))}${select('type',types,v => v)}${select('region',['kr','cn','other'],v => t('oi.region.'+v))}
      <label class="flex items-center gap-2"><input type="checkbox" data-empty ${filters.showEmpty ? 'checked' : ''}>${tx('nb.empty')}</label>
      <button class="link-btn" data-reset>${tx('nb.reset')}</button>
    </div>
    <p class="text-xs text-muted mb-2">${tx('nb.inline')}</p>
    <div class="nb-table" role="table" aria-label="${tx('nb.title')}">
      <div class="nb-row nb-head" role="row">${[tx('nb.post'),label(0),label(1),label(2),label(3),tx('nb.actions')].map(x => `<div role="columnheader">${x}</div>`).join('')}</div>
      <div role="rowgroup" data-rows></div></div>
    <div class="flex flex-wrap justify-between gap-2 mt-2 text-xs text-muted"><span class="flex items-center gap-1">${icon('edit','size-4')} ${tx('nb.edit')}</span><span class="flex items-center gap-1">${icon('bookmark','size-4')} ${tx('nb.pin')}</span></div>
    <div data-results></div><div class="mt-4 grid gap-3 md:grid-cols-2" data-trials></div>` });
  const rows = $('[data-rows]',root);
  function draw() {
    const active = (b,yes) => { b.classList.toggle('is-active',yes); b.setAttribute('aria-pressed',String(yes)); };
    for (const b of $$('[data-tab]',root)) {
      const tab = b.dataset.tab;
      active(b,tab === filters.tab);
      $('span',b).textContent = newest.filter(p => noteMatches(p,{ ...filters,tab })).length;
    }
    for (const b of $$('[data-mode]',root)) active(b,(b.dataset.mode === 'full') === filters.full);
    rows.innerHTML = newest.filter(p => noteMatches(p,filters)).map(p => noteRow(p,experiments,filters.full)).join('') ||
      `<div role="row"><div role="cell" class="p-6 text-center text-sm text-muted">${tx(posts.length ? 'nb.none' : 'nb.start')}</div></div>`;
  }
  function analysis() {
    $('[data-results]',root).innerHTML = learningHtml(model.experiments,posts,filters.format);
    const container = $('[data-trials]',root);
    container.replaceChildren();
    for (const f of FORMATS) {
      if (filters.format && f !== filters.format || !posts.some(p => noteFormat(p) === f)) continue;
      const trial = trialSection(posts,projects,trials,baseline,model,chinaDay(),f);
      const box = document.createElement('div');
      box.innerHTML = trial.html;
      container.append(box);
      trial.bind(box);
    }
  }
  $('[data-query]',root).oninput = e => { filters.q = e.target.value; draw(); };
  $('[data-empty]',root).onchange = e => { filters.showEmpty = e.target.checked; draw(); };
  for (const el of $$('[data-filter]',root)) el.onchange = () => {
    filters[el.dataset.filter] = el.value;
    draw();
    if (el.dataset.filter === 'format') analysis();
  };
  $('[data-reset]',root).onclick = () => { filters = initial(); navigate('/experiments',{ replace:true }); };
  for (const b of $$('[data-tab]',root)) b.onclick = () => { filters.tab = b.dataset.tab; draw(); };
  for (const b of $$('[data-mode]',root)) b.onclick = () => { filters.full = b.dataset.mode === 'full'; draw(); };
  rows.addEventListener('click',async e => {
    const button = e.target.closest('[data-nb]');
    if (!button || button.disabled) return;
    const p = posts.find(r => r.id === button.closest('[data-post]').dataset.post);
    if (!p) return;
    if (button.dataset.nb === 'edit') return edit(p,experiments,improvementHtml(p,posts,baseline,model));
    button.disabled = true;
    try {
      await saveNote(p,{ planningPin: !p.planningPin });
      toast(t(p.planningPin ? 'nb.removed' : 'nb.added'));
    } catch (err) { toast(errorText(err),{ tone:'error' }); }
    finally { button.disabled = false; }
  });
  draw();
  analysis();
  bindLearning(root);
  const off = bindInline(root,rows,posts,experiments,() => {
    if (isCurrent()) navigate('/experiments',{ replace:true });
  });
  settleScroll({ keepY });
  return { kind:'experiment-notes',destroy:off };
}
