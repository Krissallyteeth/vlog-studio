import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { growthReport } from '../../xhs/growth.js';
import { pointsTrend } from '../../xhs/checkpoints.js';
import { fmt, yuan, signedPct } from '../../xhs/format.js';
import { noteFormat } from '../../xhs/note-format.js';
import { stageFromDates } from '../../xhs/store.js';
import { ordered } from '../../xhs/stats.js';
import { followerCosts, coverResults } from '../../xhs/post-comparison.js';
import { contentIdeas } from '../../xhs/content-ideas.js';
import { actionLabel } from './decisions.js';

const msg = (key, vars) => esc(t('pc.' + key, vars));
const title = p => p.title || t('xg.untitled');
const link = p => '<a class="link-btn break-words" href="#/c/'+encodeURIComponent(p.id)+'">'+esc(title(p))+'</a>';
const count = v => fmt('views',v);
const signed = v => (v > 0 ? '+' : '') + count(v);
const shape = v => ['portrait','landscape'].includes(v) ? t('fmt.o.'+v) : v;

function bar(label, value, max, display) {
  return `<div class="pc-bar"><div><span>${label}</span><b>${display}</b></div><div aria-hidden="true"><i style="width:${max > 0 ? Math.min(100,100*value/max) : 0}%"></i></div></div>`;
}

function costReason(d) {
  const why = esc(t(['zeroResult','bundle'].includes(d.reason) ? 'coach.'+d.reason : 'coach.reason.'+d.reason));
  const forecast = d.renewal && d.goal === 'follow' && Number.isFinite(d.target)
    ? msg('renewal',{cost:yuan(d.renewal.forecast),target:yuan(d.target)}) : '';
  return [why,forecast].filter(Boolean).join(' ');
}

function costRow(row) {
  let verdict = msg('few');
  if (!row.orders) verdict = msg('untested');
  else if (row.followers === 0) verdict = msg('zero');
  else if (row.reference != null) {
    const ratio = Math.round(100*(row.cost/row.reference-1));
    verdict = msg(ratio < 0 ? 'cheaper' : ratio > 0 ? 'dearer' : 'similar', {pct:Math.abs(ratio),base:yuan(row.reference),n:row.n});
    if (row.n === 2) verdict += ' · '+esc(t('coach.ref'));
  }
  const d = row.choice;
  return `<tr class="pc-cost-row"><th scope="row">${link(row.post)}<small>${esc(t('nf.'+noteFormat(row.post)))} · ${esc(row.post.date)}</small></th>
    <td><span class="pc-mobile-label">${msg('unit')}</span><b>${row.cost == null ? '—' : esc(yuan(row.cost))}</b><small>${row.orders ? msg('cashCount',{cash:yuan(row.spend),n:row.followers,orders:row.orders}) : msg('untested')}</small></td>
    <td><span class="pc-mobile-label">${msg('vsOthers')}</span>${verdict}</td><td><span class="pc-mobile-label">${esc(t('coach.action'))}</span><b>${actionLabel(d)}</b><small>${costReason(d)}</small></td></tr>`;
}

function costPlot(rows, format) {
  const group = rows.filter(r => noteFormat(r.post) === format);
  const priced = group.filter(r => Number.isFinite(r.cost)).sort((a,b) => a.cost-b.cost);
  const zero = group.filter(r => r.orders > 0 && r.followers === 0).length;
  if (!priced.length && !zero) return '';
  const subset = priced.length > 5;
  const shown = subset ? [...priced.slice(0,3),priced.at(-1)] : priced;
  const max = priced.at(-1)?.cost;
  return `<figure class="mt-3"><figcaption class="text-[13px]"><b>${esc(t('nf.'+format))}</b> · ${msg(subset?'costRange':'costScale')}</figcaption>
    ${shown.map(r => bar(link(r.post),r.cost,max,esc(yuan(r.cost)))).join('')}
    ${zero ? '<p class="text-[12px] text-muted">'+msg('zeroPosts',{n:zero})+'</p>' : ''}</figure>`;
}

function ideasHtml(posts, format, usePairResults) {
  const result = contentIdeas(posts,format,usePairResults);
  if (!result) return '';
  const {best, slow, seed, ideas} = result;
  const {post,tied,total} = best;
  const source = link(post)+' · '+msg('organicBest',{format:t('nf.'+format),n:total,views:count(post.d1.views),fans:count(post.d1.newFollowers)})+(tied>1?' · '+msg('tied',{n:tied}):'');
  const idea = item => {
    const approach = slow ? 'slow' : format;
    const headline = msg(slow ? 'ideaSlow' : 'ideaMix',{seed,topic:item.topic});
    const evidence = msg('ideaMetric',{metric:t(item.metric==='ctr'?'m.ctr':'fn.m.saveRate'),value:fmt('ctr',item.value),middle:fmt('ctr',item.middle),n:item.n});
    const history = item.paired ? msg('ideaSeen',{n:item.paired,fans:count(item.fans)}) : msg('ideaNew');
    return `<div class="mt-2"><h4 class="font-semibold">${headline}</h4><p>${msg('recipe.'+approach+'.'+item.metric,{topic:item.topic})}</p>
      <p class="mt-1 text-[13px]">${link(item.post)} · ${evidence}</p><p class="text-[12px] text-muted">${history}</p></div>`;
  };
  return `<div data-content-ideas class="mt-3"><p class="text-[13px]">${source}</p>
    ${ideas.length ? idea(ideas[0]) : '<p class="mt-2">'+msg('ideaRepeat.'+(slow?'slow':format))+'</p>'}
    ${ideas.length > 1 ? '<details class="mt-2"><summary class="cursor-pointer link-btn">'+msg('ideaOther')+'</summary>'+idea(ideas[1])+'</details>' : ''}</div>`;
}

function costCard(posts, choices, formats, usePairResults) {
  const rows = followerCosts(posts,choices);
  const recommended = rows.filter(r => r.recommended);
  const recent = posts.find(p => p.date && choices.get(p.id).goal === 'follow' && choices.get(p.id).action !== 'closed');
  const decisions = recommended.length ? recommended : recent ? [{post:recent,choice:choices.get(recent.id)}] : [];
  const plots = formats.map(f => costPlot(rows,f)).join('');
  const examples = formats.map(f => ideasHtml(posts,f,usePairResults)).join('');
  return `<section class="card mb-3" id="follower-costs">
    <div class="grid gap-4 lg:grid-cols-2">
      <div class="min-w-0 text-[14px]"><h2 class="font-bold">${msg('costTitle')}</h2>
        <p class="mt-2 font-semibold">${recommended.length ? msg('candidates',{n:recommended.length}) : msg('noSpend')}</p>
        ${decisions.map(r => `<p class="mt-2">${link(r.post)} · <b>${actionLabel(r.choice)}</b><br>${costReason(r.choice)}</p>`).join('')}
        ${examples ? `<div class="mt-4 border-t border-line pt-3"><h3 class="font-bold">${msg('organicTitle')}</h3>${examples}<p class="mt-2 text-[12px] text-muted">${msg('ideaLearn')}</p></div>` : ''}</div>
      ${plots ? `<div class="min-w-0"><h3 class="font-bold">${msg('pastCost')}</h3>${plots}</div>` : ''}
    </div>
    ${rows.length ? `<details class="mt-4 border-t border-line pt-2"><summary class="link-btn cursor-pointer">${msg('costDetails',{n:rows.length})}</summary>
      <table class="pc-cost-table"><thead><tr class="pc-cost-row pc-cost-head"><th scope="col">${msg('post')}</th><th scope="col">${msg('unit')}</th><th scope="col">${msg('vsOthers')}</th><th scope="col">${esc(t('coach.action'))}</th></tr></thead><tbody>${rows.map(costRow).join('')}</tbody></table>
      <p class="mt-2 text-[12px] text-muted">${msg('costNote')}</p></details>` : ''}</section>`;
}

function growthCard(post, posts, metric) {
  const report = growthReport(post,posts);
  const points = ['d1','d2'].map((s,i)=>({ label:'D+'+(i+1), value:post[s]?.[metric] }));
  const later = (post.checkpoints ?? []).filter(r=>Number.isFinite(r.values[metric])).slice(-4);
  for (const r of later) points.push({ label:esc(stageFromDates(post.date,r.at))+' · '+esc(r.at.slice(5).replace('T',' '))+' · '+esc(t('br.'+r.kind)), value:r.values[metric] });
  const max = Math.max(0,...points.map(p=>p.value ?? 0));
  const k = metric === 'views' ? 'growth' : 'newFollowers';
  const number = k === 'growth' ? signedPct : signed;
  const stat = report.ref.stats[k];
  const own = report.delta[k];
  const change = ['cutoff','live'].map(kind=>({kind,trend:pointsTrend(post,kind)}))
    .filter(({trend})=>Number.isFinite(trend?.delta[metric])).sort((a,b)=>b.trend.to.localeCompare(a.trend.to))[0];
  const latest = change ? '<p class="mt-2 text-[13px]">'+msg('latest',{from:change.trend.from.slice(5).replace('T',' '),to:change.trend.to.slice(5).replace('T',' '),value:signed(change.trend.delta[metric])})+' · '+esc(t('br.'+change.kind))+' · '+esc(t(change.trend.clean?'br.noAd':'br.uncertain'))+'</p>' : '';
  return `<div class="mt-2">${points.map(p=>Number.isFinite(p.value) ? bar(p.label,p.value,max,count(p.value)) : '<p class="text-[12px] text-muted">'+p.label+' · '+msg('missing')+'</p>').join('')}</div>
    ${Number.isFinite(own) ? `<p class="mt-3 text-[13px]"><b>${msg('increase',{value:number(own)})}</b> · ${esc(t('coach.'+report.group))}</p>
    <p class="text-[13px] text-muted">${stat.median == null ? msg('fewPeers') : msg('peerGrowth',{value:number(stat.median),n:stat.n})+(stat.n===2?' · '+esc(t('coach.ref')):'')}</p>` : ''}
    ${report.group === 'organic' ? '' : '<p class="mt-1 text-[12px] text-muted">'+msg('mixed')+'</p>'}${latest}`;
}

function coverCard(posts, field) {
  const {groups,examples} = coverResults(posts,field);
  const ready = groups.filter(g=>g.n>=2);
  const best = ready[0];
  const suggested = ready.length >= 2 && best.ctr > ready[1].ctr * 1.1;
  return `${groups.map(g=>bar(esc(shape(g.value))+' · '+msg('postCount',{n:g.n}),g.ctr,Math.max(...groups.map(s=>s.ctr)),fmt('ctr',g.ctr))).join('')}
    <p class="mt-2 text-[13px]">${suggested ? msg('tryCover',{shape:shape(best.value)})+(Math.min(best.n,ready[1].n)===2?' · '+esc(t('coach.ref')):'') : msg(ready.length<2?'fewCovers':'similarCovers')}</p>
    ${examples.length ? '<p class="mt-3 text-[12px] text-muted">'+msg('examples')+'</p><ul class="text-[13px]">'+examples.map(p=>'<li class="mt-1">'+link(p)+' · '+fmt('ctr',p.d1.ctr)+(p.coverRatio?' · '+esc(p.coverRatio):'')+'</li>').join('')+'</ul>' : ''}`;
}

export function comparisonSection(posts, choices, usePairResults = true) {
  const list = ordered(posts).reverse();
  if (!list.length) return {html:'',bind(){}};
  const first = list.find(p=>p.date) ?? list[0];
  const options = list.map(p=>`<option value="${esc(p.id)}" ${p===first?'selected':''}>${esc(title(p))}</option>`).join('');
  const select = (attr, opts, label) => '<select class="input mt-1" '+attr+' aria-label="'+label+'">'+opts+'</select>';
  const metrics = ['newFollowers','views'];
  const coverFields = ['coverRatio','coverOrient'];
  const metricOpts = metrics.map(k=>'<option value="'+k+'">'+esc(t('m.'+k))+'</option>').join('');
  const coverOpts = coverFields.map(k=>'<option value="'+k+'">'+esc(t(k==='coverOrient'?'pc.orientation':'fmt.coverRatio'))+'</option>').join('');
  const formats = [...new Set(list.map(noteFormat))];
  const formatsControl = formats.length > 1 ? select('data-cover-format',formats.map(f=>'<option value="'+f+'">'+esc(t('nf.'+f))+'</option>').join(''),msg('format')) : '';
  const covers = (format,field) => coverCard(list.filter(p=>noteFormat(p)===format),field);
  const html = costCard(list,choices,formats,usePairResults)+`<div class="mb-3 grid min-w-0 gap-3 lg:grid-cols-2" id="post-comparison">
    <section class="card min-w-0"><h2 class="font-bold">${msg('growthTitle')}</h2>
    <div class="mt-2 grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto]">${select('data-growth-post',options,msg('post'))}${select('data-growth-metric',metricOpts,msg('metric'))}</div>
    <div data-growth-result>${growthCard(first,list,metrics[0])}</div></section>
    <section class="card min-w-0"><h2 class="font-bold">${msg('coverTitle')}</h2><p class="mt-1 text-[12px] text-muted">${msg('coverNote')}</p>
    <div class="mt-1 flex gap-2">${formatsControl}${select('data-cover-field',coverOpts,msg('coverType'))}</div><div data-cover-result>${covers(formats[0],coverFields[0])}</div></section></div>`;
  function bind(root) {
    const panel = root.querySelector('#post-comparison');
    panel.addEventListener('change', e=>{
      if (e.target.matches('[data-growth-post],[data-growth-metric]')) {
        const post = list.find(p=>p.id===panel.querySelector('[data-growth-post]').value);
        panel.querySelector('[data-growth-result]').innerHTML = growthCard(post,list,panel.querySelector('[data-growth-metric]').value);
      } else if (e.target.matches('[data-cover-format],[data-cover-field]')) {
        panel.querySelector('[data-cover-result]').innerHTML = covers(panel.querySelector('[data-cover-format]')?.value ?? formats[0],panel.querySelector('[data-cover-field]').value);
      }
    });
  }
  return {html,bind};
}
