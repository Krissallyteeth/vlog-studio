import { t } from '../../i18n/index.js';
import { esc, toast } from '../../ui/dom.js';
import { fmt, yuan } from '../../xhs/format.js';
import { notifyChanged } from '../../xhs/store.js';
import { writeDecision } from '../../xhs/db.js';
import { patterns, recordKey, matchResults, outcomeStats, snapshot } from '../../xhs/outcomes.js';

const msg = (k,v) => esc(t('coach.'+k,v));
const goal = (k) => k === 'follow' ? '关注' : '点赞收藏';
const money = (v) => Number.isFinite(v) ? yuan(v) : '–';
const rate = (v) => fmt('ctr',v) || '–';

export function logHtml(post,d,logs,posts) {
  const own = logs.filter((l)=>l.postId === post.id);
  const frozen = own.some((l)=>l.key === recordKey(post,d));
  const capture = !frozen && ['more','start','stop','hold'].includes(d.action) && d.ceiling > 0 &&
    !['limit','bundle','unsupported','data','few','skipQuote','boughtQuote'].includes(d.reason);
  const history=matchResults(posts,own).map((r)=>{
    const l=r.log;
    return `<li class="border-t border-line py-2"><strong>${msg(l.action)} · ${msg('frozen',{date:l.at.replace('T',' '),goal:goal(l.goal),amount:money(l.amount),cap:money(l.ceiling)})}</strong>
      <p>${msg('behind',{views:l.views??'–',ctr:rate(l.ctr),base:money(l.usual)})}</p>
      <p>${r.evaluated ? msg(r.efficient?'within':'over')+' · '+msg('actual',{amount:money(r.spend),result:r.result,cost:money(r.cost)}) : msg('pending')}</p></li>`;
  }).join('');
  return `${capture?`<button type="button" id="record-ad-decision" class="btn btn-secondary btn-sm mt-2">${msg('saveOpinion')}</button><p class="text-[12px] text-muted mt-1">${msg('saveHelp')}</p>`:''}
    ${history?`<details class="mt-2 text-[13px]"><summary class="cursor-pointer font-semibold">${msg('track')} (${own.length})</summary><ul>${history}</ul></details>`:''}`;
}

export function bindRecord(root,post,d) {
  root.querySelector('#record-ad-decision')?.addEventListener('click',async(e)=>{
    const btn=e.currentTarget;
    btn.disabled=true;
    try {
      const saved=await writeDecision(snapshot(post,d));
      toast(t(saved?'coach.savedOpinion':'today.stale'));
      notifyChanged();
    } catch { btn.disabled=false; toast(t('coach.fail')); }
  });
}

export function trackingHtml(posts,logs) {
  const ids=new Set(posts.map((p)=>p.id));
  const stats=outcomeStats(matchResults(posts,logs.filter((l)=>ids.has(l.postId))));
  return `<section class="card mb-3 text-[14px] leading-relaxed"><h3 class="font-semibold">${msg('track')}</h3>
    <p>${msg('unscored',stats)}</p>${[['hit',stats.followed],['against',stats.against],['prediction',stats.predicted]].map(([k,x])=>x.n ? `<p>${msg(k,x)}</p>` : '').join('')}
    <p class="text-[13px] text-muted">${msg('trackNote')}</p></section>`;
}

export function learningBrief(posts) {
  const x=patterns(posts);
  const top=x.types.filter((row)=>row.n>=3);
  const tip=top.length>=2 && top[0].views>top[1].views ? msg('topicTip',{topic:top[0].name,n:top[0].n}) : '';
  const recovery=x.low>=2 ? msg('recovery',{base:fmt('views',x.base),n:x.low,r:x.recovered,pace:rate(x.pace)}) : '';
  const dayRows=x.days.map((r)=>`<p>${esc(r.name)} · ${r.groups.map((g)=>esc(t('date.weekdays')[g.day])+' '+fmt('views',g.views)+' (n='+g.n+')').join(' / ')}</p>`).join('');
  const repeats=x.repeats.filter((r)=>r.n>=2).map((r)=>`<p>${msg('repeatCost',{goal:goal(r.goal),n:r.n,pct:(r.ratio>0?'+':'')+rate(r.ratio)})}</p>`).join('');
  return `<section id="outcome-patterns" class="card mb-3 text-[14px] leading-relaxed">
    <h2 class="mb-1 font-bold text-[17px]">${msg('learnTitle')}</h2><p>${tip}</p><p>${recovery}</p>
    <details class="mt-2"><summary class="font-semibold cursor-pointer">${msg('typePlan')}</summary>
      <table class="my-2 w-full text-right text-[13px] tabular-nums [&_tr]:border-b [&_tr]:border-line [&_td]:py-1">
      <thead><tr><th class="text-left">${msg('topicName')}</th><th>${esc(t('m.views'))}</th><th>${esc(t('fn.m.saveRate'))}</th><th>${msg('conversion')}</th></tr></thead>
      <tbody>${x.types.map((r)=>`<tr><td class="text-left">${esc(r.name)} (n=${r.n})</td><td>${fmt('views',r.views)||'–'}</td><td>${rate(r.save)}</td><td>${rate(r.follow)}</td></tr>`).join('')}</tbody></table>
      <p class="text-muted text-[13px]">${msg('typeNote')}</p>
      <h3 class="font-semibold mt-2">${msg('byDay')}</h3>${dayRows||msg('noDays')}</details>
    <details class="mt-2"><summary class="font-semibold cursor-pointer">${msg('bySpend')}</summary>
      ${x.prices.map((r)=>`<p>${msg('price',{goal:goal(r.goal),cash:money(r.spend),n:r.n,cost:money(r.cost)})}</p>`).join('')||msg('few')}
      ${repeats}<p class="text-muted text-[13px]">${msg('summary')}</p></details></section>`;
}
