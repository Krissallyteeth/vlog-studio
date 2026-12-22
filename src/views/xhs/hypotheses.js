import { t } from '../../i18n/index.js';
import { $, esc, openSheet, confirmDialog, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { ordered } from '../../xhs/stats.js';
import { chinaDay } from '../../xhs/decisions.js';
import { saveHypothesis, deleteHypothesis } from '../../xhs/hypotheses.js';
import { buildBoard, identity, rules, statuses } from '../../xhs/hypothesis-board.js';

const msg = (key,vars) => esc(t('hyp.' + key,vars));
const title = p => esc(p.title || p.date || t('xg.untitled'));
const link = (p, checkpoint) => p ? `<a class="link-btn break-words" href="#/c/${encodeURIComponent(p.id)}${checkpoint ? '/checkpoints' : ''}">${title(p)} ↗</a>` : '';
const options = (values, selected) => values.map(v => `<option value="${v}" ${selected === v ? 'selected' : ''}>${msg(v)}</option>`).join('');
const field = (key,html) => `<label class="field min-w-0"><span class="field-label">${msg(key)}</span>${html}</label>`;
const area = (key,v,n) => `<textarea name="${key}" maxlength="${n}" class="textarea" rows="2">${esc(v)}</textarea>`;

function edit(posts, cards, row) {
  const sorted = ordered(posts).reverse();
  const types = [...new Set([...sorted.flatMap(p => [p.contentType,...(p.subTypes || [])]),row?.scope,row?.topic].filter(Boolean))];
  const type = key => field(key,`<select class="input" name="${key}"><option value="">${msg('any')}</option>
    ${types.map(v => `<option ${row?.[key] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`);
  const postSelect = (name,id) => `<select class="input" name="${name}" aria-label="${msg('post')}"><option value="">${msg('none')}</option>
    ${id && !sorted.some(p=>p.id === id) ? `<option selected value="${esc(id)}">${msg('none')}</option>` : ''}
    ${sorted.map(p=>`<option value="${esc(p.id)}" ${id === p.id ? 'selected' : ''}>${title(p)}</option>`).join('')}</select>`;
  const log = item => `<div data-log class="grid min-w-0 gap-2 rounded-xl bg-surface-2 p-3">
    <div class="flex items-center justify-between gap-2"><input type="date" aria-label="${msg('date')}" required name="date" class="input min-w-0" value="${esc(item.date)}">
      <button type="button" class="text-danger shrink-0 text-[13px]" data-remove>${esc(t('common.delete'))}</button></div>
    ${postSelect('ref',item.postId)}
    <textarea class="textarea" rows="2" required name="note" aria-label="${msg('evidence')}" maxlength="2000">${esc(item.note)}</textarea></div>`;
  return openSheet({
    title:t(row ? 'hyp.edit' : 'hyp.add'),
    body:`<form class="grid grid-cols-1 gap-3">
      ${field('text',area('text',row?.text,1500))}
      ${row?.sources?.length ? `<p class="text-[12px] text-muted">${msg('linked')}</p>` : ''}
      ${field('rule',`<select class="input" name="rule">${options(rules,row?.rule)}</select>`)}
      <div data-scope class="grid grid-cols-2 gap-2">${type('scope')}${type('topic')}</div>
      ${field('status',`<select class="input" name="status">${options(statuses,row?.status)}</select>`)}
      ${field('next',area('next',row?.next,1000))}
      ${field('post',postSelect('postId',row?.postId || row?.post?.id))}
      ${field('evidence',area('evidence',row?.evidence,3000))}
      <div data-logs class="grid grid-cols-1 gap-2">${(row?.logs || []).map(log).join('')}</div>
      <button type="button" class="btn btn-secondary btn-sm" data-append>+ ${msg('append')}</button>
      <p role="alert" hidden class="text-danger text-[13px]"></p>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" data-cancel class="btn btn-secondary">${esc(t('common.cancel'))}</button>
        <button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button></div></form>`,
    onMount(el,close) {
      const form = $('form',el);
      const submit = $('button[type=submit]',el);
      const update = () => { $('[data-scope]',form).hidden = form.elements.rule.value === 'manual'; };
      update();
      form.elements.rule.onchange = update;
      $('[data-cancel]',form).onclick = () => close();
      $('[data-append]',form).onclick = () => {
        $('[data-logs]',form).insertAdjacentHTML('beforeend',log({date:chinaDay()}));
        $('[data-log]:last-child textarea',form).focus();
      };
      form.onclick = e => e.target.closest('[data-remove]')?.closest('[data-log]')?.remove();
      form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        const data = Object.fromEntries(['text','scope','topic','postId','status','next','rule','evidence'].map(k => [k,form.elements[k].value]));
        data.logs = [...form.querySelectorAll('[data-log]')].map(block => ({
          date:$('[name=date]',block).value, postId:$('[name=ref]',block).value, note:$('textarea',block).value.trim(),
        }));
        if (!identity(data.text)) return form.elements.text.focus();
        const alert = $('[role=alert]',el);
        submit.disabled = true;
        try {
          if (cards.some(c => c !== row && identity(c.text) === identity(data.text))) throw new Error('Duplicate hypothesis');
          await saveHypothesis(row?.key ? row : null,data);
          close();
          toast(t('common.saved'));
        } catch (error) {
          alert.textContent = t(error.message === 'Duplicate hypothesis' ? 'hyp.duplicate' : 'hyp.retry');
          alert.hidden = false;
          alert.scrollIntoView({block:'nearest'});
        } finally { submit.disabled = false; }
      };
    }
  });
}

const value = (key,n) => n == null ? '–' : key === 'views' ? n.toLocaleString('en-US')
  : key === 'watch' ? msg('seconds',{n}) : (n*100).toFixed(key === 'save' ? 2 : 1)+'%';
function score(row) {
  if (!row.automated) return msg('entries',{n:(row.logs?.length || 0)+row.sources.length+Number(Boolean(row.key && (row.evidence || row.post)))});
  if (row.groups) return row.groups.map(g => msg(g.orientation,{n:g.count})).join(' · ');
  return msg('summary',{n:row.samples.length,p:row.positive,m:row.negative,z:row.samples.length-row.positive-row.negative});
}
function details(row) {
  if (!row.automated) return '';
  const criteria = [msg(row.rule),esc(row.scope),esc(row.topic)].filter(Boolean).join(' · ');
  const groups = row.groups;
  const comparison = groups?.every(g => g.count >= 2) ? msg('medians',{
    a:value('views',groups[0].median),b:value('views',groups[1].median),
  }) : '';
  const hint = groups ? msg('groupHint') : msg('voteHint');
  return `<div class="my-2 rounded-xl bg-surface-2 p-3 text-[13px]">
    <b>${criteria}</b>
    <p class="my-1 text-muted">${msg('valid')} ${hint} ${row.skipped ? msg('skip',{n:row.skipped}) : ''}</p>
    ${comparison ? `<p class="font-semibold">${comparison}</p>` : ''}
    ${!groups && row.samples.length ? `<p class="mt-2 text-muted">${msg('order')}</p>` : ''}
    ${row.samples.map(s => {
      const content = groups ? msg(s.post.videoOrient,{n:1})+' · 视频推荐 '+value('views',s.video.views)
        : s.keys.map(k => `<span>${msg(k)} ${value(k,s.home[k])} / ${value(k,s.video[k])}</span>`).join('');
      return `<div class="mt-2 border-t border-line pt-2">
        ${groups ? '' : `<b>${msg(s.sign > 0 ? 'yes' : s.sign < 0 ? 'no' : 'tie')}</b>`}
        ${esc(s.post.date)} ${link(s.post)}
        <div class="mt-1 flex flex-wrap gap-x-4 tabular-nums">${content}</div></div>`;
    }).join('')}
    ${row.rule === 'quality' ? `<p class="mt-2 text-muted">${msg('watchNote')}</p>` : ''}
    </div>`;
}
function item(row,i,byId) {
  const notes = [...row.sources, ...(row.logs || []).map(l => ({date:l.date,evidence:l.note,post:byId.get(l.postId)}))];
  if (row.key && (row.post || row.evidence)) notes.push(row);
  const tone = row.state === 'support' ? 'text-accent' : row.state === 'oppose' ? 'text-danger' : 'text-muted';
  return `<li class="min-w-0 border-t border-line py-3 [overflow-wrap:anywhere]">
    <div class="flex flex-wrap items-center gap-2 text-[12px] text-muted">
      <strong class="badge bg-surface-2 ${tone}">${msg(row.state)}</strong>
      ${row.override ? msg('override') : row.automated ? 'D+1 · '+msg('auto') : msg('manual')}
      ${row.label ? esc(row.label) : ''}
      <button class="link-btn ml-auto py-1" data-hyp-edit="${i}">${msg('manage')}</button>
      ${row.key ? `<button class="text-danger py-1" data-hyp-delete="${i}">${esc(t('common.delete'))}</button>` : ''}
    </div>
    <p class="my-1 whitespace-pre-wrap text-[15px] font-semibold">${esc(row.text)}</p>
    ${row.next ? `<p class="mb-2 whitespace-pre-wrap text-[13px]"><b class="text-accent">${msg('next')}</b> · ${esc(row.next)}</p>` : ''}
    <details class="text-[13px]"><summary class="cursor-pointer text-muted">${score(row)} · ${msg('evidence')}</summary>
      ${row.override && row.automated ? msg('auto')+' · '+msg(row.calculated) : ''}
      ${details(row)}
      ${notes.sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(s=>`<div class="mt-2 border-l-2 border-line pl-3">
        <span class="text-muted">${esc(s.date)} ${esc(s.stage)} ${esc(s.label)}</span> ${link(s.post,s.checkpoint)}
        <p class="whitespace-pre-wrap">${esc(s.evidence)}</p></div>`).join('')}
    </details>
  </li>`;
}

export function bindHypotheses(host,posts,rows) {
  const cards = buildBoard(rows,posts);
  const byId = new Map(posts.map(p => [p.id,p]));
  host.innerHTML = `<div class="flex flex-wrap items-center gap-2">
    <h2 class="mr-auto font-semibold">${msg('title')} <span class="text-muted">${cards.length}</span></h2>
    <button class="btn btn-secondary btn-sm" data-hyp-add>${icon('plus','size-4')}${msg('add')}</button></div>
    <p class="my-2 text-[12px] text-muted">${msg('hint')} ${msg('caution')}</p>
    <div class="mb-2 flex flex-wrap gap-2">
      <input type="search" class="input min-w-0 flex-1" placeholder="${msg('search')}" aria-label="${msg('search')}">
      <select class="input !w-auto" aria-label="${msg('status')}"><option value="">${msg('all')}</option>${options(statuses.slice(1))}</select>
    </div><ul></ul>
    <button class="link-btn text-[13px]" data-hyp-more aria-expanded="true">${msg('less')}</button>`;
  const search = $('input',host);
  const filter = $('select',host);
  const list = $('ul',host);
  const more = $('[data-hyp-more]',host);
  let full = true;
  function render() {
    const q = search.value.trim().toLowerCase();
    const matches = cards.map((row,i) => ({row,i})).filter(({row}) => {
      if (filter.value && filter.value !== row.state) return false;
      const fields = [row.text,row.label,row.latest,row.evidence,row.post?.title,row.next,row.scope,row.topic,msg(row.rule),
        ...row.sources.flatMap(s => [s.label,s.stage,s.post?.title,s.evidence,s.date]), ...row.samples.map(s=>s.post.title),
        ...(row.logs || []).flatMap(l=>[l.note,l.date,byId.get(l.postId)?.title])];
      return fields.join(' ').toLowerCase().includes(q);
    });
    more.hidden = matches.length <= 3;
    more.textContent = t(full ? 'hyp.less' : 'hyp.more');
    more.setAttribute('aria-expanded',String(full));
    list.innerHTML = (full ? matches : matches.slice(0,3)).map(({row,i})=>item(row,i,byId)).join('') ||
      `<li class="text-muted">${esc(t('ideas.none'))}</li>`;
  }
  more.onclick = () => { full = !full; render(); };
  search.oninput = filter.onchange = () => { full = true; render(); };
  $('[data-hyp-add]',host).onclick = () => edit(posts,cards);
  list.onclick = async event => {
    const action = event.target.closest('button')?.dataset;
    if (!action) return;
    if (action.hypEdit != null) return edit(posts,cards,cards[action.hypEdit]);
    const row = cards[action.hypDelete];
    if (!row || !await confirmDialog({title:t('hyp.remove'),message:row.text,confirmText:t('common.delete'),danger:true})) return;
    try { await deleteHypothesis(row); } catch { toast(t('hyp.retry')); }
  };
  render();
}
