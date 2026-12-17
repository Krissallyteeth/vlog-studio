import { t } from '../../i18n/index.js';
import { $, esc, openSheet, confirmDialog, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { ordered } from '../../xhs/stats.js';
import { saveHypothesis, deleteHypothesis } from '../../xhs/hypotheses.js';

const msg = (key,vars) => esc(t('hyp.' + key,vars));
const title = p => esc(p.title || p.date || t('xg.untitled'));

function edit(posts,row) {
  return openSheet({
    title:t(row ? 'hyp.edit' : 'hyp.add'),
    body:`<form class="grid gap-3">
      <label class="field"><span class="field-label">${msg('text')}</span>
        <textarea name="text" required maxlength="1500" class="textarea" rows="3">${esc(row?.text)}</textarea></label>
      <label class="field"><span class="field-label">${msg('evidence')}</span>
        <textarea name="evidence" maxlength="3000" class="textarea" rows="3">${esc(row?.evidence)}</textarea></label>
      <label class="field min-w-0"><span class="field-label">${msg('post')}</span>
        <select name="postId" class="input"><option value="">${msg('none')}</option>
        ${ordered(posts).reverse().map(p=>`<option value="${esc(p.id)}" ${row?.post?.id === p.id ? 'selected' : ''}>${title(p)}</option>`).join('')}</select></label>
      <p role="alert" hidden class="text-danger text-[13px]"></p>
      <div class="grid grid-cols-2 gap-2">
        <button class="btn btn-secondary" type="button">${esc(t('common.cancel'))}</button>
        <button class="btn btn-primary" type="submit">${esc(t('common.save'))}</button>
      </div></form>`,
    onMount(el,close) {
      const form = $('form',el);
      const submit = $('button[type=submit]',el);
      $('button[type=button]',el).onclick = () => close();
      form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        const data = Object.fromEntries(new FormData(form));
        if (!data.text.trim()) return form.elements.text.focus();
        submit.disabled = true;
        try {
          await saveHypothesis(row,data);
          close();
          toast(t('common.saved'));
        } catch {
          submit.disabled = false;
          const alert = $('[role=alert]',el);
          alert.textContent = t('hyp.retry');
          alert.hidden = false;
        }
      };
    }
  });
}

function item(row,i) {
  const { date, label, text, evidence, post, stage, checkpoint } = row;
  return `<li class="min-w-0 border-t border-line py-2 [overflow-wrap:anywhere]">
    <div class="flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
      ${label ? `<strong class="badge bg-surface-2">${esc(label)}</strong>` : ''}
      <span>${esc(date)} ${esc(stage)}</span>
      ${post ? `<a class="link-btn min-w-0" href="#/c/${encodeURIComponent(post.id)}${checkpoint ? '/checkpoints' : ''}">${title(post)} ↗</a>` : ''}
      ${row.key ? `<div class="ml-auto flex gap-3"><button class="link-btn py-1" data-hyp-edit="${i}">${esc(t('ads.edit'))}</button>
      <button class="text-danger py-1" data-hyp-delete="${i}">${esc(t('common.delete'))}</button></div>` : ''}
    </div>
    <p class="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed">${esc(text)}</p>
    ${evidence ? `<details class="mt-1 text-[13px] text-muted"><summary class="cursor-pointer">${msg('evidence')}</summary><p class="mt-1 whitespace-pre-wrap">${esc(evidence)}</p></details>` : ''}
  </li>`;
}

export function bindHypotheses(host,posts,rows) {
  const limit = 3;
  host.innerHTML = `<div class="flex flex-wrap items-center gap-2">
    <h2 class="mr-auto font-semibold">${msg('title')} <span class="text-muted">${rows.length}</span></h2>
    ${rows.length > limit ? `<button class="link-btn text-[13px]" aria-expanded="false" data-hyp-more>${msg('more')}</button>` : ''}
    <button class="btn btn-secondary btn-sm" data-hyp-add>${icon('plus','size-4')}${msg('add')}</button>
    </div>
    <p class="my-2 text-[12px] text-muted">${msg('hint')}</p>
    <input type="search" hidden class="input mb-2" placeholder="${msg('search')}" aria-label="${msg('search')}">
    <ul></ul>`;
  const search = $('input',host);
  const list = $('ul',host);
  const more = $('[data-hyp-more]',host);
  function render() {
    const q = search.value.trim().toLowerCase();
    list.innerHTML = (search.hidden ? rows.slice(0,limit) : rows).map((row,i) =>
      [row.text,row.label,row.date,row.stage,row.evidence,row.post?.title].join(' ').toLowerCase().includes(q) ? item(row,i) : ''
    ).join('') || (q ? `<li class="text-muted">${esc(t('ideas.none'))}</li>` : '');
  }
  if (more) more.onclick = () => {
    search.hidden = !search.hidden;
    search.value = '';
    more.textContent = t(search.hidden ? 'hyp.more' : 'hyp.less');
    more.setAttribute('aria-expanded',String(!search.hidden));
    render();
  };
  search.oninput = render;
  $('[data-hyp-add]',host).onclick = () => edit(posts);
  list.onclick = async event => {
    const action = event.target.closest('button')?.dataset;
    if (!action) return;
    if (action.hypEdit != null) return edit(posts,rows[action.hypEdit]);
    const row = rows[action.hypDelete];
    if (!row || !await confirmDialog({title:t('hyp.remove'),message:row.text,confirmText:t('common.delete'),danger:true})) return;
    try { await deleteHypothesis(row); } catch { toast(t('hyp.retry')); }
  };
  render();
}
