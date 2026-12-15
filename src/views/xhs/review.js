import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { fmt } from '../../xhs/format.js';
import { RATES } from '../../xhs/funnel.js';
import { review, weekly, editKey } from '../../xhs/review.js';
import { actionLabel, hitBadge } from './decisions.js';

const say = (k, v) => esc(t('coach.'+k,v));
const name = (k) => t(k in RATES ? 'fn.m.'+k : 'm.'+k);
const number = (k,v) => fmt(k in RATES ? 'ctr' : k,v);
const tone = (k) => ({great:'cf-good',solid:'cf-good',fix:'cf-bad',soft:'cf-mid',even:'cf-mid'}[k] ?? 'bg-surface-2');
const fact = (m) => say('compare',{metric:name(m.key),now:number(m.key,m.value),base:number(m.key,m.base)});
const keep = { views:'keepStory',ctr:'keepCtr',retain5s:'keepOpening',completion:'keepDepth',saveRate:'keepEngage',interactionRate:'keepEngage' };

export function instruction(post,step,metric) {
  const k = editKey(post,step,metric);
  return instructionText(k);
}

export function instructionText(k) {
  return esc(t((k.startsWith('img') || ['completion','follow','opening'].includes(k) ? 'fb.do.' : 'coach.')+k));
}

// Suggestions stay separate from what the creator wrote until explicitly added and saved.
export function improvementHtml(post,posts,baseline,model) {
  const r = review(post,posts,baseline,model);
  const f = r.edit;
  if (!f || !r.facts.length) return '';
  return `<aside class="sm:col-span-2 rounded-xl bg-surface-2 p-3 text-[13px]">
    <b>${esc(t('nb.suggest'))}</b>
    <p class="text-muted my-1">D+1 · ${r.version ? 'V' + esc(r.version) + ' · ' : ''}${fact(f.m)}</p>
    <p data-fix-text>${instruction(post,f.step,f.m.key)}</p>
    <button class="link-btn mt-2" type="button" data-append-fix>＋ ${esc(t('nb.append'))}</button></aside>`;
}

export function reviewHtml(post,posts,baseline,model) {
  const r = review(post,posts,baseline,model);
  const good = r.facts.filter((f) => f.state > 0).length;
  const weak = r.facts.filter((f) => f.state < 0).length;
  const title = `<h2 class="flex flex-wrap items-center gap-2 text-[17px] font-bold">${say('report')}<span class="badge ${tone(r.grade)}">${say(r.grade)}</span></h2>`;
  if (!r.facts.length) return title + `<p class="text-[13px] text-muted">${say(r.grade === 'few' ? 'compareInsufficient' : 'first')}</p>`;
  const f = r.edit;
  const seg = f?.segment;
  const explanation = `<details class="text-[13px]"><summary class="cursor-pointer">${say('facts',{n:r.facts.length,good,weak})}</summary>
    <ul class="my-2">${r.facts.map((v) => `<li>${fact(v)} (n=${v.n}${v.n===2?' · '+say('ref'):''})</li>`).join('')}</ul>${say('gradeRule')}</details>`;
  return `<div class="grid gap-2 text-[14px] leading-relaxed">${title}${explanation}
    ${r.keep ? `<div><b>${say('keep')}</b> · ${fact(r.keep)}<p>${say(r.keep.key === 'ctr' && f?.step === 'traffic' ? 'keepCtrOnly' : keep[r.keep.key])}</p></div>` : ''}
    ${f ? `<div class="border-l-2 border-ink pl-3"><b>${say('nextEdit')}</b>
      <p class="text-[13px] text-muted">${r.version ? 'V'+r.version+' · ' : ''}${fact(f.m)}</p>
      <p>${seg ? say('segment',{from:seg.from,to:seg.to,loss:fmt('ctr',seg.loss)})+' ' : ''}${instruction(post,f.step,f.m.key)}</p>
      <p class="mt-1 text-[13px] text-muted">${say('watch',{metric:name(f.m.key)})}</p></div>` : ''}
    ${post.contentType ? `<p><b>${say('topic')}</b> · ${say(r.topic,{n:r.n})}</p>` : ''}</div>`;
}

export function listReview(post,posts,baseline,model,growth,choice) {
  const r = review(post,posts,baseline,model);
  const last = choice.performance.at(-1);
  const items = [growth.paired ? 'D+2 '+say(growth.trend) : 'D+2 –',last ? say('record')+' · '+say(last.status) : '',actionLabel(choice)];
  return `<div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-relaxed">${hitBadge(choice)}<span class="badge ${tone(r.grade)}">D+1 · ${say(r.grade)}</span>${items.filter(Boolean).map((x) => `<span>${x}</span>`).join(' · ')}</div>`;
}

export function weeklyHtml(posts,baseline) {
  const x = weekly(posts,baseline);
  if (!x) return '';
  const step = {ctr:'click',exposure:'traffic',exit2s:'opening',retain5s:'opening',avgWatchRatio:'depth',interactionRate:'engage'}[x.key];
  return `<section class="mb-4 border-l-2 border-ink pl-3 text-[14px] leading-relaxed">
    <h2 class="font-bold">${say('weekly')} · ${esc(name(x.key))}</h2>
    <p>${say('weeklyFact',{...x,metric:name(x.key),now:number(x.key,x.value),base:number(x.key,x.base)})}</p>
    <p>${instruction({},step,x.key)}</p></section>`;
}
