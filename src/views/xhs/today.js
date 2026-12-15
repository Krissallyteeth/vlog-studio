import { instruction, instructionText } from './review.js';
import { t } from '../../i18n/index.js';
import { esc, toast } from '../../ui/dom.js';
import { addDays } from '../../lib/dates.js';
import { adviceAt } from '../../xhs/ad-advice.js';
import { decision, orderFacts } from '../../xhs/decisions.js';
import { decisionHtml } from './decisions.js';
import { stageDay } from '../../xhs/store.js';
import { fmt, yuan } from '../../xhs/format.js';
import { RATES } from '../../xhs/funnel.js';
import { laterPost, nextTrial, trialFormat, trialResult } from '../../xhs/trials.js';
import { MIN_COMPARE, isImage, isValidRecord } from '../../xhs/note-format.js';
import { writeTrial } from '../../xhs/db.js';
import { notifyChanged } from '../../xhs/store.js';
import { checkpointDue } from '../../xhs/post-comparison.js';
import { checkpointDays, dayValues } from '../../xhs/checkpoints.js';
import { accountHit, breakout, trackCheckpoints } from '../../xhs/breakout.js';


const text = (key, vars) => esc(t(key, vars));
const postUrl = (id) => '#/c/' + encodeURIComponent(id);
const captureUrl = (id, stage) => '#/ocr/' + encodeURIComponent(id) + '/' + stage;
const metricName = (key) => t(key in RATES ? 'fn.m.' + key : 'm.' + key);
const value = (k, n) => k in RATES ? fmt('ctr', n) : fmt(k, n);

// A follower ad started within this many days: its "another ad?" answer is a task for today.
const FOLLOW_UP_DAYS = 3;
const lastAdDay = (post) => (post.ads ?? []).filter((a) => a.executed !== false).map((a) => a.start?.slice(0, 10) || (post.date ? addDays(post.date, stageDay(a.stage) ?? 1) : '')).filter(Boolean).sort().at(-1) ?? '';

export function todayAds(posts, baseline, model, today, settings, choices) {
  const orders = choices ? null : orderFacts(posts);
  const rows = [];
  for (const post of posts) {
    // After a follower ad: run another one (how much) or not — shown while the ad is recent.
    const last = lastAdDay(post);
    const choice = choices?.get(post.id) ?? decision(post, posts, baseline, { today, settings, model, orders:orders ?? orderFacts(posts) });
    if (last && addDays(last, FOLLOW_UP_DAYS) >= today && !(post.ads ?? []).some((ad) => ad.pending && ad.executed !== false)) {
      rows.push({ post, choice, followUp: { verdict: choice.action, amount: choice.amount } });
      continue;
    }
    const d = addDays(post.date, 1) === today ? 'd1' : addDays(post.date, 2) === today ? 'd2' : null;
    const pending = (post.ads ?? []).find((ad) => ad.pending && ad.executed !== false);
    if (pending) {
      rows.push({ post, pending, choice });
      continue;
    }
    if (!d) continue;
    const label = d === 'd1' ? 'D+1' : 'D+2';
    const quote = (post.adQuotes ?? []).filter((q) => q.stage === label).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0];
    if ((post.ads ?? []).some((ad) => ad.executed !== false) || quote?.decision) continue;
    rows.push({ post, d, label, quote, choice, advice: adviceAt(post, posts, baseline, d, model) });
  }
  return rows.sort((a, b) => Number(!!a.pending) - Number(!!b.pending) || b.post.date.localeCompare(a.post.date));
}

function adRow({ post, d, label, quote, choice }) {
  const waiting = choice.action === 'wait';
  const url = waiting ? '#/ocr-ad/' + encodeURIComponent(post.id) : d ? captureUrl(post.id,d) : postUrl(post.id);
  const link = waiting ? text('today.addReport') : d ? text(post[d]?.views == null ? 'today.enter' : 'today.checkQuote',{stage:label}) : text('today.fuSee');
  return '<li class="border-t border-line py-2"><a class="link-btn" href="' + postUrl(post.id) + '">' + esc(post.title) + '</a>' +
    decisionHtml(choice,true) + (quote?.pay != null ? '<p>'+text('today.quote',{price:yuan(quote.pay)})+'</p>' : '') +
    '<a class="link-btn" href="' + url + '">' + link + '</a></li>';
}

const button = (action, label, primary = false) => `<button type="button" class="btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-sm" data-trial-action="${action}">${text(label)}</button>`;
const options = (items, selected) => items.map(([id, name]) => `<option value="${esc(id)}" ${id === selected ? 'selected' : ''}>${esc(name)}</option>`).join('');

function trialHtml(trial, posts, projects, model) {
  const saved = !!trial.revision;
  const target = posts.find((p) => p.id === trial.targetId);
  const result = trialResult(trial, target);
  const m = metricName(trial.metric);
  const image = trialFormat(trial) === 'image';
  // 图文 wording: "다음 图文", compared with my earlier 图文 instead of the video baseline.
  const k = (key) => (image ? `${key}Image` : key);
  const evidence = text(k('today.evidence'), { m, before: value(trial.metric, trial.before), base: value(trial.metric, trial.reference), v: trial.version });
  const track = image ? null : model.edit.steps[trial.step];
  const summary = track?.n ? text('fn.track', { m: track.improved, n: track.n, verdict: t('lr.edit.v.' + track.verdict) }) : '';
  const project = projects.find((p) => p.id === trial.projectId);
  const selectProject = projects.length ? `<label class="field"><span class="field-label">${text('post.linkProject')}</span><select class="input" data-trial-project><option value="">${text('post.noProject')}</option>${options(projects.map((p) => [p.id, p.name]), trial.projectId)}</select></label>` : '';
  const targets = posts.filter((p) => laterPost(trial, p));
  const suggested = targets.filter((p) => trial.projectId && p.projectId === trial.projectId);
  const selectTarget = `<label class="field"><span class="field-label">${text('today.target')}</span><select class="input" data-trial-target><option value="">${text('today.later')}</option>${options(targets.map((p) => [p.id, p.title]), trial.targetId || (suggested.length === 1 ? suggested[0].id : ''))}</select></label>`;
  let controls;
  if (!saved) controls = selectProject + button('plan', k('today.plan'), true) + button('skip', 'today.skip');
  else if (trial.status === 'planned') controls = selectTarget + button('apply', k('today.apply'), true) + button('skip', 'today.skip');
  else if (trial.status === 'skipped') controls = button('reopen', 'today.reopen');
  else {
    const msg = result.status === 'measured'
      ? text(k('today.result'), { m, before: value(trial.metric, trial.before), after: value(trial.metric, result.value) })
      : text('today.' + result.status);
    controls = `<p class="font-semibold">${msg}</p>${target ? `<a class="link-btn" href="${captureUrl(target.id, 'd1')}">${text('today.enter', { stage: 'D+1' })}</a>` : ''}
      ${selectTarget}${button('link', 'today.link')}${button('reopen', 'today.undo')}`;
  }
  return `<div data-trial-id="${esc(trial.sourceId)}" class="grid gap-2">
    <p class="font-semibold">${text('fn.step.' + trial.step)} · ${trial.instruction ? instructionText(trial.instruction) : saved ? text('fb.do.' + trial.action) : instruction(posts.find((p) => p.id === trial.sourceId) ?? {},trial.step,trial.metric)}</p>
    <p class="text-muted"><a class="link-btn" href="${postUrl(trial.sourceId)}">${esc(trial.sourceTitle)}</a> · ${evidence}</p>
    ${project ? `<a class="link-btn" href="#/p/${encodeURIComponent(project.id)}/plan">${esc(project.name)}</a>` : ''}
    ${summary ? `<p>${summary}</p>` : ''}<div class="flex flex-wrap items-end gap-2">${controls}</div></div>`;
}

/**
 * The dashboard's top cards, following its [전체 | 영상 | 图文] view: 图文 shows the 图文 ad decisions
 * and a suggestion for the next 图文 (from my earlier 图文); 영상 and 전체 keep the video track's.
 */
export function dashboardTasks(posts, projects, trials, baseline, model, today, view = 'video', settings, choices, shotKeys = []) {
  const format = view === 'image' ? 'image' : 'video';
  const ads = todayAds(posts, baseline, model, today, settings, choices).filter((r) => view === 'all' || isImage(r.post) === (format === 'image'));
  const late = posts.filter(p=>view === 'all' || isImage(p) === (format === 'image')).flatMap(p=>{
    const choice = choices?.get(p.id);
    const candidate = choice ? choice.breakout : breakout(p,posts);
    const hit = choice ? choice.hit : !model?.hits?.locked && accountHit(p,posts);
    const due = checkpointDue(p,today,!!hit || trackCheckpoints(p,posts,candidate));
    const day = checkpointDays.find(d => addDays(p.date,d) === today);
    const lines = [];
    if (day) {
      const data = dayValues(p,today);
      if (Number.isFinite(data.views) && Number.isFinite(data.newFollowers)) {
        const stage = 'D+'+day;
        const n = shotKeys.filter(key => key.startsWith(p.id+'/'+stage+'/')).length;
        lines.push(`<p class="text-[13px]">${text('pc.saved',{stage,title:p.title,views:fmt('views',data.views),fans:fmt('newFollowers',data.newFollowers)})}<br>
          <a class="link-btn" href="${postUrl(p.id)}/checkpoints/d${day}">${text(n ? 'pc.photos' : 'pc.attach',{stage,n})}</a></p>`);
      }
    }
    if (due) {
      const vars = {stage:due.stage,title:p.title,date:due.date};
      lines.push(due.upcoming ? '<p class="text-[13px]">'+text('pc.due.next',vars)+'</p>'
        : '<p><a class="link-btn text-[14px]" href="'+postUrl(p.id)+'/checkpoints/d'+due.stage.slice(2)+'">'+text('pc.due.'+due.missing,vars)+'</a></p>');
    }
    return lines;
  }).join('');
  const due = posts.filter((p) => (view === 'all' || isImage(p) === (format === 'image')) && p.date && p.date < today && addDays(p.date,7) >= today)
    .map((p) => ({ p, key: p.d1?.views == null ? 'd1' : p.d2?.views == null && addDays(p.date,2) <= today ? 'd2' : null }))
    .filter((r) => r.key).reverse();
  const reminder = due.length ? '<div class="mt-2 border-t border-line pt-2"><b>'+text('coach.input')+'</b>'+due.map(({p,key}) =>
    '<p><a class="link-btn text-[13px]" href="'+captureUrl(p.id,key)+'">'+text('coach.link',{title:p.title,label:key === 'd1' ? 'D+1':'D+2'})+'</a></p>').join('')+'</div>' : '';
  const trial = trialSection(posts, projects, trials, baseline, model, today, format);
  const html = `<div class="grid gap-3 mb-4 md:grid-cols-2" id="today-tasks">
    <section class="card"><h2 class="text-[18px] font-bold">${text('today.ads')}</h2><p class="text-[12px] text-muted">${esc(today)}</p>
      ${late ? '<div data-checkpoint-task class="mt-2 rounded-lg bg-surface-2 p-3"><b>'+text('pc.due.heading')+'</b>'+late+'</div>' : ''}
      ${ads.length ? `<ul class="mt-2 text-[14px]">${adRow(ads[0])}</ul>${ads.length > 1 ? `<details><summary class="link-btn">${text('today.moreAds', { n: ads.length - 1 })}</summary><ul class="text-[14px]">${ads.slice(1).map(adRow).join('')}</ul></details>` : ''}` : `<p class="mt-2">${text('today.noAds')}</p>`}
      <a href="#/ads" class="link-btn text-[13px]">${text('today.adHistory')}</a>${reminder}</section>
    ${trial.html}</div>`;
  return { html, bind: trial.bind, ads };
}

export function trialSection(posts, projects, trials, baseline, model, today, format) {
  const suggestion = nextTrial(posts, baseline, model, format);
  const records = trials.filter((r) => trialFormat(r) === format).sort((a, b) => b.sourceDate.localeCompare(a.sourceDate));
  if (suggestion && !records.some((r) => r.sourceId === suggestion.sourceId)) records.unshift(suggestion);
  const byId = new Map(posts.map((p) => [p.id, p]));
  const outcome = (r) => trialResult(r, byId.get(r.targetId));
  const pending = records.filter((r) => r.status !== 'skipped' && outcome(r).status === 'waiting');
  const featured = pending.find((r) => r.revision) ?? pending[0];
  const latestResult = records.find((r) => outcome(r).status === 'measured');
  const history = records.filter((r) => r !== featured);
  const card = (r) => trialHtml(r, posts, projects, model);
  // Nothing to suggest: why. A 图文 needs earlier valid 图文 to be compared with.
  const validImages = posts.filter((p) => isImage(p) && isValidRecord(p)).length;
  const emptyKey = format === 'image' ? (validImages <= MIN_COMPARE ? 'today.noImageBase' : 'today.noCheck') : baseline ? 'today.noCheck' : 'today.noBaseline';
  const html = `<section data-next-trial class="card text-[14px]"><h2 class="mb-2 text-[18px] font-bold">${text(format === 'image' ? 'today.nextImage' : 'today.next')}</h2>
      ${featured ? card(featured) : `<p>${text(emptyKey)}</p><a class="link-btn" href="#/ocr">${text('nav.ocr')}</a>`}
      ${latestResult ? `<p class="mt-3 border-t border-line pt-2"><b>${text('today.last')}</b> · <a class="link-btn" href="${postUrl(latestResult.targetId)}">${esc(byId.get(latestResult.targetId)?.title)}</a><br>${text(format === 'image' ? 'today.resultImage' : 'today.result', { m: metricName(latestResult.metric), before: value(latestResult.metric, latestResult.before), after: value(latestResult.metric, outcome(latestResult).value) })}</p>` : ''}
      ${history.length ? `<details class="mt-3" data-trial-history><summary class="cursor-pointer">${text('today.history', { n: history.length })}</summary><div></div></details>` : ''}</section>`;
  function bind(root) {
    const older = root.querySelector('[data-trial-history]');
    older?.addEventListener('toggle', () => {
      if (older.open && !older.lastElementChild.childElementCount) {
        older.lastElementChild.innerHTML = history.map((r) => `<div class="mt-3 border-t border-line pt-2">${card(r)}</div>`).join('');
      }
    });
    root.querySelector('[data-next-trial]').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-trial-action]');
      if (!btn || btn.disabled) return;
      const row = btn.closest('[data-trial-id]');
      const old = records.find((r) => r.sourceId === row.dataset.trialId);
      const action = btn.dataset.trialAction;
      const status = { plan: 'planned', reopen: 'planned', apply: 'applied', skip: 'skipped', link: 'applied' }[action];
      const targetId = status === 'applied' ? row.querySelector('[data-trial-target]').value : '';
      const projectId = row.querySelector('[data-trial-project]')?.value ?? old.projectId;
      btn.disabled = true;
      try {
        const saved = await writeTrial({ ...old, plannedDate: old.plannedDate || today, status, projectId, targetId }, old.revision);
        if (!saved) toast(t('today.stale'));
        notifyChanged();
      } finally { btn.disabled = false; }
    });
  }
  return { html, bind };
}
