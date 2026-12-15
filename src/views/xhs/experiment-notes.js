import { t } from '../../i18n/index.js';
import { navigate, settleScroll } from '../../router.js';
import { $, $$, autoGrow, esc, openSheet, toast } from '../../ui/dom.js';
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
import { EXP_MIN, hasMemo, learnExperiments, noteMatches, notesOf } from '../../xhs/experiment-notes.js';
import { loadLearning, bindLearning } from './learning.js';
import { trialSection } from './today.js';
import { improvementHtml } from './review.js';
import { xhsPage } from './shell.js';

const tx = (key, vars) => esc(t(key, vars));
const url = p => '#/c/' + encodeURIComponent(p.id);
const initial = () => ({ q: '', tab: 'all', format: '', type: '', region: '', showEmpty: false });
let filters = initial();
const label = i => i < 3 ? tx(['xp.memo','nb.improve','nb.next'][i]) : tx('sn.noteLabel', { stage: i === 3 ? 'D+1' : 'D+2' });
const options = (values, selected, name = v => v) => values.map(v =>
  `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(name(v))}</option>`).join('');
const link = p => `<a class="link-btn" href="${url(p)}">${esc(p.title || p.date || '–')}</a>`;
const sourceList = posts => `<ul class="mt-1 grid gap-1 text-[13px]">${posts.map(p => `<li>${esc(p.date)} · ${link(p)}</li>`).join('')}</ul>`;

const expChoices = (p,experiments) => expsFor(experiments,isImage(p)).map(e => {
  const v = p.experiments?.[e.id] || '';
  return `<label class="field"><span class="field-label">${esc(e.name)}</span><select class="input" data-choice="${esc(e.id)}">${options([...new Set(['', ...e.options, v])],v,x => x || '–')}</select></label>`;
}).join('');

export function noteRow(p, experiments) {
  const choices = expsFor(experiments,isImage(p)).filter(e => p.experiments?.[e.id])
    .map(e => {
      const value = p.experiments[e.id];
      return `<label><span>${esc(e.name)} · ${esc(value)}</span>
        <select data-name="${esc(e.name)}" data-choice="${esc(e.id)}" aria-label="${esc(e.name)} · ${esc(p.title)}">${options([...new Set(['',...e.options,value])],value,x => x || '–')}</select></label>`;
    }).join('');
  const cells = notesOf(p).map((v,i) => {
    const title = `${label(i)} · ${esc(p.title)}`;
    // The mirror gives the native textarea its exact wrapped height, including a final empty line.
    const field = `<div class="nb-value">
      <span aria-hidden="true" class="whitespace-pre-wrap">${esc(v)}</span>
      <textarea name="note${i}" rows="1" maxlength="1000" aria-label="${title}" placeholder="＋ ${tx('nb.add')}">\n${esc(v)}</textarea></div>`;
    const tags = !i && choices ? `<div class="nb-chips">${choices}</div>` : '';
    return `<div role="cell" class="nb-field nb-s${i}"><b class="nb-mobile">${label(i)}</b>${field}${tags}</div>`;
  }).join('');
  const button = (action, title, glyph) => `<button type="button" class="icon-btn" data-nb="${action}" title="${title}" aria-label="${title} · ${esc(p.title)}" ${action === 'pin' ? `aria-pressed="${!!p.planningPin}"` : ''}>${icon(glyph,'size-5')}</button>`;
  const actions = button('edit',tx('nb.edit'),'edit') + button('pin',tx(p.planningPin ? 'nb.unpin' : 'nb.pin'),'bookmark');
  return `<div role="row" class="nb-row" data-post="${esc(p.id)}">
    <div role="cell"><div class="text-xs text-muted">${p.no != null ? '#' + esc(p.no) + ' · ' : ''}${esc(p.date)} · ${tx('nf.' + noteFormat(p))}</div>
      <a class="mt-1 block font-semibold hover:underline" href="${url(p)}">${esc(p.title || '–')}</a>
      <div role="status" class="nb-status text-muted text-xs"></div></div>
    ${cells}<div role="cell" class="nb-actions">${actions}</div>
  </div>`;
}

// Both the row and the sheet write exactly the same five fields and experiment choices.
export function notePatch(p, fields, selects) {
  const [experimentNote, improvementNote, nextExperimentNote, d1, d2] = fields.map(a => a.value.trim());
  return { experimentNote, improvementNote, nextExperimentNote, stageNotes:{ d1,d2 }, experiments:choicePatch(p,selects) };
}

function choicePatch(p,selects) {
  const experiments = { ...p.experiments };
  for (const s of selects) {
    if (s.value) experiments[s.dataset.choice] = s.value;
    else delete experiments[s.dataset.choice];
  }
  return experiments;
}

const readPatch = (p,el) => notePatch(p,$$('textarea',el),$$('[data-choice]',el));


export function noteEditor(p, experiments, suggestion = '') {
  const fields = notesOf(p).map((v,i) => `<label class="field ${i < 3 ? 'sm:col-span-2' : ''}"><span class="field-label">${label(i)}</span>
    <textarea class="input" name="note${i}" maxlength="1000" rows="${i ? 3 : 4}" placeholder="${i === 1 ? tx('nb.ph') : i === 2 ? tx('nb.nextPh') : ''}">\n${esc(v)}</textarea></label>`);
  if (suggestion) fields.splice(2,0,suggestion);
  const choices = expChoices(p,experiments);
  return `<form class="grid gap-3"><b class="break-words">${esc(p.title)}</b><div class="grid gap-3 sm:grid-cols-2">${fields.join('')}${choices}</div>
    <p class="text-xs text-muted" role="status">${tx('nb.shared')}</p><div class="flex gap-2"><button type="button" class="btn btn-secondary flex-1" data-cancel>${tx('common.cancel')}</button>
    <button type="submit" class="btn btn-primary flex-1">${tx('common.save')}</button></div></form>`;
}

export async function saveNote(p, patch, origin) {
  const [saved] = await savePosts([{ ...p, ...patch }], { expectedStamps: new Map([[p.id,p.updatedAt]]), origin });
  return saved;
}
const errorText = e => e?.message === 'aborted' || e?.name === 'AbortError' ? t('nb.stale') : t('common.saveFailed', { msg: e?.message ?? '' });

function edit(p, experiments, suggestion) {
  openSheet({ title: t('nb.edit'), body: noteEditor(p,experiments,suggestion), onMount(el,close) {
    for (const field of $$('textarea',el)) {
      autoGrow(field);
      field.addEventListener('input', () => autoGrow(field));
    }
    const append = $('[data-append-fix]',el);
    if (append) append.onclick = () => {
      const field = $('[name=note1]',el);
      const advice = $('[data-fix-text]',el).textContent;
      const next = [field.value.trimEnd(), advice].filter(Boolean).join('\n');
      if (next.length > field.maxLength) return toast(t('nb.long'),{tone:'error'});
      if (!field.value.includes(advice)) field.value = next;
      autoGrow(field);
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
// Describe observed medians separately from the stricter learned recommendation.
function difference(r) {
  const [best,other] = [...r.groups].sort((a,b) => METRIC[r.key].dir * (b.median - a.median));
  const diff = Math.abs(best.median - other.median);
  if (r.groups.length !== 2 || METRIC[r.key].kind !== 'pct' || diff < 0.001) return tx('nb.retest');
  return tx(best.median < other.median ? 'nb.lower' : 'nb.higher',
    { a:best.option, b:other.option, delta:Number((100 * diff).toFixed(1)) });
}

function openingTest(results) {
  const find = key => results.find(r => r.id === 'intro' && r.key === key && r.min >= EXP_MIN &&
    r.groups.length === 2 && r.groups.some(g => g.option === '있음') && r.groups.some(g => g.option === '없음'));
  const exit = find('exit2s'), hold = find('retain5s');
  if (!exit || !hold || (exit.pick && !exit.conflict) || (hold.pick && !hold.conflict)) return '';
  const gap = r => r.groups.find(g => g.option === '있음').median - r.groups.find(g => g.option === '없음').median;
  if (Math.abs(gap(exit)) < 0.001 || Math.abs(gap(hold)) < 0.001 || gap(exit) * gap(hold) <= 0) return '';
  return `<p class="mt-3 text-sm" data-opening-test><b>${tx('nb.next')} · </b>${tx(gap(hold) < 0 ? 'nb.skipIntro' : 'nb.addIntro')}</p>`;
}

function comparison(r, locked) {
  const max = Math.max(0,...r.groups.map(g => g.median ?? 0));
  const advice = locked ? tx('lr.status.locked') : r.min < 2 ? tx('xp.wait')
    : r.min < EXP_MIN ? tx('nb.few') : r.pick ? pick(r) : difference(r);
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
      const results = model.results.filter(r => r.format === f);
      return `<h3 class="mt-4 mb-2 font-semibold">${tx('nf.' + f)}</h3>
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">${results.map(r => comparison(r,model.locked)).join('') || tx('xp.none')}</div>
        ${model.locked ? '' : openingTest(results)}`;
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


// Save each post against its last successful stamp. A later edit can arrive during a write.
export function noteSaver(post, origin, status, delay = 650) {
  let timer, running, dirty = false;
  async function write() {
    try {
      while (dirty) {
        dirty = false;
        status('saving');
        const saved = await saveNote(post, {}, origin);
        post.updatedAt = saved.updatedAt;
      }
      status('saved');
      return true;
    } catch (error) {
      dirty = true;
      status('error',error);
      return false;
    } finally {
      running = null;
    }
  }
  function flush() {
    clearTimeout(timer);
    if (!running && dirty) running = write();
    return running || Promise.resolve(true);
  }
  function update(patch, composing = false) {
    Object.assign(post,patch);
    dirty = true;
    clearTimeout(timer);
    status('pending');
    if (!composing) timer = setTimeout(flush,delay);
  }
  return { update, flush, pending:() => dirty || !!running };
}

function bindInline(rows, posts, refresh, afterSave) {
  const origin = Symbol('notebook');
  const writers = new Map();
  const statuses = new Map();
  const choicesChanged = new Set();
  const busy = () => [...writers.values()].some(w => w.pending());
  let external = false;
  function checkRefresh() {
    if (external && !busy() && !rows.querySelector('textarea:focus,select:focus') && rows.isConnected) {
      external = false;
      refresh();
    }
  }
  const off = onXhsChange(source => {
    if (source !== origin) {
      external = true;
      checkRefresh();
    }
  });
  function showStatus(row) {
    const state = statuses.get(row.dataset.post);
    if (!state) return;
    const box = $('.nb-status',row);
    box.textContent = t('save.' + state.key);
    if (state.error) {
      box.innerHTML = `<span class="text-danger">${esc(errorText(state.error))}</span>
        <button type="button" class="link-btn" data-retry>${tx('nb.retry')}</button>
        <button type="button" class="link-btn" data-discard>${tx('nb.discard')}</button>`;
    }
  }
  function writer(post) {
    if (!writers.has(post.id)) writers.set(post.id,noteSaver(post,origin,(key,error) => {
      statuses.set(post.id,{key,error});
      const row = [...rows.children].find(el => el.dataset.post === post.id);
      if (row) showStatus(row);
      if (error) toast(errorText(error),{tone:'error'});
      if (key === 'saved') {
        afterSave(choicesChanged.delete(post.id));
        queueMicrotask(checkRefresh);
      }
    }));
    return writers.get(post.id);
  }
  const flush = async () => {
    const results = await Promise.all([...writers.values()].map(w => w.flush()));
    return results.every(Boolean) && !busy();
  };
  const getPost = el => posts.find(p => p.id === el.closest('[data-post]')?.dataset.post);
  function input(e) {
    const field = e.target;
    if (!field.matches('textarea')) return;
    field.previousElementSibling.textContent = field.value;
    const post = getPost(field);
    const i = Number(field.name.slice(4));
    const key = ['experimentNote','improvementNote','nextExperimentNote'][i];
    const patch = key ? { [key]:field.value }
      : { stageNotes:{ ...post.stageNotes, [i === 3 ? 'd1' : 'd2']:field.value } };
    writer(post).update(patch,e.isComposing);
  }
  rows.addEventListener('input',input);
  rows.addEventListener('compositionend',input);
  rows.addEventListener('change',e => {
    const select = e.target;
    if (!select.matches('[data-choice]')) return;
    const post = getPost(select);
    const name = select.previousElementSibling;
    name.textContent = select.dataset.name + ' · ' + (select.value || '–');
    const w = writer(post);
    choicesChanged.add(post.id);
    w.update({experiments:choicePatch(post,[select])});
    w.flush();
  });
  rows.addEventListener('focusout', e => {
    if (e.target.matches('textarea')) writers.get(getPost(e.target)?.id)?.flush();
    setTimeout(checkRefresh,0);
  });
  rows.addEventListener('keydown',e => {
    if (!e.isComposing && e.keyCode !== 229 && e.target.matches('textarea') &&
        e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.target.blur();
    }
  });
  rows.addEventListener('click',async e => {
    if (e.target.matches('[data-retry]')) writer(getPost(e.target)).flush();
    if (e.target.matches('[data-discard]')) {
      const post = getPost(e.target);
      writers.delete(post.id);
      statuses.delete(post.id);
      if (await flush()) refresh();
    }
  });
  const hide = () => { if (document.visibilityState === 'hidden') flush(); };
  const leave = e => {
    if (!busy()) return;
    flush();
    e.preventDefault();
    e.returnValue = '';
  };
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('pagehide',flush);
  window.addEventListener('beforeunload',leave);
  return { flush, showStatus, destroy() {
    off();
    document.removeEventListener('visibilitychange',hide);
    window.removeEventListener('pagehide',flush);
    window.removeEventListener('beforeunload',leave);
  } };
}

export async function renderNotes({ isCurrent, keepY }) {
  const [all,settings,learning,projects,trials,baseline] = await Promise.all([
    listPosts(),getSettings(),loadLearning(),listProjects(),listTrials(),activeBaseline(),
  ]);
  if (!isCurrent()) return null;
  const posts = ordered(all);
  const newest = [...posts].reverse();
  const { experiments } = settings;
  const compute = () => learnModel(posts.filter(isVideo),baseline,learning,{ experiments,trials,accountPosts:posts });
  let model = compute();
  const types = [...new Set(posts.map(p => p.contentType).filter(Boolean))];
  if (!types.includes(filters.type)) filters.type = '';
  if (!posts.some(hasMemo)) filters.showEmpty = true;
  const select = (key, values, title) => `<select class="input" data-filter="${key}" aria-label="${tx('nb.' + key)}">${options(['',...values],filters[key],v => v ? title(v) : t('nb.' + key))}</select>`;
  const root = xhsPage({ nav:'home',wide:true,title:t('nb.title'),body:`
    <nav class="segmented segmented-2 mb-4 max-w-md"><a class="seg" href="#/">${tx('nb.plan')}</a><a class="seg is-active" aria-current="page" href="#/experiments">${tx('nb.title')}</a></nav>
    <div class="nb-tools">
      <div class="segmented grid-cols-5" data-tabs>${['all','stage','improve','next','pins'].map(tab => `<button class="seg" data-tab="${tab}">${tx('nb.' + tab)} <span></span></button>`).join('')}</div>
      <input class="input" type="search" value="${esc(filters.q)}" aria-label="${tx('nb.search')}" placeholder="${tx('nb.search')}" data-query>
    </div>
    <div class="nb-filters my-3">
      ${select('format',FORMATS,v => t('nf.'+v))}${select('type',types,v => v)}${select('region',['kr','cn','other'],v => t('oi.region.'+v))}
      <label class="flex items-center gap-2"><input type="checkbox" data-empty ${filters.showEmpty ? 'checked' : ''}>${tx('nb.empty')}</label>
      <button class="link-btn" data-reset>${tx('nb.reset')}</button>
    </div>
    <p class="text-xs text-muted mb-2">${tx('nb.inline')}</p>
    <div class="nb-table" role="table" aria-label="${tx('nb.title')}">
      <div class="nb-row nb-head" role="row">${[tx('nb.post'),label(0),label(1),label(2),label(3),label(4),tx('nb.actions')].map(x => `<div role="columnheader">${x}</div>`).join('')}</div>
      <div role="rowgroup" data-rows></div></div>
    <div class="flex flex-wrap justify-between gap-2 mt-2 text-xs text-muted"><span class="flex items-center gap-1">${icon('edit','size-4')} ${tx('nb.edit')}</span><span class="flex items-center gap-1">${icon('bookmark','size-4')} ${tx('nb.pin')}</span></div>
    <div data-results></div><div class="mt-4 grid gap-3 md:grid-cols-2" data-trials></div>` });
  const rows = $('[data-rows]',root);
  function counts() {
    const active = (b,yes) => { b.classList.toggle('is-active',yes); b.setAttribute('aria-pressed',String(yes)); };
    for (const b of $$('[data-tab]',root)) {
      const tab = b.dataset.tab;
      active(b,tab === filters.tab);
      $('span',b).textContent = newest.filter(p => noteMatches(p,{ ...filters,tab })).length;
    }
  }
  function draw() {
    counts();
    rows.innerHTML = newest.filter(p => noteMatches(p,filters)).map(p => noteRow(p,experiments)).join('') ||
      `<div role="row"><div role="cell" class="p-6 text-center text-sm text-muted">${tx(posts.length ? 'nb.none' : 'nb.start')}</div></div>`;
    for (const row of rows.children) inline.showStatus(row);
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
  rows.addEventListener('click',async e => {
    const button = e.target.closest('[data-nb]');
    if (!button || button.disabled) return;
    const p = posts.find(r => r.id === button.closest('[data-post]').dataset.post);
    if (!p || !(await inline.flush())) return;
    if (button.dataset.nb === 'edit') return edit(p,experiments,improvementHtml(p,posts,baseline,model));
    button.disabled = true;
    try {
      await saveNote(p,{ planningPin: !p.planningPin });
      toast(t(p.planningPin ? 'nb.removed' : 'nb.added'));
    } catch (err) { toast(errorText(err),{ tone:'error' }); }
    finally { button.disabled = false; }
  });
  bindLearning(root);
  const inline = bindInline(rows, posts, () => {
    if (isCurrent()) navigate('/experiments',{ replace:true });
  }, choicesChanged => {
    if (!isCurrent()) return;
    counts();
    if (!choicesChanged) return;
    model = compute();
    analysis();
  });
  draw();
  analysis();
  settleScroll({ keepY });
  return { kind:'experiment-notes', flush:inline.flush, destroy:inline.destroy };
}
