import { followerHistory, followerLookup, listFollowers } from '../../xhs/followers.js';
import { showFollowerHint } from './followers.js';
import { adUploadHtml, bindAdUpload } from './ad-upload.js';
import { listDecisions } from '../../xhs/db.js';
import { logHtml, bindRecord } from './outcomes.js';
import { listReview, reviewHtml } from './review.js';
import { decision, orderFacts } from '../../xhs/decisions.js';
import { growthReport } from '../../xhs/growth.js';
import { growthHtml, decisionHtml } from './decisions.js';
import { listProjects, getProject } from '../../data/repo.js';
import { t } from '../../i18n/index.js';
import { navigate, settleScroll } from '../../router.js';
import { $, actionSheet, autoGrow, confirmDialog, esc, openSheet, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { adEffect, analysePost, orderEfficiency } from '../../xhs/analysis.js';
import { fmt, signedPct, yuan } from '../../xhs/format.js';
import { METRICS, METRIC, VALIDITY } from '../../xhs/metrics.js';
import { judge, ordered, stage } from '../../xhs/stats.js';
import { listShots, onShotsChange } from '../../xhs/shot-sync.js';
import { activeBaseline, deletePost, getPost, getSettings, listIncome, listPosts, normalizeAd, normalizeStage, onXhsChange, savePosts } from '../../xhs/store.js';
import { AD_METRICS } from '../../xhs/ocr-ad-parse.js';
import { memoDuplicateOf } from '../../xhs/ad-orders.js';
import { experimentResults, postFocus } from '../../xhs/insights.js';
import { adTimeline } from '../../xhs/ad-advice.js';
import { adComment } from '../../xhs/ad-comment.js';
import { paidFollowers } from '../../xhs/attribution.js';
import { attributionHtml } from './attribution.js';
import { adInWindow } from '../../xhs/ad-report.js';
import { adFlowHtml } from './ad-flow.js';
import { emph, formatLabel, insightList } from './insight-text.js';
import { formatCompare } from '../../xhs/format-insights.js';
import { noteMetaHtml } from './note-meta.js';
import { bindFunnel, funnelHtml } from './funnel.js';
import { adSimHtml, bindAdSim } from './ad-sim.js';
import { bindQuotes, quotesHtml } from './ad-quote.js';
import { loadLearning, screenModel } from './learning.js';
import { SPONSOR_TYPES } from '../../xhs/type-table.js';
import { regionOptions } from './operating-insights.js';
import { relativeNote, xhsPage } from './shell.js';
import { FORMATS, expsFor, hasMetric, isImage } from '../../xhs/note-format.js';
import { imageMedians } from '../../xhs/format-compare.js';
import { bindFormatPicker, formatPickerHtml, formatView, inView } from './format-view.js';
import { formatPickHtml, noteAdviceHtml, pickFormat } from './stage-notes.js';
import { searchTrafficHtml, bindSearchTraffic } from './search-traffic.js';
import { checkpointDays, normalizePoints } from '../../xhs/checkpoints.js';
import { checkpointHtml, bindCheckpoints } from './checkpoints.js';
import { bindCheckpointUpload } from './checkpoint-upload.js';

const CF = { good: 'cf-good', mid: 'cf-mid', bad: 'cf-bad' };

// ── 콘텐츠 목록 ───────────────────────────────────────
// Where the list was when a post was opened from it: back there on return.
let contentsY = 0;
const FROM_LIST = ['xhs-post', 'xhs-ocr'];

function latestTotals(post) {
  const points = normalizePoints(post.checkpoints);
  const totals = ['views', 'newFollowers'].flatMap(key => {
    const point = points.findLast(row => key in row.values);
    if (!point) return [];
    const day = (Date.parse(point.at.slice(0, 10)) - Date.parse(post.date)) / 86400000;
    const date = Number.isInteger(day) && day >= 0 ? 'D+' + day : point.at.slice(0, 10);
    return [`<span>${esc(t('m.' + key))} <b>${esc(fmt(key, point.values[key]))}</b>
      <small class="text-muted">${esc(date)} · ${point.at.slice(11)} ${esc(t('br.' + point.kind))}</small></span>`];
  });
  return totals.length ? `<div class="mt-2 text-[13px]"><b>${esc(t('cont.latestTotals'))}</b><div class="flex flex-wrap gap-x-3">${totals.join('')}</div></div>` : '';
}

export async function renderContents({ isCurrent, previous, keepY }) {
  const [posts, baseline, projects, settings] = await Promise.all([listPosts(), activeBaseline(), listProjects(), getSettings()]);
  const model = await screenModel(posts,baseline);
  const orders = orderFacts(posts);
  if (!isCurrent()) return null;
  // Same [전체 | 영상 | 图文] switch as the dashboard (shown once a 图文 exists, choice shared).
  const view = formatView(posts);
  const list = ordered(posts).filter(inView(view)).reverse();
  const picker = formatPickerHtml(posts, view);
  const projectName = (id) => projects.find((p) => p.id === id)?.name ?? '';
  const keys = ['views', 'ctr', 'retain5s', 'completion'];
  // A 图文 card shows its own numbers uncoloured: colours here would need the video baseline.
  const imageKeys = ['views', 'ctr', 'interactionRate', 'favorites'];
  const cardKeys = (p) => (isImage(p) ? imageKeys : keys);
  const cardClass = (p, k) => (isImage(p) ? 'bg-surface-2' : CF[judge(k, stage(p)[k], baseline?.medians[k], p.validity)] ?? 'bg-surface-2');
  // Recent posts (7 days) whose D+1 or D+2 numbers are still missing: one tap to their screenshots.
  const since = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const filled = (x) => Object.values(x ?? {}).some((v) => v != null);
  const nextShot = (p) => (p.date && p.date >= since ? (!filled(p.d1) ? 'd1' : !filled(p.d2) ? 'd2' : '') : '');
  const root = xhsPage({
    nav: 'contents',
    title: t('cont.title'),
    sub: t('cont.sub'),
    actions: `<a href="#/ocr/new" class="btn btn-primary btn-sm">${icon('scan', 'size-4')}${esc(t('cont.addByShot'))}</a><a href="#/data/posts" class="btn btn-secondary btn-sm">${icon('table', 'size-4')}${esc(t('nav.data'))}</a>`,
    body: posts.length
      ? `${picker ? `<div class="mb-3">${picker}</div>` : ''}${list.length ? '' : `<p class="card text-[14px] text-muted">${esc(t('nf.listEmpty'))}</p>`}<ul class="flex flex-col gap-2.5">${list
          .map(
            (p) => `<li><a class="card block" href="#/c/${encodeURIComponent(p.id)}">
          <div class="flex items-center justify-between gap-2 text-[12px] text-muted"><span class="tabular-nums">${esc(p.date)} ${esc(p.time)} · No.${p.no ?? ''}${p.contentType ? ` · ${esc(p.contentType)}` : ''}</span><span class="flex gap-1">${isImage(p) ? `<span class="badge bg-surface-2">${esc(t('nf.image'))}</span>` : ''}<span class="badge ${p.validity === '유효' ? 'cf-good' : 'cf-mid'}">${esc(p.validity)}</span></span></div>
          <p class="mt-1 text-[16px] font-semibold">${esc(p.title || t('xg.untitled'))}</p>
          ${latestTotals(p)}
          ${listReview(p,posts,baseline,model,growthReport(p,posts),decision(p,posts,baseline,{model,settings:settings.adPolicy,orders}))}
          ${p.projectId ? `<p class="text-[12px] text-muted">${icon('idea', 'size-3.5 inline')} ${esc(projectName(p.projectId))}</p>` : ''}
          <p class="mt-2 text-[12px] text-muted">${esc(t('cont.initialMetrics'))}</p>
          <div class="grid grid-cols-4 gap-1.5 text-[12px]">${cardKeys(p).map((k) => `<div class="rounded-[8px] px-2 py-1 ${cardClass(p, k)}"><p class="opacity-75">${esc(t(k === 'interactionRate' ? 'coach.shortInteraction' : 'm.' + k))}</p><p class="font-semibold tabular-nums">${esc(fmt(k, stage(p)[k]) || '–')}</p></div>`).join('')}</div>
        </a>${nextShot(p) ? `<a class="btn btn-secondary btn-sm mt-1.5" href="#/ocr/${encodeURIComponent(p.id)}">${icon('scan', 'size-4')}${esc(t(nextShot(p) === 'd1' ? 'cont.d1Shot' : 'cont.d2Shot'))}</a>` : ''}</li>`,
          )
          .join('')}</ul><div class="mt-3">${relativeNote()}</div>`
      : `<div class="empty card"><div class="empty-icon">${icon('list', 'size-6')}</div><p class="font-semibold">${esc(t('dash.empty'))}</p><a href="#/import" class="btn btn-primary mt-4">${esc(t('data.import'))}</a></div>`,
  });
  bindFormatPicker(root, () => navigate('/contents', { replace: true }));
  settleScroll({ keepY }, FROM_LIST.includes(previous?.kind) ? contentsY : 0);
  return {
    kind: 'xhs-contents',
    root,
    leave() {
      contentsY = window.scrollY;
    },
  };
}

// ── 게시물 상세: 기획 → 배포 → 통계 → 광고 → 분석 ─────────
export async function renderPost([id, section, captureDay], { isCurrent, keepY, previous }) {
  const [post, posts, baseline, settings, projects, income, shots, manual] = await Promise.all([getPost(id), listPosts(), activeBaseline(), getSettings(), listProjects(), listIncome(), listShots(), listFollowers()]);
  const countShots = items => items.filter(s => s.postId === id || post?.ads?.some(a => a.screenshots?.includes(s.id))).length;
  const shotCount = countShots(shots);
  if (!isCurrent()) return null;
  if (!post) {
    toast(t('post.notFound'));
    navigate('/contents', { replace: true });
    return null;
  }
  const project = post.projectId ? await getProject(post.projectId) : null;
  // A 图文 post is compared with my earlier 图文 only: no video baseline, no rules learned from videos.
  const image = isImage(post);
  const model = image ? null : await screenModel(posts, baseline);
  const imgRef = image ? imageMedians(posts, post, 'd1') : null;
  const logs = await listDecisions();
  const choiceModel = image ? { hits:{locked:(await loadLearning()).locked.hits} } : model;
  const choice = decision(post, posts, baseline, { model:choiceModel, settings:settings.adPolicy });
  const growth = growthReport(post, posts);
  const report = analysePost(post, posts, baseline);
  // The funnel step to fix first, against my own records; plus what this post's ads showed.
  const focus = postFocus(post, posts, baseline);
  // This post's experiment choices against the other posts with each option.
  const expRes = experimentResults(posts, settings.experiments);
  const expHtml = () => {
    const mine = expsFor(settings.experiments, isImage(post)).filter((ex) => post.experiments?.[ex.id]);
    if (!mine.length) return '';
    const rows = mine.flatMap((ex) =>
      expRes
        .filter((r) => r.id === ex.id)
        .map((r) => {
          const own = post.experiments[ex.id];
          const groups = r.groups.map((g) => `${g.opt} ${g.n ? fmt(r.metric, g.med) : '–'} (${t('xp.n', { n: g.n })})`).join(' · ');
          return `<li class="text-[13px]"><b>${esc(ex.name)}: ${esc(own)}</b> → ${esc(METRIC[r.metric].zh)} ${esc(fmt(r.metric, stage(post)[r.metric]) || '–')} <span class="text-muted">| ${esc(groups)}</span>${r.verdict ? ` <span class="badge ${r.verdict.clear ? 'cf-good' : 'bg-surface-2'}">${esc(t(r.verdict.clear ? 'xp.better' : 'xp.similar', { opt: r.verdict.best }))}</span>${r.verdict.mixed ? ` <span class="badge cf-mid">${esc(t('xp.mixedShort'))}</span>` : ''}` : ` <span class="text-muted">${esc(t('xp.wait'))}</span>`}</li>`;
        }),
    );
    return `<div class="mt-3 rounded-[12px] border border-line p-3"><h3 class="text-[14px] font-semibold">${esc(t('xp.thisPost'))}</h3><ul class="mt-1 flex flex-col gap-1">${rows.join('')}</ul></div>`;
  };
  const eff = adEffect(post);
  const d1 = stage(post, 'd1');
  const d2 = stage(post, 'd2');
  const shown = METRICS.filter((m) => hasMetric(post, m.key));
  const refOf = (k) => (image ? (imgRef.ready ? imgRef.medians[k] : null) : baseline?.medians[k]);
  const types = [...new Set([...settings.contentTypes, post.contentType].filter(Boolean))];

  const metricRows = shown
    .map((m) => {
      const j = judge(m.key, d1[m.key], refOf(m.key), post.validity);
      return `<tr><td><b>${esc(m.zh)}</b> <span class="text-[12px] text-muted">${esc(t(`m.${m.key}`))}</span>${m.computed ? ' <span class="text-muted" title="ƒ">ƒ</span>' : ''}</td>
        <td class="num ${CF[j] ?? ''}">${esc(fmt(m.key, d1[m.key]))}</td><td class="num">${esc(fmt(m.key, refOf(m.key)))}</td><td class="num">${esc(fmt(m.key, d2[m.key]))}</td></tr>`;
    })
    .join('');

  const reportHtml = () => {
    const line = (r) => `${METRIC[r.key].zh} ${signedPct(r.vsBase)}`;
    const parts = [];
    if (report.reserved) parts.push(`<p class="notice notice-strong">${icon('info', 'size-5 mt-0.5')}<span><b>${esc(t('ana.reserved'))}</b> ${esc(t('ana.reservedWhy'))}</span></p>`);
    if (report.better.length && report.worse.length) parts.push(`<p class="text-[15px] leading-relaxed">${esc(t('ana.summaryMixed', { good: METRIC[report.better[0].key].zh, goodPct: signedPct(report.better[0].vsBase).replace('+', ''), bad: METRIC[report.worse[0].key].zh, badPct: signedPct(report.worse[0].vsBase).replace('-', '') }))}</p>`);
    else if (report.better.length) parts.push(`<p class="text-[15px] leading-relaxed">${esc(t('ana.summaryGood', { list: report.better.slice(0, 3).map(line).join(', ') }))}</p>`);
    else if (report.worse.length) parts.push(`<p class="text-[15px] leading-relaxed">${esc(t('ana.summaryBad', { list: report.worse.slice(0, 3).map(line).join(', ') }))}</p>`);
    else parts.push(`<p class="text-[15px] leading-relaxed">${esc(t(report.reserved ? 'ana.reservedWhy' : 'ana.summaryFlat'))}</p>`);
    parts.push(`<div class="table-scroll mt-3"><table class="xtable"><thead><tr><th>${esc(t('crit.metric'))}</th><th class="num" data-m="key">${esc(t('ana.this'))}</th><th class="num" data-m="inline">${esc(t('ana.vsBase'))}</th><th class="num" data-m="inline">${esc(t('ana.vsPrev'))}</th><th class="num">${esc(t('ana.vsRecent'))}</th></tr></thead><tbody>
      ${report.rows.map((r) => `<tr><td>${esc(METRIC[r.key].zh)}</td><td class="num">${esc(fmt(r.key, r.value))}</td><td class="num ${r.state === 'better' ? 'cf-good' : r.state === 'worse' ? 'cf-bad' : r.state ? 'cf-mid' : ''}">${esc(r.baseZero ? t('crit.zeroBase') : signedPct(r.vsBase))}</td><td class="num">${esc(signedPct(r.vsPrev))}</td><td class="num">${esc(report.recentCount >= 5 ? signedPct(r.vsRecent) : t('ana.na'))}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="mt-1 text-[12px] text-muted">${esc(t('ana.tableNote', { prev: report.prev?.title ?? '–' }))}</p>`);
    parts.push(`<div class="mt-3 grid gap-3 md:grid-cols-2">
      <div><h4 class="text-[13px] font-semibold">${esc(t('ana.better'))}</h4><p class="text-[14px]">${esc(report.better.map(line).join(', ') || t('ana.none'))}</p></div>
      <div><h4 class="text-[13px] font-semibold">${esc(t('ana.worse'))}</h4><p class="text-[14px]">${esc(report.worse.map(line).join(', ') || t('ana.none'))}</p></div></div>`);
    parts.push(`<p class="mt-3 text-[13px]">${esc(t('fb.location'))}</p>`);
    if (report.caveats.length) parts.push(`<h4 class="mt-3 text-[13px] font-semibold">${esc(t('ana.caveats'))}</h4><ul class="list-disc pl-5 text-[13px] text-muted">${report.caveats.map((c) => `<li>${esc(t(`ana.cav.${c.key}`, c.vars))}</li>`).join('')}</ul>`);
    return parts.join('');
  };

  // A memo already covered by an order report on this post (written before the screenshots): offer to remove it.
  const dupHtml = (a, i) => {
    const order = memoDuplicateOf(post, a);
    if (!order) return '';
    return `<div class="mt-2 notice flex flex-wrap items-center gap-2 text-[12px]"><span class="flex-1">${esc(t('ads.dupMemo', { stage: order.stage || '?', start: (order.start || '').replace('T', ' '), spend: a.spend }))}</span><button type="button" class="btn btn-secondary btn-sm" data-drop-memo="${i}">${esc(t('ads.dupDrop'))}</button></div>`;
  };

  // A comment per ad: result vs the platform's estimate, price vs my earlier orders of the same goal.
  const TONE = { good: 'cf-good', warn: 'cf-mid', info: 'bg-surface' };
  const adCommentHtml = (a) => {
    const items = adComment(a, posts).filter((item) => !/^(unit|read)(Cheaper|Same|Dearer)$/.test(item.key));
    if (!items.length) return '';
    const text = (x) => {
      const v = { ...x.vars };
      for (const k of ['cost', 'usual', 'per', 'followUsual']) if (k in v) v[k] = v[k] == null ? '–' : yuan(v[k]);
      if (v.what) v.what = t(`adc.what.${v.what}`);
      return t(`adc.${x.key}`, v);
    };
    return `<div class="mt-2"><p class="text-[12px] font-semibold">${esc(t('adc.title'))}</p><ul class="mt-1 flex flex-col gap-1">${items.map((x) => `<li class="rounded-[8px] px-2 py-1 leading-relaxed ${TONE[x.tone]}">${emph(text(x))}${x.ref ? ` <span class="badge bg-surface-2">${esc(t('ops.ref'))}</span>` : ''}</li>`).join('')}</ul><p class="mt-1 text-[11px] text-muted">${esc(t('adc.note'))}</p></div>`;
  };
  // This post's format against other posts with the same / another choice (cover → click rate, video → views).
  const formatCompareHtml = () => {
    const rows = formatCompare(post, posts);
    if (!rows.length) return '';
    const v = (m, x) => (x == null ? '–' : fmt(m, x));
    return `<ul class="mt-2 flex flex-col gap-1 text-[12px]">${rows
      .map((r) => `<li class="rounded-[8px] bg-surface-2 px-2 py-1">${emph(r.same.n >= 2 || r.other.n >= 2 ? t('fmt.cmp', { dim: t(`fmt.${r.dim}`), level: formatLabel(r.dim, r.level), m: METRIC[r.metric].zh, mine: v(r.metric, r.value), same: v(r.metric, r.same.med), sn: r.same.n, other: v(r.metric, r.other.med), on: r.other.n }) : t('fmt.cmpFew', { dim: t(`fmt.${r.dim}`), level: formatLabel(r.dim, r.level) }))}</li>`)
      .join('')}</ul><p class="mt-1 text-[11px] text-muted">${esc(t('fmt.cmpNote'))}</p>`;
  };
  const adsHtml = () => `
    ${attributionHtml([post],false)}
    ${post.ads.length ? `<ul class="flex flex-col gap-2">${post.ads.map((a, i) => `<li class="rounded-[12px] bg-surface-2 p-3 text-[13px]">
      <div class="flex items-start justify-between gap-2"><div><b>${esc(a.stage || '–')}</b>${a.pending ? ` <span class="badge cf-mid" title="${esc(t('ads.pendingHelp'))}">${esc(t('ads.pending'))}</span>` : ''} · ${esc(a.executed ? t('ads.executed') : t('ads.notExecuted'))} · ${esc(yuan(a.spend) || '–')}${a.credit ? ` + ${esc(t('ads.credit'))} ${esc(yuan(a.credit))}` : ''}${a.needsReview ? ` <span class="badge cf-mid">${esc(t('ads.review'))}</span>` : ''}</div>
      <button type="button" class="link-btn" data-edit-ad="${i}">${esc(t('ads.edit'))}</button></div>
      <p class="mt-1 text-muted">${esc([a.goal, a.hours ? t('ads.hoursN', { n: a.hours }) : '', a.start, a.result, a.memo].filter(Boolean).join(' · '))}</p>
      ${a.sourceText ? `<p class="mt-1 text-[12px] text-muted">${esc(t('ads.from', { text: a.sourceText }))}</p>` : ''}
      ${dupHtml(a, i)}
      ${orderHtml(a)}${adCommentHtml(a)}</li>`).join('')}</ul>` : `<p class="text-[14px] text-muted">${esc(t('ads.none'))}</p>`}
    <div class="mt-3 flex flex-wrap gap-2"><button type="button" class="btn btn-secondary btn-sm" data-edit-ad="new">${icon('plus', 'size-4')}${esc(t('ads.add'))}</button>${adInWindow(post, 'd2').any ? '' : `<button type="button" class="btn btn-secondary btn-sm" id="p-ad-pending" title="${esc(t('ads.pendingHelp'))}">${icon('plus', 'size-4')}${esc(t('ads.addPending'))}</button>`}<a class="btn btn-secondary btn-sm" href="#/ocr-ad/${encodeURIComponent(post.id)}">${icon('scan', 'size-4')}${esc(t('oad.fromShots'))}</a></div>
    ${adUploadHtml(choice)}
    ${eff.unknownStage ? `<p class="mt-2 text-[12px] cf-mid rounded-[8px] px-2 py-1">${esc(t('ads.unknownStage', { n: eff.unknownStage }))}</p>` : ''}
    ${eff.spend ? `<div class="mt-3 kpi-grid"><div class="kpi"><p class="kpi-label">${esc(t('ads.spend'))}</p><p class="kpi-value">${esc(yuan(eff.spend))}</p></div><div class="kpi"><p class="kpi-label">${esc(t('ads.betweenSpend'))}</p><p class="kpi-value">${esc(yuan(eff.betweenSpend) || '0元')}</p></div><div class="kpi"><p class="kpi-label">${esc(t('ads.viewsDelta'))}</p><p class="kpi-value">${eff.viewsDelta ?? '–'}</p></div><div class="kpi"><p class="kpi-label">${esc(t('ads.perView'))}</p><p class="kpi-value">${eff.perView == null ? '–' : yuan(eff.perView)}</p></div><div class="kpi"><p class="kpi-label">${esc(t('ads.perFollower'))}</p><p class="kpi-value">${eff.perFollower == null ? '–' : yuan(eff.perFollower)}</p></div></div>
      <p class="mt-2 text-[12px] text-muted">${esc(t('ads.effectNote'))}</p>` : ''}`;

  const root = xhsPage({
    nav: 'contents',
    back: '#/contents',
    title: post.title || t('xg.untitled'),
    sub: `${post.date} ${post.time} · No.${post.no ?? ''}`,
    actions: `<button type="button" class="btn btn-secondary btn-sm" id="p-title">${icon('edit', 'size-4')}${esc(t('post.editTitle'))}</button><a href="#/data/posts/${encodeURIComponent(post.id)}" class="btn btn-secondary btn-sm">${icon('table', 'size-4')}${esc(t('post.inTable'))}</a>`,
    body: `
      <section class="card mb-3 grid gap-3" id="post-review">${reviewHtml(post,posts,baseline,model)}<div class="border-t border-line pt-3">${decisionHtml(choice)}${logHtml(post,choice,logs,posts)}</div><div class="border-t border-line pt-3">${growthHtml(growth)}</div></section>
      <section class="card"><h2 class="section-step">1 · ${esc(t('post.s.plan'))}</h2>
        <label class="field mt-2"><span class="field-label">${esc(t('post.linkProject'))}</span>
          <select class="input" id="p-project"><option value="">${esc(t('post.noProject'))}</option>${projects.map((pr) => `<option value="${esc(pr.id)}" ${pr.id === post.projectId ? 'selected' : ''}>${esc(pr.name)} · ${esc(pr.startDate)}</option>`).join('')}</select></label>
        ${project ? `<dl class="mt-3 grid gap-1 text-[14px]"><div><dt class="text-[12px] text-muted">${esc(t('plan.theme'))}</dt><dd>${esc(project.plan.theme || '–')}</dd></div><div><dt class="text-[12px] text-muted">${esc(t('plan.direction'))}</dt><dd>${esc(project.plan.direction || '–')}</dd></div><div><dt class="text-[12px] text-muted">${esc(t('story.after'))}</dt><dd>${esc(project.story.finalLine || '–')}</dd></div></dl>
          <a class="btn btn-ghost btn-sm mt-2 -ml-3" href="#/p/${encodeURIComponent(project.id)}">${esc(t('post.openProject'))} ${icon('chevronRight', 'size-4')}</a>` : ''}
      </section>
      <section class="card mt-3"><h2 class="section-step">2 · ${esc(t('post.s.publish'))}</h2>
        <div class="mt-2 flex flex-wrap items-center gap-2"><span class="field-label !mb-0">${esc(t('nf.field'))}</span><div class="segmented !w-auto" role="radiogroup" aria-label="${esc(t('nf.field'))}">${FORMATS.map((f) => `<button type="button" role="radio" aria-checked="${post.format === f}" class="seg px-4 ${post.format === f ? 'is-active' : ''}" data-format="${f}">${esc(t(`nf.${f}`))}</button>`).join('')}</div><span class="text-[12px] text-muted">${esc(t('nf.fieldHelp'))}</span></div>
        <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label class="field"><span class="field-label">${esc(t('xg.type'))}</span><select class="input" id="p-type"><option value="">${esc(t('data.noType'))}</option>${types.map((x) => `<option ${x === post.contentType ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="field"><span class="field-label">D+1 유효성</span><select class="input" id="p-validity">${VALIDITY.map((v) => `<option ${v === post.validity ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="field"><span class="field-label">粉丝 <span class="font-normal text-muted">${esc(t('post.followersHint'))}</span></span><input class="input tabular-nums" inputmode="numeric" id="p-followers" value="${post.followers ?? ''}" placeholder="–" /><span data-fan-help hidden class="mt-1 text-[12px] text-muted"></span></label>
          <label class="field"><span class="field-label">${esc(t('oi.regionField'))}</span><select class="input" id="p-region">${regionOptions(post.shootRegion)}</select></label>
          <div class="field"><span class="field-label">推广判断</span><p>${esc([post.adDecisionD1, post.adAux, post.adDecisionD2].filter(Boolean).join(' / ') || '–')}</p></div>
        </div>
        ${formatPickHtml(post, 'post-pick', { image: isImage(post) })}
        ${formatCompareHtml()}
        <div class="mt-3"><p class="field-label">${esc(t('tt.subTypes'))} <span class="font-normal text-muted">${esc(t('tt.subTypesHelp'))}</span></p>
          <div class="mt-1 flex flex-wrap gap-1.5">${settings.contentTypes.filter((x) => x !== post.contentType && !SPONSOR_TYPES.includes(x)).map((x) => `<button type="button" class="pill ${post.subTypes.includes(x) ? 'cf-good' : 'pill-muted'}" aria-pressed="${post.subTypes.includes(x)}" data-subtype="${esc(x)}">${esc(x)}</button>`).join('')}</div>
          <label class="mt-2 flex items-center gap-2 text-[13px]"><input type="checkbox" id="p-sponsored" ${post.sponsored ? 'checked' : ''} /> <b>${esc(t('tt.sponsored'))}</b> <span class="text-muted">${esc(t('tt.sponsoredHelp'))}</span></label>
          ${!post.sponsored && income.some((x) => x.postId === post.id) ? `<p class="mt-1 text-[12px] cf-mid rounded-[8px] px-2 py-1">${esc(t('tt.incomeHint'))}</p>` : ''}</div>
        <div class="mt-3"><p class="field-label">${esc(t('xp.title'))}</p>
          <div class="mt-1 flex flex-col gap-2">${expsFor(settings.experiments, isImage(post)).map((ex) => `<div class="flex flex-wrap items-center gap-2 text-[13px]"><span class="min-w-[6rem] font-medium">${esc(ex.name)}</span><div class="segmented !w-auto" role="radiogroup">${['', ...ex.options].map((o) => `<button type="button" class="seg px-3 ${(post.experiments?.[ex.id] ?? '') === o ? 'is-active' : ''}" data-exp="${esc(ex.id)}" data-opt="${esc(o)}">${esc(o || '–')}</button>`).join('')}</div></div>`).join('')}</div>
          <p class="mt-1 text-[12px] text-muted">${esc(t('xp.help'))} <a class="link-btn" href="#/data/rules">${esc(t('xp.manage'))}</a></p>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
          <label class="field"><span class="field-label">${esc(t('xp.memo'))}</span><textarea class="input min-h-[72px]" id="p-xnote" maxlength="1000" rows="2" placeholder="${esc(t('xp.memoPh'))}">${esc(post.experimentNote ?? '')}</textarea></label>
          <label class="field"><span class="field-label nb-amber">${esc(t('nb.improve'))}</span><textarea class="input min-h-[72px]" id="p-improve" rows="2" maxlength="1000" placeholder="${esc(t('nb.ph'))}">${esc(post.improvementNote)}</textarea></label>
          <label class="field sm:col-span-2"><span class="field-label nb-purple">${esc(t('nb.next'))}</span><textarea class="input min-h-[72px]" id="p-next-experiment" rows="2" maxlength="1000" placeholder="${esc(t('nb.nextPh'))}">${esc(post.nextExperimentNote)}</textarea></label>
          </div>
          <p class="mt-1 text-[12px] text-muted">${esc(t('xp.memoHelp'))}</p>
          <a class="link-btn mt-2" href="#/experiments">${esc(t('nb.title'))} ↗</a></div>
        ${typeof post.extra?.captureNotes === 'string' && post.extra.captureNotes.trim() ? `<details class="mt-3 rounded-lg border border-line p-3" data-capture-notes>
          <summary class="cursor-pointer text-sm font-medium">${esc(t('post.captureNotes'))}</summary>
          <p class="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">${esc(post.extra.captureNotes)}</p>
        </details>` : ''}
        ${post.memo ? `<p class="mt-2 whitespace-pre-wrap text-[14px]"><span class="text-[12px] text-muted">备注</span><br>${esc(post.memo)}</p>` : ''}
        ${post.source ? `<p class="mt-2 text-[12px] text-muted">${esc(t('post.source', { file: post.source.file, sheet: post.source.sheet, row: post.source.row }))}</p>` : ''}
      </section>
      <section class="card mt-3"><h2 class="section-step">3 · ${esc(t('post.s.stats'))}</h2>
        <div class="table-scroll mt-2"><table class="xtable"><thead><tr><th>${esc(t('crit.metric'))}</th><th class="num" data-m="key">D+1</th><th class="num" data-m="inline">${image ? esc(t('nf.refCol', { n: imgRef.n })) : `${esc(t('crit.fixed'))} V${baseline?.version ?? ''}`}</th><th class="num" data-m="inline">D+2</th></tr></thead><tbody>${metricRows}</tbody></table></div>
        ${image ? `<p class="mt-2 text-[12px] text-muted">${esc(t(imgRef.ready ? (imgRef.reliable ? 'nf.refHelp' : 'nf.refHelpFew') : 'nf.refNone', { n: imgRef.n }))} ${esc(t('nf.videoOnly'))}</p>` : ''}
        <div class="mt-2">${relativeNote()}</div>
        ${searchTrafficHtml(post)}
        ${checkpointHtml(post, choice)}
        <p class="mt-2 text-[13px]" data-shot-count ${shotCount ? '' : 'hidden'}><a class="link-btn" href="#/ocr/${encodeURIComponent(post.id)}">${esc(t('post.shots', { n: shotCount }))}</a></p>
        <div class="mt-3 flex flex-wrap gap-2">${['d1', 'd2'].map((w) => `<a class="btn btn-secondary btn-sm" href="#/ocr/${encodeURIComponent(post.id)}/${w}">${icon('scan', 'size-4')}${esc(t(Object.values(post[w] ?? {}).some((v) => v != null) ? 'post.reShot' : 'post.shot', { stage: w === 'd1' ? 'D+1' : 'D+2' }))}</a>`).join('')}</div>
        <p class="mt-1 text-[12px] text-muted">${esc(t('post.reShotHelp'))}</p>
        <div class="mt-2 flex flex-wrap gap-2">${checkpointDays.map(day => `<a class="btn btn-secondary btn-sm" href="#/c/${encodeURIComponent(post.id)}/checkpoints/d${day}">${icon('scan','size-4')}${esc(t('br.photoDay',{day:'D+'+day}))}</a>`).join('')}</div>
        <div class="mt-3 grid gap-3 sm:grid-cols-2">${['d1', 'd2'].map((w) => `<label class="field"><span class="field-label">${esc(t('sn.noteLabel', { stage: w === 'd1' ? 'D+1' : 'D+2' }))}</span><textarea class="input min-h-[64px]" data-stage-note="${w}" rows="2" maxlength="1000" placeholder="${esc(t('sn.notePh'))}">${esc(post.stageNotes?.[w] ?? '')}</textarea></label>`).join('')}</div>
        <p class="mt-1 text-[12px] text-muted">${esc(t('sn.noteHelpPost'))}</p>
      </section>
      <section class="card mt-3"><h2 class="section-step">4 · ${esc(t('post.s.ads'))}</h2>${image ? `<p class="mt-2 text-[12px] text-muted">${esc(t('nf.adNote'))}</p>` : ''}${choice.performance.length ? `<div id="ad-round-review" class="mt-3 rounded-[12px] bg-surface-2 p-3">${decisionHtml(choice, false, true)}</div>` : ''}${adFlowHtml(adTimeline(post, posts, baseline))}<div class="mt-2" id="p-ads">${adsHtml()}</div>${quotesHtml(post, posts, model)}${adSimHtml(posts, { post, baseline, model, choice })}</section>
      <section class="card mt-3"><h2 class="section-step">5 · ${esc(t('post.s.analysis'))}</h2>
        ${funnelHtml(post, posts, baseline, 'd1', model)}
        ${image ? '' : insightList('pf', focus.items.filter((item) => item.key === 'profileConv'))}
        ${image ? '' : expHtml()}
        ${noteAdviceHtml(post, 'd1', posts, settings.experiments)}
        ${post.stageNotes?.d2 || Object.values(post.d2 ?? {}).some((v) => v != null) ? noteAdviceHtml(post, 'd2', posts, settings.experiments) : ''}
        ${noteMetaHtml(post.d1Meta, post, 'D+1', { posts })}${noteMetaHtml(post.d2Meta, post, 'D+2', { posts })}
        ${image ? '' : `<div class="mt-3">${reportHtml()}</div>`}</section>
      <button type="button" class="btn btn-ghost text-danger mt-4" id="p-delete">${icon('trash', 'size-4')}${esc(t('post.delete'))}</button>`,
  });

  bindRecord(root,post,choice);
  bindSearchTraffic(root, post);
  bindCheckpoints(root, post);
  const totalField = $('#p-followers', root);
  const lookup = followerLookup(followerHistory(posts.filter(p => p.id !== id), manual).daily);
  function refreshTotal() {
    showFollowerHint(totalField, lookup(post));
  }
  refreshTotal();
  totalField.addEventListener('input', refreshTotal);
  const releaseCapture = bindCheckpointUpload(root, post, captureDay);
  bindFunnel(root, post, posts, baseline, model);
  bindAdSim(root, posts, { post, baseline, model });
  const takeAdFiles = bindAdUpload(root, id);
  bindQuotes(root, post);
  // Keep focus when tabbing between notes. Serialize quick edits against the latest saved stamp.
  const noteSelector = '#p-xnote,#p-improve,#p-next-experiment,[data-stage-note]';
  for (const field of root.querySelectorAll(noteSelector)) {
    autoGrow(field);
    field.addEventListener('input', () => autoGrow(field));
  }
  let pendingRefresh = false;
  let writes = Promise.resolve();
  const save = (patch, msg = t('common.saved')) => {
    writes = writes.then(async () => {
      const next = { ...post, ...patch };
      if (patch.stageNotes) next.stageNotes = { ...post.stageNotes, ...patch.stageNotes };
      const [saved] = await savePosts([next],{ expectedStamps:new Map([[id,post.updatedAt]]) });
      Object.assign(post,saved);
      refreshTotal();
      toast(msg);
    }).catch(error => {
      toast(error.message === 'aborted' || error.name === 'AbortError' ? t('nb.stale') :
        t('common.saveFailed',{msg:error.message}),{tone:'error'});
    });
    return writes;
  };
  root.addEventListener('change', (e) => {
    if (e.target.id === 'p-project') save({ projectId: e.target.value });
    if (e.target.id === 'p-type') save({ contentType: e.target.value, subTypes: post.subTypes.filter((x) => x !== e.target.value) });
    if (e.target.id === 'p-sponsored') save({ sponsored: e.target.checked });
    if (e.target.id === 'p-region') save({ shootRegion: e.target.value });
    if (e.target.id === 'p-validity') save({ validity: e.target.value });
    if (e.target.id === 'p-next-experiment') save({ nextExperimentNote: e.target.value.trim() });
    if (e.target.id === 'p-improve') save({ improvementNote: e.target.value.trim() });
    if (e.target.id === 'p-xnote') save({ experimentNote: e.target.value.trim() });
    const sn = e.target.dataset?.stageNote;
    if (sn) save({ stageNotes: { [sn]: e.target.value.trim() } });
    if (e.target.id === 'p-followers') {
      const raw = e.target.value.replace(/[,\s]/g, '');
      if (raw === '') return save({ followers: null });
      if (!/^\d+$/.test(raw)) return toast(t('ocr.badInput', { n: 1 }), { tone: 'error' });
      save({ followers: Number(raw) });
    }
  });
  root.addEventListener('click', async (e) => {
    const format = e.target.closest('[data-format]')?.dataset.format;
    if (format) return format === post.format ? undefined : save({ format });
    const sub = e.target.closest('[data-subtype]')?.dataset.subtype;
    if (sub) {
      const next = post.subTypes.includes(sub) ? post.subTypes.filter((x) => x !== sub) : [...post.subTypes, sub];
      return save({ subTypes: next });
    }
    const ex = e.target.closest('[data-exp]');
    if (ex) {
      const next = { ...(post.experiments ?? {}) };
      if (ex.dataset.opt) next[ex.dataset.exp] = ex.dataset.opt;
      else delete next[ex.dataset.exp];
      return save({ experiments: next });
    }
    const drop = e.target.closest('[data-drop-memo]');
    if (drop) {
      const i = Number(drop.dataset.dropMemo);
      const memo = post.ads[i];
      if (!memo || !memoDuplicateOf(post, memo)) return;
      const ok = await confirmDialog({ title: t('ads.dupDrop'), message: t('ads.dupDropBody', { text: memo.sourceText || memo.stage }), confirmText: t('common.delete'), danger: true });
      if (!ok) return;
      return save({ ads: post.ads.filter((_, k) => k !== i) });
    }
    const ad = e.target.closest('[data-edit-ad]');
    if (ad) {
      const idx = ad.dataset.editAd === 'new' ? -1 : Number(ad.dataset.editAd);
      const res = await adSheet(idx < 0 ? normalizeAd({ executed: true }) : post.ads[idx]);
      if (!res) return;
      const ads = [...post.ads];
      if (res === 'delete') ads.splice(idx, 1);
      else if (idx < 0) ads.push(res);
      else ads[idx] = res;
      return save({ ads });
    }
    const fmtPick = e.target.closest('[data-post-pick]');
    if (fmtPick) {
      const next = pickFormat(post, fmtPick.dataset.postPick, fmtPick.dataset.v);
      return save({ videoOrient: next.videoOrient, coverOrient: next.coverOrient, coverRatio: next.coverRatio, coverGrid: next.coverGrid });
    }
    if (e.target.closest('#p-ad-pending')) {
      // An ad ran before the D+2 cut, results to come (e.g. D+2 already uploaded before asking).
      const stage = await actionSheet({ title: t('ocr.adAsk'), actions: [{ id: 'D', label: t('ocr.adD') }, { id: 'D+1', label: t('ocr.adD1') }] });
      if (!stage) return;
      return save({ ads: [...post.ads, normalizeAd({ stage, executed: true, pending: true })] });
    }
    if (e.target.closest('#p-title')) {
      // Rename the post (e.g. a title misread by OCR), also on phones where the table is awkward.
      const next = await openSheet({
        title: t('post.editTitle'),
        body: `<input class="input w-full" id="p-title-input" value="${esc(post.title)}" autofocus />
          <div class="mt-4 grid grid-cols-2 gap-2"><button type="button" class="btn btn-secondary" data-v="">${esc(t('common.cancel'))}</button><button type="button" class="btn btn-primary" data-v="1">${esc(t('common.save'))}</button></div>`,
        onMount(el, close) {
          const inp = el.querySelector('#p-title-input');
          el.addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-v]');
            if (b) close(b.dataset.v === '1' ? inp.value.trim() : null);
          });
          inp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' && !ev.isComposing) close(inp.value.trim());
          });
        },
      });
      if (next && next !== post.title) await save({ title: next }, t('common.saved'));
      return;
    }
    if (e.target.closest('#p-delete')) {
      const ok = await confirmDialog({ title: t('post.deleteTitle'), message: t('post.deleteBody', { name: post.title }), confirmText: t('common.delete'), danger: true });
      if (!ok) return;
      await deletePost(post.id);
      toast(t('post.deleted'));
      navigate('/contents', { replace: true });
    }
  });
  const refresh = () => {
    if (!isCurrent()) return;
    pendingRefresh = document.activeElement?.matches(noteSelector);
    if (!pendingRefresh) navigate(`/c/${encodeURIComponent(id)}`, { replace:true });
  };
  const stopRecords = onXhsChange(refresh);
  const updateCount = async () => {
    const n = countShots(await listShots());
    const node = root.querySelector('[data-shot-count]');
    if (node) {
      node.hidden = !n;
      node.querySelector('a').textContent = t('post.shots', { n });
    }
  };
  const stopShots = onShotsChange(updateCount);
  void updateCount();
  const off = () => { stopRecords(); stopShots(); };
  root.addEventListener('focusout',e => {
    if (pendingRefresh && e.target.matches(noteSelector)) setTimeout(() => writes.then(refresh),0);
  });
  settleScroll({ keepY });
  if (section === 'checkpoints') {
    const panel = root.querySelector('#post-checkpoints');
    panel.open = true;
    requestAnimationFrame(() => panel.querySelector('[data-checkpoint-upload]').scrollIntoView({block:'start'}));
  }
  if (previous?.savedAdPost === id) root.querySelector('#ad-round-review')?.scrollIntoView({ block: 'center' });
  return { kind: 'xhs-post', destroy() { off(); releaseCapture(); }, takeAdFiles };
}

/** Ad record form. Resolves with the edited ad, 'delete', or null. */
export function adSheet(ad) {
  const hours = [6, 12, 24];
  return openSheet({
    title: t('ads.formTitle'),
    body: `<form class="flex max-h-[70vh] flex-col gap-3 overflow-y-auto" id="ad-form">
      <div class="grid grid-cols-2 gap-3">
        <label class="field"><span class="field-label">${esc(t('ads.stage'))}</span><input class="input" name="stage" list="ad-stages" value="${esc(ad.stage)}" placeholder="${esc(t('ads.stageAutoPh'))}" /><datalist id="ad-stages">${['D', 'D+1', 'D+2', 'D+3', 'D+4', 'D+5', 'D+6', 'D+7'].map((x) => `<option>${x}</option>`).join('')}</datalist></label>
        <label class="field"><span class="field-label">${esc(t('ads.executedQ'))}</span><select class="input" name="executed"><option value="1" ${ad.executed ? 'selected' : ''}>${esc(t('ads.executed'))}</option><option value="0" ${ad.executed ? '' : 'selected'}>${esc(t('ads.notExecuted'))}</option></select></label>
        <label class="field"><span class="field-label">${esc(t('ads.start'))}</span><input class="input" type="datetime-local" name="start" value="${esc(ad.start)}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.end'))}</span><input class="input" type="datetime-local" name="end" value="${esc(ad.end)}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.hours'))}</span><select class="input" name="hoursPreset">${hours.map((h) => `<option value="${h}" ${ad.hours === h ? 'selected' : ''}>${h}h</option>`).join('')}<option value="" ${hours.includes(ad.hours) ? '' : 'selected'}>${esc(t('ads.custom'))}</option></select></label>
        <label class="field"><span class="field-label">${esc(t('ads.hoursCustom'))}</span><input class="input" inputmode="decimal" name="hours" value="${ad.hours != null && !hours.includes(ad.hours) ? ad.hours : ''}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.goal'))}</span><input class="input" name="goal" list="ad-goals" value="${esc(ad.goal)}" /><datalist id="ad-goals"><option>关注</option><option>阅读</option><option>点赞收藏</option></datalist></label>
        <label class="field"><span class="field-label">${esc(t('ads.spendYuan'))}</span><input class="input" inputmode="decimal" name="spend" value="${ad.spend ?? ''}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.creditYuan'))}</span><input class="input" inputmode="decimal" name="credit" value="${ad.credit ?? ''}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.budget'))}</span><input class="input" inputmode="decimal" name="budget" value="${ad.budget ?? ''}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.expected'))}</span><input class="input" inputmode="numeric" name="expectedFollowers" value="${ad.expectedFollowers ?? ''}" /></label>
        <label class="field"><span class="field-label">${esc(t('ads.actual'))}</span><input class="input" inputmode="numeric" name="actualFollowers" value="${ad.actualFollowers ?? ''}" /></label>
      </div>
      <label class="field"><span class="field-label">${esc(t('split.status'))}</span>
        <select name="status" class="input">${['','running','done'].map(s => `<option value="${s}" ${ad.status === s ? 'selected' : ''}>${esc(t('split.'+(s || 'unknown')))}</option>`).join('')}</select></label>
      <fieldset class="rounded-[12px] border border-line p-3"><legend class="px-1 text-[13px] font-semibold">${esc(t('ads.orderReport'))}</legend>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">${AD_METRICS.map(([k, names]) => `<label class="field"><span class="field-label">${esc(names[0])}</span><input class="input" inputmode="numeric" name="order.${k}" value="${ad.order?.[k] ?? ''}" /></label>`).join('')}</div>
      </fieldset>
      <label class="field"><span class="field-label">${esc(t('ads.result'))}</span><input class="input" name="result" value="${esc(ad.result)}" /></label>
      <label class="field"><span class="field-label">${esc(t('ads.memo'))}</span><textarea class="textarea" rows="2" name="memo">${esc(ad.memo)}</textarea></label>
      ${ad.sourceText ? `<p class="text-[12px] text-muted">${esc(t('ads.from', { text: ad.sourceText }))}</p>` : ''}
      <div class="grid grid-cols-3 gap-2"><button type="button" class="btn btn-ghost text-danger" data-v="delete">${esc(t('common.delete'))}</button><button type="button" class="btn btn-secondary" data-v="">${esc(t('common.cancel'))}</button><button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button></div>
    </form>`,
    onMount(el, close) {
      const form = el.querySelector('#ad-form');
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (b) close(b.dataset.v || null);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(form));
        const n = (v) => (String(v).trim() === '' ? null : Number(v));
        const order = Object.fromEntries(AD_METRICS.map(([k]) => [k, n(f[`order.${k}`] ?? '')]));
        const pending = ad.pending && order.follows == null && n(f.actualFollowers) == null;
        close(normalizeAd({ ...ad, ...f, pending, stage: normalizeStage(f.stage), executed: f.executed === '1', hours: n(f.hours) ?? n(f.hoursPreset), spend: n(f.spend), budget: n(f.budget), credit: n(f.credit), expectedFollowers: n(f.expectedFollowers), actualFollowers: n(f.actualFollowers), order, needsReview: false }));
      });
    },
  });
}

/** The 薯条 report numbers of an ad, its cost per result, and the audience summary. */
export function orderHtml(a) {
  const e = orderEfficiency(a);
  if (!e.hasReport) return '';
  const o = { ...a.order, follows:paidFollowers(a) };
  const cell = (label, v) => `<div><p class="text-[11px] text-muted">${esc(label)}</p><p class="font-semibold tabular-nums">${v ?? '–'}</p></div>`;
  const pct = (v) => (typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '?');
  const aud = a.audience;
  return `<div class="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-8">${AD_METRICS.map(([k, names]) => cell(names[0], o[k])).join('')}</div>
    <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]"><span>${esc(t('ads.perRead'))} <b>${esc(e.perRead == null ? '–' : yuan(e.perRead))}</b></span><span>${esc(t('ads.perLikeFav'))} <b>${esc(e.perLikeFav == null ? '–' : yuan(e.perLikeFav))}</b></span><span>${esc(t('ads.perFollow'))} <b>${esc(e.perFollow == null ? '–' : yuan(e.perFollow))}</b></span>${a.goalResult != null ? `<span>${esc(t('ads.goalResult', { goal: a.goal || '', v: a.goalResult, lo: a.estimate?.[0] ?? '?', hi: a.estimate?.[1] ?? '?' }))}</span>` : ''}${a.beatPct != null ? `<span>${esc(t('ads.beat', { v: Math.round(a.beatPct * 100) }))}</span>` : ''}${a.coupon ? `<span>${esc(t('ads.coupon', { a: a.coupon.threshold, b: a.coupon.bonus, until: a.coupon.expires || '' }))}</span>` : ''}</div>
    ${aud?.gender?.male != null ? `<p class="mt-1 text-[12px] text-muted">${esc(t('ads.audience'))}: ♂ ${pct(aud.gender.male)} · ♀ ${pct(aud.gender.female)}${aud.age ? ` · ${Object.entries(aud.age).map(([k, v]) => `${k} ${pct(v)}`).join(', ')}` : ''}</p>` : ''}`;
}
