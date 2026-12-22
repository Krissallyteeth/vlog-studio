import { followerReport } from '../../xhs/attribution.js';
import { listHypotheses } from '../../xhs/hypotheses.js';
import { bindHypotheses } from './hypotheses.js';
import { listFollowers } from '../../xhs/followers.js';
import { bindFollowers } from './followers.js';
import { listDecisions } from '../../xhs/db.js';
import { learningBrief, trackingHtml } from './outcomes.js';
import { weeklyHtml } from './review.js';
import { listProjects } from '../../data/repo.js';
import { listShots, onShotsChange } from '../../xhs/shot-sync.js';
import { listTrials } from '../../xhs/db.js';
import { chinaDay, decision, orderFacts } from '../../xhs/decisions.js';
import { comparisonSection } from './post-comparison.js';
import { budgetHtml, bindBudget, groupHtml, actionLabel } from './decisions.js';
import { dashboardTasks } from './today.js';
import { t } from '../../i18n/index.js';
import { addDays } from '../../lib/dates.js';
import { navigate, settleScroll } from '../../router.js';
import { $, confirmDialog, esc, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { fmt, signedPct, won, yuan } from '../../xhs/format.js';
import { METRIC } from '../../xhs/metrics.js';
import { BASELINE_SIZE, adTotals, buildBaseline, criteria, judge, median, medians, ordered, relDiff, stage, validPosts } from '../../xhs/stats.js';
import { activeBaseline, addBaseline, getBaselines, getSettings, listIncome, listPosts, onXhsChange } from '../../xhs/store.js';
import { chartLegend, metricChart, metricGroups, visiblePoints } from './charts.js';
import { relativeNote, xhsPage } from './shell.js';
import { adAnalysisSection } from './ads.js';
import { insightList } from './insight-text.js';
import { experimentResults, opsBrief } from '../../xhs/insights.js';
import { adviceRecord } from '../../xhs/ad-advice.js';
import { adConclusion, expConclusion, opsConclusion } from '../../xhs/conclusions.js';
import { emph } from './insight-text.js';
import { verdictBadge } from './ad-flow.js';
import { adInWindow, postRows } from '../../xhs/ad-report.js';
import { operatingInsightsHtml } from './operating-insights.js';
import { bindTypeTable, typeTableHtml } from './type-table.js';
import { bindLearning, learningCardHtml, loadLearning, updateLearningLog } from './learning.js';
import { learnModel } from '../../xhs/learning.js';
import { isImage, isVideo } from '../../xhs/note-format.js';
import { bindFormatCompare, formatCompareHtml } from './format-compare.js';
import { imageMedians } from '../../xhs/format-compare.js';
import { imageOverview } from '../../xhs/image-stats.js';
import { bindFormatPicker, formatPickerHtml, formatView } from './format-view.js';

const VIDEO_RECENT = ['views', 'ctr', 'exit2s', 'retain5s', 'completion'];
const IMAGE_RECENT = ['views', 'ctr', 'retain5s', 'interactionRate', 'favorites'];
const CF = { good: 'cf-good', mid: 'cf-mid', bad: 'cf-bad' };
// Detail tabs under the charts (the last one opened is remembered on this device).
const DASH_TABS = ['ops', 'advice', 'exp', 'posts', 'learn'];
const TAB_KEY = 'xhs-dash-tab';

function followerRanking(points, expanded) {
  const ranked = points.filter(p => Number.isFinite(p.y)).sort((a, b) => b.y - a.y);
  let rank = 0;
  const rows = ranked.map((p, i) => {
    if (i === 0 || p.y !== ranked[i - 1].y) rank = i + 1;
    const paid = p.admixed ? `<small class="ml-1 text-muted">${esc(t('dash.rankPaid'))}</small>` : '';
    return `<li class="flex items-baseline gap-2 border-b border-line py-1.5 text-[13px]"><span class="w-6 shrink-0 text-muted tabular-nums">${rank}</span>
      <span class="min-w-0 flex-1 break-words"><a class="link-btn" href="#/c/${encodeURIComponent(p.id)}">${esc(p.title || p.date || t('xg.untitled'))}</a>${paid}</span>
      <b class="shrink-0 tabular-nums">${esc(t('dash.rankFans', { n:fmt('newFollowers',p.y) }))}</b></li>`;
  });
  const visible = 5;
  const more = rows.slice(visible);
  return `<p class="text-[13px] font-semibold">${esc(t('dash.fanRanking'))}</p>
    <p class="text-[12px] text-muted">${esc(t('dash.rankCoverage', { n:ranked.length, total:points.length }))}</p>
    <ul>${rows.slice(0,visible).join('')}</ul>
    ${more.length ? `<details class="mt-2"${expanded ? ' open' : ''}><summary class="cursor-pointer link-btn text-[12px]">${esc(t('dash.rankMore',{n:more.length}))}</summary><ul>${more.join('')}</ul></details>` : ''}`;
}

export async function renderDashboard({ isCurrent, keepY, focusHypotheses = false }) {
  const [all, income, baseline, settings, learning, projects, trials, shotKeys, manual] = await Promise.all([listPosts(), listIncome(), activeBaseline(), getSettings(), loadLearning(), listProjects(), listTrials(), listShots().then(items => items.map(s => [s.postId,s.stage,s.id].join('/'))), listFollowers()]);
  // Three views (switch shown once a 图文 exists): 영상 = the video track (every analysis built on
  // the fixed baseline), 图文 = 图文 against earlier 图文, 전체 = account totals and the two formats
  // side by side. Totals (posts, followers, ad money) follow the chosen view.
  const view = formatView(all);
  const posts = all.filter(isVideo);
  const imgs = all.filter(isImage);
  const shown = view === 'all' ? all : view === 'image' ? imgs : posts;
  const model = learnModel(posts, baseline, learning, { experiments: settings.experiments, trials, accountPosts: all });
  const [decisions, hypotheses] = await Promise.all([listDecisions(), listHypotheses(all)]);
  const learnLog = all.length ? await updateLearningLog(model, learning) : learning.log;
  if (!isCurrent()) return null;
  const list = ordered(shown); // the charts' points
  const valid = validPosts(posts);
  const crit = criteria(posts, baseline, settings);
  const recent = crit.recent;
  const rViews = recent.length ? median(recent.map((p) => stage(p).views)) : null;
  const rCtr = recent.length ? median(recent.map((p) => stage(p).ctr)) : null;
  const impViews = relDiff(rViews, baseline?.medians.views, 1);
  const counts = shown.map((p) => stage(p).newFollowers).filter(Number.isFinite);
  const followersD1 = counts.reduce((sum, n) => sum + n, 0);
  const withFans = list.filter((p) => typeof p.followers === 'number');
  const fanGrowth = withFans.length > 1 ? withFans.at(-1).followers - withFans[0].followers : null;
  const ads = adTotals(shown);
  const imgOv = view === 'image' ? imageOverview(all, 'd1') : null;
  const cash = income.reduce((s, x) => s + (x.cashKRW ?? 0), 0);
  const inKind = income.reduce((s, x) => s + (x.inKindKRW ?? 0), 0);

  const brief = opsBrief(posts, baseline, { recent, experiments: settings.experiments });
  // The bottom line of a card: what it all means, what to do.
  const conclusion = (lines) => (lines.length ? `<div class="conclusion mt-3"><p class="conclusion-label">${esc(t('dash.conclusion'))}</p><ul class="mt-1 flex flex-col gap-1">${lines.map((x) => `<li>${emph(x)}</li>`).join('')}</ul></div>` : '');
  const money = (v) => (v == null ? '–' : yuan(v));
  const adLines = (rec) =>
    adConclusion(rec).map((c) => {
      const v = { ...c.vars };
      for (const k of ['a', 'b', 'cost']) if (k in v) v[k] = money(v[k]);
      return [t(`adv.c.${c.key}${c.key === 'nowGo' && c.vars.cost != null ? 'Cost' : ''}`, v), c.dear ? t('adv.c.dear') : '', c.ref ? t('adv.c.ref') : ''].filter(Boolean).join(' ');
    });
  const expLines = (res) =>
    expConclusion(res, settings.experiments).map((c) => {
      if (c.kind === 'need') return t('xp.c.need', { name: c.vars.name, list: c.vars.short.map((x) => t('xp.c.needItem', { opt: x.opt, n: x.need })).join(', ') });
      const m = c.metric ? METRIC[c.metric].zh : '';
      return t(c.kind === 'mixed' ? `xp.c.mixed.${c.vars.why}` : `xp.c.${c.kind}`, { ...c.vars, m });
    });
  const opsLines = () =>
    opsConclusion(brief).map((c) => (c.key === 'fix' ? t('ops.c.fix', { m: t(`m.${c.metric}`), act: t(`ops.c.act.${c.metric}`) }) : t(`ops.c.${c.key}`, c.vars ?? {})));
  // Ad decisions: posts waiting for one, and how following (or not) the advice turned out.
  const rec = adviceRecord(shown, baseline); // ad advice compares each post with its own format
  // Posts waiting for an ad decision (used in the summary card and the full card).
  const pendingHtml = (n = 3) => {
    const pend = tasks.ads.slice(0,n);
    return pend.length ? pend.map(({post,choice}) => '<p class="mt-2 text-[13px]"><a class="link-btn" href="#/c/'+encodeURIComponent(post.id)+'">'+esc(post.title)+'</a> · '+actionLabel(choice)+'</p>').join('') : '<p class="mt-2 text-[13px] text-muted">'+esc(t('today.noAds'))+'</p>';
  };
  const adviceCard = () => {
    const line = (g, k) => (g.n ? `<li>${esc(t(k, { n: g.measured ?? g.n, cost: g.cost == null ? '–' : yuan(g.cost), good: g.good }))}</li>` : '');
    return `<section class="card" id="advice-card"><h3 class="text-[15px] font-semibold">${esc(t('adv.cardTitle'))}</h3>
      ${pendingHtml(3)}
      <p class="mt-3 text-[13px] font-semibold">${esc(t('adv.history'))}</p>
      <ul class="mt-1 flex list-disc flex-col gap-1 pl-5 text-[13px]">${line(rec.followed, 'adv.h.followed')}${line(rec.against, 'adv.h.against')}${rec.notRun ? `<li>${esc(t('adv.h.notRun', { n: rec.notRun }))}</li>` : ''}</ul>
      ${rec.unmeasured ? `<p class="mt-1 text-[12px] text-muted">${esc(t('adv.historyMissing', { n: rec.unmeasured }))}</p>` : ''}${rec.zero ? `<p class="mt-1 text-[12px] text-muted">${esc(t('adv.historyZero', { n: rec.zero }))}</p>` : ''}
      ${conclusion(adLines(rec))}
      <details class="mt-2 text-[12px]"><summary class="cursor-pointer font-semibold">${esc(t('adv.basisTitle'))}</summary><ul class="mt-1 flex list-disc flex-col gap-0.5 pl-5 text-muted">${[1, 2, 3, 4, 5, 6].map((i) => `<li>${esc(t(`adv.basis.${i}`))}</li>`).join('')}</ul></details>
      <p class="mt-2 text-[12px] text-muted">${esc(t('adv.cardNote'))}</p></section>`;
  };
  // Experiments: per item, the options compared on the metrics they are meant to move.
  const expRes = experimentResults(posts, settings.experiments);
  const expCard = () => {
    const tagged = posts.filter((p) => Object.keys(p.experiments ?? {}).length).length;
    const rows = expRes.map((r) => {
      const g = r.groups.map((x) => `${x.opt} ${x.n ? fmt(r.metric, x.med) : '–'} (${t('xp.n', { n: x.n })})`).join(' · ');
      const v = r.verdict;
      const tag = !v ? `<span class="text-muted">${esc(t('xp.wait'))}</span>` : `<span class="badge ${v.clear ? 'cf-good' : 'bg-surface-2'}">${esc(t(v.clear ? 'xp.better' : 'xp.similar', { opt: v.best }))}</span>${v.ref ? ` <span class="badge bg-surface-2">${esc(t('ops.ref'))}</span>` : ''}${v.mixed ? ` <span class="badge cf-mid" title="${esc(t('xp.mixed'))}">${esc(t('xp.mixedShort'))}</span>` : ''}`;
      return `<li class="text-[13px]"><b>${esc(r.name)}</b> · ${esc(METRIC[r.metric].zh)} <span class="text-muted">${esc(g)}</span> ${tag}</li>`;
    });
    return `<section class="card" id="exp-card"><h3 class="text-[15px] font-semibold">${esc(t('xp.results'))}</h3>
      ${tagged ? `<ul class="mt-2 flex flex-col gap-1.5">${rows.join('')}</ul>${conclusion(expLines(expRes))}` : `<p class="mt-2 text-[13px] text-muted">${esc(t('xp.none'))}</p>`}
      <p class="mt-2 text-[12px] text-muted">${esc(t('xp.note'))}</p></section>`;
  };
  // Summary of the experiments: each item's verdict in one badge, then the bottom line.
  const expSummaryHtml = () => {
    const tagged = posts.some((p) => Object.keys(p.experiments ?? {}).length);
    if (!tagged) return `<p class="mt-2 text-[13px] text-muted">${esc(t('xp.none'))}</p>`;
    const seen = new Set();
    const badges = expRes
      .filter((r) => !seen.has(r.id) && seen.add(r.id))
      .map((r) => {
        const v = expRes.find((x) => x.id === r.id && x.verdict?.clear)?.verdict ?? r.verdict;
        const tag = !v ? `<span class="badge bg-surface-2">${esc(t('xp.waitShort'))}</span>` : `<span class="badge ${v.clear ? 'cf-good' : 'bg-surface-2'}">${esc(t(v.clear ? 'xp.better' : 'xp.similar', { opt: v.best }))}</span>${v.mixed ? ` <span class="badge cf-mid">${esc(t('xp.mixedShort'))}</span>` : ''}`;
        return `<span class="inline-flex flex-wrap items-center gap-1"><b>${esc(r.name)}</b> ${tag}</span>`;
      });
    return `<div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[13px]">${badges.join('')}</div>${conclusion(expLines(expRes))}`;
  };
  // One summary card: title, "자세히" (opens its tab), the bottom line.
  const summaryCard = (tab, title, body) => `<section class="card"><div class="flex items-center justify-between gap-2"><h3 class="text-[15px] font-semibold">${esc(title)}</h3><button type="button" class="link-btn text-[13px]" data-dash-open="${tab}">${esc(t('dash.more'))} ›</button></div>${body}</section>`;
  const analysis = adAnalysisSection({ posts: all, income, settings, baseline }, () => navigate('/xhs', { replace: true }));
  // Each post's ads, for the chart tooltips: real money, goals, price of a follower.
  const adByPost = new Map(postRows(all).map((r) => [r.post.id, r]));
  const adNote = (p) => {
    const r = adByPost.get(p.id);
    if (!r || !r.spend) return '';
    const goals = [...new Set((p.ads ?? []).filter((a) => a.executed !== false && a.goal).map((a) => a.goal))].join('·');
    const cpf = followerReport(p)?.cpf;
    return t('chart.ad', { spend: yuan(r.spend), goal: goals || '–', per: cpf != null ? t('chart.adPer', { v: yuan(cpf) }) : '' });
  };
  const kpi = (label, value, sub = '', cls = '') => `<div class="kpi ${cls}"><p class="kpi-label">${esc(label)}</p><p class="kpi-value">${esc(value)}</p>${sub ? `<p class="text-[11px] opacity-75">${esc(sub)}</p>` : ''}</div>`;
  const empty = !all.length;
  const today = chinaDay();
  const orders = orderFacts(all);
  const choices = new Map(all.map(post => [post.id, decision(post, all, baseline, { today, model, settings:settings.adPolicy, orders })]));
  const tasks = dashboardTasks(ordered(all), projects, trials, baseline, model, today, view, settings.adPolicy, choices, shotKeys);
  const comparison = comparisonSection(shown, choices, !model.factors.locked);
  const grouped = (view === 'all' ? [posts,imgs] : [shown]).map(group => {
    if (group.filter(p=>Number.isFinite(p.d2?.views)).length < 2) return '';
    const table = groupHtml(group);
    return table && (view === 'all' ? '<h3 class="font-semibold">'+esc(t(isImage(group[0]) ? 'nf.image':'nf.video'))+'</h3>' : '') + table;
  }).join('');
  const pct = (v) => (v == null ? '–' : `${(v * 100).toFixed(2)}%`);
  const trendCls = (v) => (v == null ? '' : v > 0.2 ? 'cf-good' : v < -0.2 ? 'cf-bad' : 'cf-mid');
  const followersKpi = kpi(t('dash.k.followers'), counts.length ? `+${followersD1}` : '–', [t('today.recorded', { n: counts.length, total: shown.length }), fanGrowth == null ? '' : t('dash.k.followersSub', { n: fanGrowth >= 0 ? `+${fanGrowth}` : fanGrowth })].filter(Boolean).join(' · '));
  const adsKpi = kpi(t('dash.k.ads'), yuan(ads.spend) || '0元', t('dash.k.adsSub', { credit: yuan(ads.credit) || '0元', n: ads.unconfirmed }));
  const cashKpi = kpi(t('dash.k.cash'), won(cash) || won(0), t('dash.k.cashSub', { v: won(inKind) || won(0) }));
  const kpis = {
    video: () => [
      kpi(t(imgs.length ? 'nf.k.videoPosts' : 'dash.k.posts'), String(posts.length), t('dash.k.postsSub', { ad: crit.adMixedCount, unknown: crit.unknownCount })),
      kpi(t('dash.k.valid'), String(valid.length)),
      kpi(t('dash.k.rViews'), rViews == null ? '–' : fmt('views', rViews), t('dash.k.recentSub')),
      kpi(t('dash.k.rCtr'), rCtr == null ? '–' : fmt('ctr', rCtr), t('dash.k.recentSub')),
      kpi(t('dash.k.imp'), impViews == null ? '–' : signedPct(impViews), t('dash.k.impSub', { v: baseline?.version ?? '–' }), trendCls(impViews)),
      followersKpi,
      adsKpi,
      cashKpi,
    ],
    image: () => [
      kpi(t('nf.k.posts'), String(imgs.length), t('nf.k.postsSub', { n: imgOv.usable })),
      kpi(t('nf.k.rViews'), imgOv.recent.views == null ? '–' : fmt('views', imgOv.recent.views), t('nf.k.recentSub', { n: imgOv.recentCount })),
      kpi(t('nf.k.rCtr'), imgOv.recent.ctr == null ? '–' : fmt('ctr', imgOv.recent.ctr), t('nf.k.recentSub', { n: imgOv.recentCount })),
      kpi(t('nf.k.rSave'), pct(imgOv.recent.saveRate), t('nf.k.recentSub', { n: imgOv.recentCount })),
      kpi(t('nf.k.trend'), imgOv.trend == null ? '–' : signedPct(imgOv.trend), t('nf.k.trendSub', { n: imgOv.usable }), trendCls(imgOv.trend)),
      followersKpi,
      adsKpi,
    ],
    all: () => [kpi(t('dash.k.posts'), String(all.length), t('nf.k.split', { video: posts.length, image: imgs.length })), followersKpi, adsKpi, cashKpi],
  };
  const chartGroups = metricGroups(list);
  const chartCard = (format, k) => `<section class="card"><h3 class="text-[14px] font-semibold">${esc(METRIC[k].zh)} <span class="font-normal text-muted">${esc(t(`m.${k}`))}${METRIC[k].dir < 0 ? ` · ${esc(t('dash.lowerBetter'))}` : ''}</span></h3><div class="mt-2" data-chart-format="${format}" data-chart="${k}"></div></section>`;
  // Latest five of the view. Colours: a video against the fixed baseline, a 图文 against the 图文
  // posted before it (from two of them), and none in 전체 for a 图文.
  const recentCard = () => {
    const keys = view === 'image' ? IMAGE_RECENT : VIDEO_RECENT;
    const refOf = (p) => (isImage(p) ? (view === 'image' ? imageMedians(all, p, 'd1').medians : {}) : baseline?.medians ?? {});
    const rows = ordered(shown).slice(-5).reverse();
    return `<section class="card">
            <div class="flex items-center justify-between"><h3 class="text-[15px] font-semibold">${esc(t(view === 'image' ? 'nf.recent5' : 'dash.recent5'))}</h3><a class="link-btn text-[13px]" href="#/data/posts">${esc(t('dash.all'))}</a></div>
            <div class="table-scroll mt-2"><table class="xtable"><thead><tr><th class="col-title">${esc(t('xg.title'))}</th>${keys.map((k) => `<th class="num" data-m="${k === 'views' ? 'key' : 'inline'}">${esc(METRIC[k].zh)}</th>`).join('')}</tr></thead>
            <tbody>${rows
              .map((p) => {
                const ref = refOf(p);
                const badges = `${view === 'all' && isImage(p) ? ` <span class="badge bg-surface-2">${esc(t('nf.image'))}</span>` : ''}${p.validity === '광고혼입' ? ` <span class="badge cf-mid">${esc(t('xg.admixed'))}</span>` : ''}`;
                return `<tr class="cursor-pointer" data-goto="${esc(p.id)}"><td class="col-title"><span class="font-medium">${esc(p.title)}</span>${badges}<span class="block text-[11px] text-muted">${esc(p.date)}</span></td>${keys
                  .map((k) => `<td class="num ${CF[judge(k, stage(p)[k], ref[k], p.validity)] ?? ''}">${esc(fmt(k, stage(p)[k]))}</td>`)
                  .join('')}</tr>`;
              })
              .join('')}</tbody></table></div>
            <p class="mt-2 text-[12px] text-muted">${esc(t(view === 'image' ? 'nf.recentNote' : 'dash.clickRow'))}</p>
          </section>`;
  };
  // 图文 view: the best 图文 on each metric, among 图文 only.
  const bestCard = () => {
    const rate = (k) => ['saveRate', 'shareRate', 'followRate'].includes(k);
    const val = (k, v) => (rate(k) ? pct(v) : fmt(k, v));
    const name = (k) => (rate(k) ? t(`fn.m.${k}`) : METRIC[k].zh);
    const lines = imgOv.best.map((b) => `<li class="text-[13px]">${emph(t('nf.best.line', { m: name(b.key), title: b.post.title || t('xg.untitled'), v: val(b.key, b.value), med: val(b.key, b.med) }))}</li>`);
    return `<section class="card" id="image-best"><h3 class="text-[15px] font-semibold">${esc(t('nf.best.title'))}</h3>
      ${lines.length ? `<ul class="mt-2 flex flex-col gap-1.5">${lines.join('')}</ul>` : `<p class="mt-2 text-[13px] text-muted">${esc(t('nf.best.few', { n: imgOv.usable }))}</p>`}
      <p class="mt-2 text-[12px] text-muted">${esc(t('nf.best.note'))}</p></section>`;
  };
  const picker = formatPickerHtml(all, view);

  const root = xhsPage({
    nav: 'xhs',
    wide: true,
    title: t('dash.title'),
    sub: t('dash.sub'),
    actions: `<a href="#/ocr" class="btn btn-secondary btn-sm">${icon('scan', 'size-4')}${esc(t('nav.ocr'))}</a><a href="#/data/posts" class="btn btn-secondary btn-sm">${icon('table', 'size-4')}${esc(t('nav.data'))}</a>`,
    body: tasks.html + (view === 'image' ? '' : weeklyHtml(posts,baseline)) + budgetHtml(all, settings.adPolicy) + (empty
      ? `<section class="card mb-3" data-followers></section><div class="empty card"><div class="empty-icon">${icon('chart', 'size-6')}</div><p class="font-semibold">${esc(t('dash.empty'))}</p><p class="mt-1 text-[14px] text-muted">${esc(t('dash.emptyHint'))}</p><a href="#/import" class="btn btn-primary mt-4">${icon('upload', 'size-4')}${esc(t('data.import'))}</a></div>`
      : `
      ${picker ? `<div class="mb-3 flex flex-wrap items-center gap-2" id="format-view">${picker}<p class="text-[12px] text-muted">${esc(t(`nf.viewNote.${view}`))}</p></div>` : ''}
      ${comparison.html}
      ${grouped ? '<details class="mb-3"><summary class="link-btn cursor-pointer">'+esc(t('pc.old'))+'</summary>'+grouped+'</details>' : ''}
      ${view === 'video' ? learningBrief(posts) : ''}
      <div class="kpi-grid">
        ${kpis[view]().join('')}
      </div>
      <div class="mt-2">${relativeNote()}</div>

      <!-- ① The bottom line of each area, side by side; "자세히" opens its tab below. -->
      ${
        view === 'video'
          ? `<div class="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3" id="dash-summary">
        ${summaryCard('ops', t('ops.title'), conclusion(opsLines()) || `<p class="mt-2 text-[13px] text-muted">${esc(t('ops.none'))}</p>`)}
        ${summaryCard('advice', t('adv.cardTitle'), pendingHtml(3) + conclusion(adLines(rec)))}
        ${summaryCard('exp', t('xp.results'), expSummaryHtml())}
      </div>`
          : `<div class="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2" id="dash-summary">${view === 'image' ? bestCard() : ''}${formatCompareHtml(all)}${view === 'all' ? recentCard() : ''}</div>`
      }

      <section class="mt-4" aria-labelledby="chart-period">
        <div class="flex flex-wrap items-center justify-between gap-2"><h2 id="chart-period" class="font-semibold"></h2>
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-3">
            <label class="inline-flex min-h-10 cursor-pointer items-center gap-1.5 text-[12px] font-medium sm:gap-2 sm:text-[13px]" title="${esc(t('chart.filterHint'))}">
              <input type="checkbox" data-hide-missing class="size-4 cursor-pointer accent-current" aria-describedby="chart-filter-hint">
              ${esc(t('chart.hideMissing'))}
            </label>
            <span class="sr-only" id="chart-filter-hint">${esc(t('chart.filterHint'))}</span>
            <div class="segmented segmented-2 !w-auto" role="group" aria-label="${esc(t('dash.stagePick'))}">${['d1','d2'].map(w => `<button type="button" class="seg px-1 text-[12px] sm:px-3 sm:text-[13px]" data-chart-stage="${w}">${esc(t('dash.cut.'+w))}</button>`).join('')}</div>
          </div>
        </div>
        <div class="mt-2" data-chart-legend>${chartLegend({baseline:chartGroups.length > 0})}</div>
        <p data-chart-empty hidden role="status" class="mt-3 text-[13px] text-muted">${esc(t('chart.emptyFilter'))}</p>
        <div class="mt-2 grid min-w-0 grid-cols-1 content-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          <section class="card col-span-full min-w-0"><h3 id="fan-chart-title" class="text-[14px] font-semibold"></h3>
            <div class="mt-2 grid items-start gap-4 md:grid-cols-2">
              <div class="min-w-0" data-chart="newFollowers"></div>
              <div class="min-w-0" data-fan-ranking aria-live="polite"></div>
            </div></section>
          <section class="card col-span-full min-w-0" data-followers></section>
          ${chartGroups.map(({format, keys}) =>
            (view === 'all' ? `<h3 class="col-span-full font-semibold" data-chart-heading="${format}">${esc(t('nf.'+format))}</h3>` : '') +
            keys.map(k => chartCard(format,k)).join('')).join('')}
        </div>
      </section>

      <!-- ③ The details: tabs for the video track; the 图文 view shows its latest posts and ad decisions. -->
      ${
        view === 'video'
          ? `      <div class="mt-5" id="dash-tabs">
        <div class="segmented segmented-tabs" role="tablist">${DASH_TABS.map((k) => `<button type="button" role="tab" class="seg" data-dash-tab="${k}">${esc(t(`dash.tab.${k}`))}</button>`).join('')}</div>
        <div class="mt-3" data-dash-panel="ops" role="tabpanel">
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section class="card" id="ops-brief"><h3 class="text-[15px] font-semibold">${esc(t('ops.title'))}</h3>
              ${conclusion(opsLines())}
              ${insightList('ops', brief, { empty: t('ops.none') })}
              <p class="mt-2 text-[12px] text-muted">${esc(t('ops.note'))}</p></section>
            <section class="card min-w-0">${operatingInsightsHtml(posts, baseline) || `<p class="text-[13px] text-muted">${esc(t('ops.none'))}</p>`}</section>
          </div>
        </div>
        <div class="mt-3" data-dash-panel="advice" role="tabpanel" hidden>${adviceCard()}</div>
        <div class="mt-3" data-dash-panel="exp" role="tabpanel" hidden><a class="link-btn mb-2" href="#/experiments">${esc(t("nb.title"))} ↗</a>${expCard()}</div>
        <div class="mt-3" data-dash-panel="posts" role="tabpanel" hidden>
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          ${recentCard()}
            ${typeTableHtml(posts)}
          </div>
        </div>
        <div class="mt-3" data-dash-panel="learn" role="tabpanel" hidden>
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
            ${trackingHtml(all,decisions)}
            ${learningCardHtml(model, learnLog)}
            ${longTermHtml(posts, baseline, crit)}
          </div>
        </div>
      </div>`
          : `<div class="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">${view === 'image' ? recentCard() : ''}${adviceCard()}</div>`
      }
      ${view === "video" ? "" : trackingHtml(shown,decisions)}
      <section id="ad-analysis" class="mt-8"><h2 class="text-[20px] font-bold">${esc(t('adr.section'))}</h2>
        <div class="mt-3">${analysis.html}</div></section>`) +
      '<section class="card mt-5" data-hypotheses></section>',
  });

  bindHypotheses($('[data-hypotheses]', root), all, hypotheses);
  bindFollowers($('[data-followers]', root), all, manual);
  tasks.bind(root);
  comparison.bind(root);
  bindBudget(root);
  if (!empty) {
    const filter = $('[data-hide-missing]',root);
    const filterKey = 'xhs-hide-missing';
    const maxFans = Math.max(0,...list.flatMap(p=>[p.d1?.newFollowers,p.d2?.newFollowers]).filter(Number.isFinite));
    // D+1 or D+2 (remembered). A point is "with ads" when an ad ran before that stage's data cut;
    // For count metrics a square marks the estimated organic portion, when available.
    const drawCharts = (which) => {
      const draw = (host, options) => {
        const points = visiblePoints(options.points, filter.checked);
        const hidden = filter.checked && points.length === 0;
        host.closest('.card').hidden = hidden;
        if (!hidden) metricChart(host, {...options, points});
        return !hidden;
      };
      root.querySelectorAll('[data-chart-stage]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.chartStage === which);
        b.setAttribute('aria-pressed', String(b.dataset.chartStage === which));
      });
      const day = which === 'd1' ? 'D+1' : 'D+2';
      $('#chart-period',root).textContent = t('dash.chartPeriod',{day});
      const win = new Map(list.map((p) => [p.id, adInWindow(p, which)]));
      const withAd = (p) => win.get(p.id).any || p.validity === '광고혼입';
      const natural = { views: 'naturalViews', newFollowers: 'naturalFollowers' };
      const points = (key, rows = list) =>
        rows.map((p) => {
          const w = win.get(p.id);
          const ad = withAd(p);
          const y = stage(p, which)[key];
          let note = adNote(p);
          if (key === 'newFollowers') {
            const first = p.d1?.newFollowers;
            note = which === 'd2' && Number.isFinite(y) && Number.isFinite(first)
              ? t('dash.fanChange',{first:fmt(key,first),delta:(y>first?'+':'')+fmt(key,y-first)}) : '';
          }
          return { id:p.id, shootRegion:p.shootRegion, y, y2: ad && natural[key] ? w[natural[key]] : null, admixed: ad, label: `#${p.no ?? ''}`, title: p.title, date: p.date, note };
        });
      const fans = points('newFollowers');
      const title = t('dash.newFans',{day});
      $('#fan-chart-title',root).textContent = title;
      let anyVisible = draw($('[data-chart="newFollowers"]',root), { points:fans, countMax:maxFans, format:v=>fmt('newFollowers',v), title, period:which, metric:'newFollowers', rows:list });
      const ranking = $('[data-fan-ranking]',root);
      ranking.innerHTML = followerRanking(fans, ranking.querySelector('details')?.open);
      // D+2 has no fixed baseline: its reference is the median of the posts without ads by then.
      // A 图文 never has the video baseline: the median of my valid 图文 without ads (from two).
      for (const { format, rows, keys } of chartGroups) {
        const imgRef = format === 'image' ? imageOverview(all, which).medians : null;
        const ref = (key) => (imgRef ? imgRef[key] : which === 'd1' ? baseline?.medians[key] ?? null : median(rows.filter((p) => !withAd(p)).map((p) => stage(p, 'd2')[key]).filter((v) => typeof v === 'number')));
        const refLabel = imgRef ? t('nf.chartRef') : which === 'd1' ? `V${baseline?.version ?? ''}` : t('dash.d2Median');
        let groupVisible = false;
        for (const k of keys) {
          const visible = draw($(`[data-chart-format="${format}"][data-chart="${k}"]`, root), { points: points(k, rows), period:which, metric:k, rows, baseline: ref(k), baselineLabel: refLabel, format: (v) => fmt(k, v), title: METRIC[k].zh });
          if (visible) groupVisible = true;
        }
        const heading = $(`[data-chart-heading="${format}"]`,root);
        if (heading) heading.hidden = !groupVisible;
        if (groupVisible) anyVisible = true;
      }
      $('[data-chart-legend]',root).hidden = !anyVisible;
      $('[data-chart-empty]',root).hidden = anyVisible;
    };
    let chartStage = 'd1';
    try {
      filter.checked = localStorage.getItem(filterKey) === '1';
      chartStage = localStorage.getItem('xhs-chart-stage') === 'd2' ? 'd2' : 'd1';
    } catch {
      /* ignore */
    }
    filter.addEventListener('change', () => {
      try { localStorage.setItem(filterKey, filter.checked ? '1' : '0'); } catch { /* device storage may be blocked */ }
      drawCharts(chartStage);
    });
    drawCharts(chartStage);
    root.addEventListener('click', (e) => {
      const jump = e.target.closest('[data-show-period]');
      const b = jump ? root.querySelector(`[data-chart-stage="${jump.dataset.showPeriod}"]`) : e.target.closest('[data-chart-stage]');
      if (!b) return;
      const host = jump?.closest('[data-chart]');
      try {
        localStorage.setItem('xhs-chart-stage', b.dataset.chartStage);
      } catch {
        /* ignore */
      }
      chartStage = b.dataset.chartStage;
      drawCharts(chartStage);
      if (host) {
        host.querySelector('.chart-hit')?.focus({preventScroll:true});
        host.scrollIntoView({block:'center'});
      }
    });
  }
  if (!empty) analysis.bind(root);
  if (!empty && view === 'video') bindTypeTable(root, posts, settings);
  if (!empty && view === 'video') bindLearning(root);
  if (!empty && view !== 'video') bindFormatCompare(root, all);
  if (!empty) bindFormatPicker(root, () => navigate('/xhs', { replace: true }));
  // Opened from Data → 광고기록 "see the analysis": go to that section.
  try {
    const to = sessionStorage.getItem('xhs-scroll');
    if (to) {
      sessionStorage.removeItem('xhs-scroll');
      requestAnimationFrame(() => document.getElementById(to)?.scrollIntoView({ block: 'start' }));
    }
  } catch {
    /* ignore */
  }
  // Detail tabs: one panel at a time; "자세히" on a summary card opens its tab and scrolls to it.
  const showTab = (tab, scroll = false) => {
    if (!DASH_TABS.includes(tab)) tab = 'ops';
    root.querySelectorAll('[data-dash-tab]').forEach((b) => {
      const on = b.dataset.dashTab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    root.querySelectorAll('[data-dash-panel]').forEach((el) => (el.hidden = el.dataset.dashPanel !== tab));
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch {
      /* ignore */
    }
    if (scroll) root.querySelector('#dash-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  if (!empty && view === 'video') {
    let first = 'ops';
    try {
      first = localStorage.getItem(TAB_KEY) || 'ops';
    } catch {
      /* ignore */
    }
    showTab(first);
  }
  root.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-dash-tab]');
    if (tab) return showTab(tab.dataset.dashTab);
    const open = e.target.closest('[data-dash-open]');
    if (open) return showTab(open.dataset.dashOpen, true);
  });
  root.addEventListener('click', (e) => {
    const row = e.target.closest('[data-goto]');
    if (row) navigate(`/data/posts/${encodeURIComponent(row.dataset.goto)}`);
  });
  const dashPath = focusHypotheses ? '/xhs/hypotheses' : '/xhs';
  const redraw = () => isCurrent() && navigate(dashPath, { replace: true });
  const off = onXhsChange(redraw);
  const offShots = onShotsChange(redraw);
  const refreshDay = () => {
    if (isCurrent() && !document.hidden && chinaDay() !== today) navigate(dashPath, { replace:true });
  };
  const nextDay = Date.parse(addDays(today,1)+'T00:00:00+08:00');
  const rollover = setTimeout(refreshDay,Math.max(0,nextDay-Date.now())+100);
  document.addEventListener('visibilitychange',refreshDay);
  settleScroll({ keepY });
  if (focusHypotheses && keepY == null) requestAnimationFrame(() => {
    if (!isCurrent()) return;
    const top = $('[data-hypotheses]',root).getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0,Math.max(0,top - 90));
  });
  return { kind:'xhs-dash', destroy() { off(); offShots(); clearTimeout(rollover); document.removeEventListener('visibilitychange',refreshDay); } };
}

/** Long-term view: fixed baseline vs recent 5 / recent 10 / all valid posts (shown from 20 posts). */
function longTermHtml(posts, baseline, crit) {
  const valid = validPosts(posts);
  const keys = ['views', 'ctr', 'exit2s', 'retain5s', 'completion'];
  if (valid.length < 20) {
    return `<section class="card"><h3 class="text-[15px] font-semibold">${esc(t('dash.long'))}</h3><p class="mt-1 text-[13px] text-muted">${esc(t('dash.longWait', { n: valid.length, left: 20 - valid.length }))}</p>
      <a class="btn btn-secondary btn-sm mt-3" href="#/xhs/baseline">${esc(t('crit.propose'))}</a></section>`;
  }
  const all = medians(valid);
  const r10 = medians(valid.slice(-10));
  const r5 = medians(valid.slice(-5));
  const col = (m, k) => `<td class="num">${esc(fmt(k, m[k]))}</td>`;
  return `<section class="card"><h3 class="text-[15px] font-semibold">${esc(t('dash.long'))}</h3>
    <div class="table-scroll mt-2"><table class="xtable"><thead><tr><th></th>${keys.map((k) => `<th class="num">${esc(METRIC[k].zh)}</th>`).join('')}</tr></thead><tbody>
      <tr><td>${esc(t('dash.l.fixed', { v: baseline?.version ?? '' }))}</td>${keys.map((k) => col(baseline?.medians ?? {}, k)).join('')}</tr>
      <tr><td>${esc(t('dash.l.all', { n: valid.length }))}</td>${keys.map((k) => col(all, k)).join('')}</tr>
      <tr><td>${esc(t('crit.recent10'))}</td>${keys.map((k) => col(r10, k)).join('')}</tr>
      <tr><td>${esc(t('crit.recent5'))}</td>${keys.map((k) => col(r5, k)).join('')}</tr>
    </tbody></table></div><p class="mt-2 text-[12px] text-muted">${esc(t('dash.longNote'))}</p>
    <a class="btn btn-secondary btn-sm mt-3" href="#/xhs/baseline">${esc(t('crit.propose'))}</a></section>`;
}

// ── Baseline review: new versions only on explicit approval ──
export async function renderBaseline({ isCurrent }) {
  const [posts, baselines, active] = await Promise.all([listPosts(), getBaselines(), activeBaseline()]);
  if (!isCurrent()) return null;
  const valid = validPosts(posts);
  const size = Math.min(BASELINE_SIZE, valid.length);
  const candidatePosts = valid.slice(-size);
  const candidate = size ? { ...buildBaseline(candidatePosts, { size }), postIds: candidatePosts.map((p) => p.id) } : null;
  const keys = ['exposure', 'views', 'ctr', 'exit2s', 'retain5s', 'interactionRate', 'avgWatchRatio', 'completion'];
  const root = xhsPage({
    nav: 'xhs',
    back: '#/data/criteria',
    title: t('base.title'),
    sub: t('base.sub'),
    body: `
      <section class="card"><p class="text-[14px] leading-relaxed">${esc(t('base.explain'))}</p></section>
      <section class="card mt-3">
        <h3 class="text-[15px] font-semibold">${esc(t('base.compare', { n: size }))}</h3>
        <div class="table-scroll mt-2"><table class="xtable"><thead><tr><th>${esc(t('crit.metric'))}</th><th class="num">${esc(t('base.active', { v: active?.version ?? '–' }))}</th><th class="num">${esc(t('base.candidate'))}</th><th class="num">${esc(t('base.diff'))}</th></tr></thead>
        <tbody>${keys.map((k) => {
          const d = relDiff(candidate?.medians[k], active?.medians[k], METRIC[k].dir);
          return `<tr><td>${esc(METRIC[k].zh)} <span class="text-muted text-[12px]">${esc(t(`m.${k}`))}</span></td><td class="num">${esc(fmt(k, active?.medians[k]))}</td><td class="num">${esc(fmt(k, candidate?.medians[k]))}</td><td class="num">${esc(signedPct(d))}</td></tr>`;
        }).join('')}</tbody></table></div>
        <p class="mt-2 text-[12px] text-muted">${esc(t('base.posts', { list: candidatePosts.map((p) => p.title).join(', ') }))}</p>
        <label class="field mt-3"><span class="field-label">${esc(t('base.note'))}</span><input class="input" id="base-note" placeholder="${esc(t('base.notePh'))}" /></label>
        <button type="button" class="btn btn-primary mt-3" id="base-approve" ${candidate && valid.length >= BASELINE_SIZE ? '' : 'disabled'}>${esc(t('base.approve'))}</button>
        ${valid.length < BASELINE_SIZE ? `<p class="mt-2 text-[12px] text-muted">${esc(t('base.needMore', { n: BASELINE_SIZE }))}</p>` : ''}
      </section>
      <section class="card mt-3"><h3 class="text-[15px] font-semibold">${esc(t('crit.versions'))}</h3>
        <ul class="mt-2 text-[13px]">${baselines.map((b) => `<li>Version ${b.version} · ${esc(t('crit.basedOn', { n: b.size }))}${b.version === active?.version ? ` <span class="badge cf-good">${esc(t('crit.active'))}</span>` : ''}${b.note && b.note !== 'initial-11' ? ` · ${esc(b.note)}` : ''}</li>`).join('')}</ul></section>`,
  });
  $('#base-approve', root).addEventListener('click', async () => {
    const ok = await confirmDialog({ title: t('base.confirmTitle'), message: t('base.confirmBody'), confirmText: t('base.approve') });
    if (!ok) return;
    await addBaseline({ ...candidate, note: $('#base-note', root).value.trim() || t('base.defaultNote', { n: size }), createdAt: Date.now() });
    toast(t('base.done'));
    navigate('/data/criteria', { replace: true });
  });
  return { kind: 'xhs-baseline' };
}
