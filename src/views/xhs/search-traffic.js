import { t } from '../../i18n/index.js';
import { confirmDialog, esc, openSheet, toast } from '../../ui/dom.js';
import { chinaDay } from '../../xhs/decisions.js';
import { searchLimit, searchReading } from '../../xhs/search-traffic.js';
import { savePosts, stageFromDates } from '../../xhs/store.js';

const say = (key,vars) => esc(t('trafficTerms.' + key,vars));

function ranking(post, reading) {
  const {date,terms} = reading;
  const max = terms[0].count || 1;
  const total = terms.reduce((sum,row) => sum + row.count,0);
  const stage = stageFromDates(post.date,date);
  return `<div class="mt-3 border-t border-line pt-2 text-[13px]">
    <div class="flex items-center justify-between gap-2">
      <b>${esc([stage,date].filter(Boolean).join(' · '))}</b>
      <button type="button" class="link-btn" data-search-edit="${date}">${esc(t('ads.edit'))}</button>
    </div>
    <ol class="my-2 grid gap-2">${terms.map(({term,count}) => `<li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
      <span class="break-all text-[14px]">${esc(term)}</span><b class="tabular-nums">${say('visits',{n:count})}</b>
      <div class="progress col-span-full mt-1" aria-hidden="true"><span style="width:${count/max*100}%;background:var(--st-editing)"></span></div>
    </li>`).join('')}</ol>
    <p class="text-muted">${say('total',{n:terms.length,total})}</p>
  </div>`;
}

export function searchTrafficHtml(post) {
  const [latest,...older] = post.searchTraffic ?? [];
  return `<section class="mt-3 rounded-[12px] border border-line p-3" data-search-traffic>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-semibold">${say('title')}</h3>
      <button type="button" class="btn btn-secondary btn-sm" data-search-add>+ ${say('add')}</button>
    </div>
    ${latest ? ranking(post,latest) : `<p class="mt-1 text-[13px] text-muted">${say('empty')}</p>`}
    ${older.length ? `<details class="mt-2"><summary class="link-btn cursor-pointer">${say('earlier',{n:older.length})}</summary>
      ${older.map(row => ranking(post,row)).join('')}</details>` : ''}
  </section>`;
}

export function bindSearchTraffic(root, post) {
  const panel = root.querySelector('[data-search-traffic]');
  panel.addEventListener('click',e => {
    const button = e.target.closest('[data-search-add],[data-search-edit]');
    if (!button) return;
    const history = post.searchTraffic ?? [];
    const current = history.find(r => r.date === button.dataset.searchEdit);
    const today = chinaDay();
    openSheet({
      title:t('trafficTerms.title'),
      body:`<form class="grid gap-3" data-search-form>
        <label class="field"><span class="field-label">${say('date')}</span>
          <input class="input" type="date" name="date" min="${esc(post.date)}" max="${today}" value="${current?.date ?? today}" required></label>
        <p class="text-[13px] text-muted">${say('hint')}</p>
        <div class="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
          <b class="text-[13px]">${say('term')}</b><b class="text-[13px]">${say('count')}</b>
          ${Array.from({length:searchLimit},(_,i) => `<input class="input" name="term" aria-label="${say('term')} ${i+1}" value="${esc(current?.terms[i]?.term)}">
            <input class="input" name="count" aria-label="${say('count')} ${i+1}" type="number" min="0" step="1" inputmode="numeric" value="${current?.terms[i]?.count ?? ''}">`).join('')}
        </div>
        <p role="alert" class="text-[13px] text-danger"></p>
        <div class="flex flex-wrap items-center justify-end gap-2">
          ${current ? `<button class="link-btn text-danger mr-auto" type="button" data-remove>${esc(t('common.delete'))}</button>` : ''}
          <button type="button" class="btn btn-secondary btn-sm" data-cancel>${esc(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
        </div>
      </form>`,
      onMount(sheet,close) {
        const form = sheet.querySelector('form');
        const error = form.querySelector('[role=alert]');
        const other = history.filter(r => r !== current);
        const expectedStamps = new Map([[post.id,post.updatedAt]]);
        async function persist(searchTraffic) {
          if (form.inert) return;
          form.inert = true;
          try {
            await savePosts([{...post,searchTraffic}],{expectedStamps});
            close();
            toast(t('common.saved'));
          } catch (err) {
            error.textContent = err.message === 'aborted' || err.name === 'AbortError'
              ? t('nb.stale') : t('common.saveFailed',{msg:err.message});
            form.inert = false;
          }
        }
        form.querySelector('[data-cancel]').onclick = () => close();
        if (current) form.querySelector('[data-remove]').onclick = async () => {
          if (await confirmDialog({title:t('trafficTerms.remove',{date:current.date}),danger:true,confirmText:t('common.delete')})) await persist(other);
        };
        form.onsubmit = event => {
          event.preventDefault();
          const {date,term,count} = form.elements;
          const rows = Array.from(term,(field,i) => ({
            term:field.value, count:count[i].value === '' ? null : count[i].valueAsNumber
          }));
          const reading = searchReading(date.value,rows);
          if (reading.error) error.textContent = t('trafficTerms.' + reading.error);
          else if (other.some(r => r.date === reading.date)) error.textContent = t('trafficTerms.duplicate');
          else return persist([...other,reading]);
        };
      },
    });
  });
}
