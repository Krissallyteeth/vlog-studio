import { followerHistory, followerLookup, listFollowers } from '../../xhs/followers.js';
import { showFollowerHint } from './followers.js';
import { listShots, onShotsChange, ownShot, readShot, removeShot } from '../../xhs/shot-sync.js';
import { bindQuote, quoteCardHtml, quotePasteTarget } from './ad-quote.js';
import { uid } from '../../lib/ids.js';
import { t } from '../../i18n/index.js';
import { navigate } from '../../router.js';
import { $, confirmDialog, copyText, esc, openSheet, toast } from '../../ui/dom.js';
import { icon } from '../../ui/icons.js';
import { putMany } from '../../xhs/db.js';
import { fmt, parseInput, toEditText } from '../../xhs/format.js';
import { INPUT_METRICS, METRIC } from '../../xhs/metrics.js';
import { confirmByPeer, extractMetrics, mergeResults, totalsFromChannels } from '../../xhs/ocr-parse.js';
import { followerCount, isProfileScreen, metricLines, noteExtras } from '../../xhs/ocr-note.js';
import { checkpointDays } from '../../xhs/checkpoints.js';
import { noteMetaHtml } from './note-meta.js';
import { ordered } from '../../xhs/stats.js';
import { getSettings, listPosts, normalizeAd, normalizePost, savePosts } from '../../xhs/store.js';
import { expPickerHtml, noteAdviceHtml, pickFormat, postInfoHtml } from './stage-notes.js';
import { listProjects } from '../../data/repo.js';
import { VALIDITY } from '../../xhs/metrics.js';
import { SPONSOR_TYPES } from '../../xhs/type-table.js';
import { regionOptions } from './operating-insights.js';
import { adInWindow } from '../../xhs/ad-report.js';
import { xhsPage } from './shell.js';
import { FORMATS, IMAGE_IF_PRESENT, formatHint, noteFormat } from '../../xhs/note-format.js';
import { channelLines, refineNoteAudience } from './ocr-reread.js';

/*
 * Screenshot → numbers: upload → recognise → review against the image → edit → confirm → save.
 * Nothing is written until the user confirms. Uncertain numbers are never filled in.
 */

const KEEP_KEY = 'xhs-ocr-keep';
const SHOTS_OPEN_KEY = 'xhs-ocr-shots-open';


export function captureCaption(im) {
  if (im.status === 'error') return t('ocr.error');
  if (im.status === 'run') return Math.round((im.progress ?? 0) * 100) + '%';
  if (im.status !== 'done') return t('ocr.ready');
  if (im.profile) return im.followers == null ? t('ocr.profileCheck') : t('ocr.profileTotal', { n: fmt('followers', im.followers) });
  const n = Object.keys(im.result.values).length;
  return n ? t('ocr.found', { n }) : t('ocr.noPostMetrics');
}

export async function renderOcr([postId, stageParam], { isCurrent }) {
  const [posts, shots, settings, projects, manual] = await Promise.all([listPosts(), listShots(), getSettings(), listProjects(), listFollowers()]);
  if (!isCurrent()) return null;
  const list = ordered(posts).reverse();
  let keep = (() => {
    try {
      return localStorage.getItem(KEEP_KEY) !== '0';
    } catch {
      return true;
    }
  })();
  const state = { postId: postId === 'new' ? 'new' : postId && posts.some((p) => p.id === postId) ? postId : list[0]?.id ?? 'new', stage: 'd1', images: [], merged: null, choice: {} };
  // A new post from its D+1 screenshots: published yesterday, at the time I usually post.
  const yesterday = new Date(Date.now() - 86400000 + new Date().getTimezoneOffset() * -60000).toISOString().slice(0, 10);
  const times = posts.map((p) => p.time).filter(Boolean);
  const usualTime = times.sort((a, b) => times.filter((x) => x === b).length - times.filter((x) => x === a).length)[0] ?? '19:20';
  const post = () => posts.find((p) => p.id === state.postId) ?? null;
  // The post's format (영상 / 图文), chosen on this screen for every upload: a new post gets it, an
  // existing post is changed to it when saved. The screenshots can hint at the wrong one.
  state.format = noteFormat(post());
  // Default stage: D+2 once D+1 is filled in.
  if (post() && Object.values(post().d1).some((v) => v != null)) state.stage = 'd2';
  // Asked for a stage (post detail: "upload D+1 again").
  if (post() && (stageParam === 'd1' || stageParam === 'd2')) state.stage = stageParam;
  // The post fields otherwise picked on the post detail, the experiment choices and the
  // "특이사항" of each stage: all written with the numbers on save.
  const INFO_KEYS = ['contentType', 'validity', 'shootRegion', 'projectId', 'subTypes', 'sponsored', 'experimentNote', 'videoOrient', 'coverOrient', 'coverGrid', 'coverRatio'];
  const loadNotes = () => {
    const p = post() ?? normalizePost({ validity: '미확인' });
    state.exp = { ...(p.experiments ?? {}) };
    state.notes = { ...(p.stageNotes ?? {}) };
    state.info = Object.fromEntries(INFO_KEYS.map((k) => [k, Array.isArray(p[k]) ? [...p[k]] : p[k]]));
  };
  loadNotes();
  const usedBytes = shots.reduce((s, x) => s + (x.sizeBytes ?? x.blob?.size ?? 0), 0);

  const root = xhsPage({
    nav: 'more',
    wide: true,
    back: postId ? `#/c/${encodeURIComponent(postId)}` : '#/more',
    title: t('ocr.title'),
    sub: t('ocr.sub'),
    body: `
      <div class="segmented segmented-2 mb-3"><a class="seg is-active" href="#/ocr">${esc(t('oad.tabStats'))}</a><a class="seg" href="#/ocr-ad${postId ? `/${encodeURIComponent(postId)}` : ''}">${esc(t('oad.tabAd'))}</a></div>
      <section class="card">
        <div class="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
          <label class="field"><span class="field-label">${esc(t('ocr.post'))}</span>
            <select class="input" id="ocr-post"><option value="new" ${state.postId === 'new' ? 'selected' : ''}>${esc(t('ocr.newPost'))}</option>${list.map((p) => `<option value="${esc(p.id)}" ${p.id === state.postId ? 'selected' : ''}>${esc(`${p.date} · ${p.title}`)}</option>`).join('')}</select></label>
          <div class="field"><span class="field-label">${esc(t('ocr.stage'))}</span>
            <div class="segmented segmented-2" role="radiogroup"><button type="button" class="seg" data-stage="d1">D+1</button><button type="button" class="seg" data-stage="d2">D+2</button></div></div>
          <div class="field"><span class="field-label">${esc(t('nf.field'))}</span>
            <div class="segmented segmented-2" role="radiogroup">${FORMATS.map((f) => `<button type="button" class="seg" data-fmt="${f}">${esc(t(`nf.${f}`))}</button>`).join('')}</div></div>
        </div>
        <p class="mt-2 text-[12px] text-muted" id="ocr-fmt-note"></p>
        <div id="late-capture-links" class="mt-2 flex flex-wrap gap-2"></div>
        <div id="ocr-adask"></div>
        <div class="mt-3 rounded-[12px] border border-line p-3">
          <p class="text-[14px] font-semibold" id="ocr-info-title"></p>
          <p class="mt-0.5 text-[12px] text-muted" id="ocr-info-help"></p>
          <div class="mt-2" id="ocr-info"></div>
          <p class="field-label mt-3" id="ocr-exp-label"></p>
          <div class="mt-1" id="ocr-cover"></div>
          <label class="field mt-3" id="ocr-xnote-wrap"><span class="field-label">${esc(t('xp.memo'))}</span><textarea class="input min-h-[64px]" id="ocr-xnote" rows="2" maxlength="1000" placeholder="${esc(t('xp.memoPh'))}"></textarea></label>
          <label class="field mt-3"><span class="field-label" id="ocr-note-label"></span><textarea class="input min-h-[72px]" id="ocr-note" rows="2" maxlength="1000" placeholder="${esc(t('sn.notePh'))}"></textarea></label>
          <p class="mt-1 text-[12px] text-muted">${esc(t('sn.noteHelp'))}</p>
          <div id="ocr-note-advice"></div>
        </div>
        <div id="ocr-new" class="mt-3 hidden grid gap-3 sm:grid-cols-3">
          <label class="field"><span class="field-label">배포내용</span><input class="input" id="ocr-new-title" /></label>
          <label class="field"><span class="field-label">배포일자</span><input class="input" type="date" id="ocr-new-date" value="${yesterday}" /></label>
          <label class="field"><span class="field-label">배포시간</span><input class="input" type="time" id="ocr-new-time" value="${esc(usualTime)}" /></label>
        </div>
        <div class="drop-target mt-3 rounded-[14px] border-2 border-dashed border-line p-4 text-center" id="ocr-drop">
          <div class="drop-overlay" aria-hidden="true">${icon('upload', 'size-6')}<span>${esc(t('ocr.dropHere'))}</span></div>
          <p class="text-[14px]">${esc(t('ocr.pickHint'))}</p>
          <label class="btn btn-primary mt-3 cursor-pointer">${icon('upload', 'size-5')}${esc(t('ocr.pick'))}<input type="file" id="ocr-files" accept="image/*" multiple class="sr-only" /></label>
        </div>
        <div id="ocr-thumbs" class="mt-3 flex flex-wrap gap-2"></div>
        <label class="mt-3 flex items-start gap-2 text-[13px]"><input type="checkbox" id="ocr-keep" ${keep ? 'checked' : ''} class="mt-0.5" /><span>${esc(t('ocr.keep'))}<span class="block text-muted" data-shot-policy>${esc(t('ocr.keepPolicy', { n: shots.length, mb: (usedBytes / 1048576).toFixed(1) }))}</span></span></label>
        <button type="button" class="btn btn-primary mt-3 w-full sm:w-auto" id="ocr-run" disabled>${icon('scan', 'size-5')}${esc(t('ocr.run'))}</button>
        <p class="mt-2 text-[12px] text-muted">${esc(t('ocr.privacy'))}</p>
      </section>
      ${quoteCardHtml()}
      <div id="ocr-result" class="mt-4"></div>
      <div data-archive>${savedShotsHtml(shots, posts, postId)}</div>`,
  });

  const thumbs = $('#ocr-thumbs', root);
  // A new post: the estimate read now is saved with the post and its numbers.
  state.pendingQuotes = []; state.quoteImages = [];
  bindQuote(root, () => ({ post: post(), stage: state.stage, title: $('#ocr-new-title', root)?.value.trim() ?? '', hold: (q, images) => { state.pendingQuotes.push(q); state.quoteImages.push(...images); } }));
  const result = $('#ocr-result', root);
  // D+2 of an existing post: the "ad before the D+2 cut?" question, right on the upload screen.
  const drawAdAsk = () => {
    const p = post();
    $('#ocr-adask', root).innerHTML = state.stage === 'd2' && p ? adAskHtml(p) : '';
  };
  // The post as it would be saved: current choices, note and recognised numbers.
  const preview = () => {
    const p = post() ?? normalizePost({ title: $('#ocr-new-title', root)?.value ?? '', date: $('#ocr-new-date', root)?.value ?? '', time: $('#ocr-new-time', root)?.value ?? '', validity: '미확인' });
    const typed = state.merged ? Object.fromEntries(Object.entries(state.choice).filter(([, v]) => typeof v === 'number')) : {};
    return { ...p, ...state.info, [state.stage]: { ...p[state.stage], ...typed }, experiments: { ...state.exp }, stageNotes: { ...state.notes } };
  };
  const drawAdvice = () => {
    $('#ocr-note-advice', root).innerHTML = noteAdviceHtml(preview(), state.stage, posts, settings.experiments);
  };
  // D+1: everything the post needs at once. D+2: only the cover and the note.
  const types = () => [...new Set([...settings.contentTypes, state.info.contentType].filter(Boolean))];
  const drawInfo = () => {
    const d1 = state.stage === 'd1';
    $('#ocr-info', root).innerHTML = d1 ? postInfoHtml(state.info, { types: types(), subTypeChoices: settings.contentTypes.filter((x) => !SPONSOR_TYPES.includes(x)), projects, validity: VALIDITY, regionOptions, image: state.format === 'image' }) : '';
  };
  const drawExp = () => {
    $('#ocr-cover', root).innerHTML = expPickerHtml(settings.experiments, state.exp, { coverOnly: state.stage !== 'd1', image: state.format === 'image' });
  };
  const drawNotes = () => {
    const d1 = state.stage === 'd1';
    $('#ocr-info-title', root).textContent = t(d1 ? 'sn.infoTitle' : 'sn.coverTitle');
    $('#ocr-info-help', root).textContent = t(d1 ? 'sn.infoHelp' : 'sn.coverHelp');
    $('#ocr-exp-label', root).textContent = t(d1 ? 'xp.title' : 'sn.coverOnly');
    $('#ocr-xnote-wrap', root).classList.toggle('hidden', !d1);
    $('#ocr-xnote', root).value = state.info.experimentNote ?? '';
    drawInfo();
    drawExp();
    $('#ocr-note-label', root).textContent = t('sn.noteLabel', { stage: state.stage === 'd1' ? 'D+1' : 'D+2' });
    $('#ocr-note', root).value = state.notes[state.stage] ?? '';
    drawAdvice();
  };
  const drawStage = () => {
    root.querySelectorAll('[data-stage]').forEach((b) => b.classList.toggle('is-active', b.dataset.stage === state.stage));
    drawAdAsk();
    drawNotes();
  };
  const drawNew = () => {
    $('#ocr-new', root).classList.toggle('hidden', state.postId !== 'new');
    $('#late-capture-links', root).innerHTML = post() ? checkpointDays.map(day =>
      `<a class="btn btn-secondary btn-sm" href="#/c/${encodeURIComponent(post().id)}/checkpoints/d${day}">${esc(t('br.photoDay',{day:'D+'+day}))}</a>`).join('') : '';
  };
  // Format switch, its note, the hint from the screenshots, and the rows a 图文 does not have.
  const drawFormat = () => {
    if (state.stage === 'd1' && $('#ocr-info', root)) drawInfo(); // the video row comes and goes with the format
    if ($('#ocr-cover', root)) drawExp(); // so does the 인트로 item
    root.querySelectorAll('[data-fmt]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.fmt === state.format);
      b.setAttribute('aria-checked', String(b.dataset.fmt === state.format));
    });
    const p = post();
    $('#ocr-fmt-note', root).textContent = p && noteFormat(p) !== state.format ? t('nf.ocr.willChange', { from: t(`nf.${noteFormat(p)}`), to: t(`nf.${state.format}`) }) : t(`nf.ocr.${state.format}`);
    const hint = $('#ocr-fmt-hint', root);
    if (hint) {
      const h = formatHint(state.merged, state.format);
      hint.innerHTML = h ? `<p class="notice mt-2 text-[13px] cf-mid">${icon('info', 'size-5 mt-0.5')}<span>${esc(t(`nf.hint.${h}`))} <button type="button" class="link-btn font-semibold" data-fmt="${h === 'looksVideo' ? 'video' : 'image'}">${esc(t(h === 'looksVideo' ? 'nf.toVideo' : 'nf.toImage'))}</button></span></p>` : '';
    }
    result.querySelectorAll('[data-img-only-if]').forEach((tr) => tr.classList.toggle('hidden', state.format === 'image'));
  };
  drawStage();
  drawNew();
  drawFormat();

  function drawThumbs() {
    thumbs.innerHTML = state.images
      .map((im, i) => `<figure class="ocr-thumb"><button type="button" data-view-img="${i}"><img src="${im.url}" alt="" /></button>
        <figcaption>${esc(captureCaption(im))}</figcaption>
        <button type="button" class="ocr-x" data-rm-img="${i}" aria-label="${esc(t('common.delete'))}">${icon('x', 'size-4')}</button></figure>`)
      .join('');
    $('#ocr-run', root).disabled = !state.images.length || state.images.some((im) => im.status === 'run');
  }

  function addFiles(files) {
    for (const f of [...files].filter((x) => x.type.startsWith('image/'))) state.images.push({ file: f, url: URL.createObjectURL(f), status: 'ready' });
    drawThumbs();
  }

  async function run() {
    const { recognize, OcrEngineError } = await import('../../xhs/ocr-engine.js');
    result.innerHTML = `<p class="card text-[14px]">${esc(t('ocr.loading'))}</p>`;
    for (const im of state.images) {
      if (im.status === 'done') continue;
      im.status = 'run';
      im.progress = 0;
      drawThumbs();
      try {
        const out = await recognize(im.file, (m) => {
          if (m.status === 'recognizing text') {
            im.progress = m.progress;
            const cap = thumbs.querySelectorAll('figcaption')[state.images.indexOf(im)];
            if (cap) cap.textContent = `${Math.round(m.progress * 100)}%`;
          } else if (/load/.test(m.status)) result.innerHTML = `<p class="card text-[14px]">${esc(t('ocr.loading'))} (${esc(m.status)} ${Math.round((m.progress ?? 0) * 100)}%)</p>`;
        });
        im.text = out.text;
        im.lines = out.lines;
        // Comment screens and a traffic channel's own block are not the note's metrics.
        im.profile = isProfileScreen(out.lines);
        im.followers = im.profile ? followerCount([out.lines]) : null;
        im.result = extractMetrics(metricLines(out.lines));
        im.status = 'done';
      } catch (err) {
        console.error(err);
        if (err instanceof OcrEngineError) {
          // The engine did not load: nothing is wrong with the images; say what to do and stop.
          im.status = 'ready';
          drawThumbs();
          result.innerHTML = `<p class="card cf-mid text-[14px]">${esc(t('ocr.engineFail'))}</p>`;
          return;
        }
        im.status = 'error';
        im.error = err?.message ?? String(err);
      }
      drawThumbs();
    }
    state.merged = mergeResults(state.images.filter((im) => im.status === 'done').map((im) => im.result));
    // Title, publish time, data cut, peer rank, sources, audience from the same screenshots.
    const read = state.images.filter((im) => im.status === 'done' && im.lines);
    const exposure = state.merged.exposure;
    const lines = [];
    for (const im of read) lines.push(await channelLines(im.lines, im.file));
    state.extras = noteExtras(lines, { exposure: exposure?.status === 'ok' ? exposure.value : null });
    // Audience rows whose name or share was not read: read again from the image (city, interest …).
    if (state.extras.rows?.some((r) => !r.name || r.value == null)) {
      result.innerHTML = `<p class="card text-[14px]">${esc(t('ocr.reread'))}</p>`;
      state.rereadLog = await refineNoteAudience(state.extras, read.map((im) => im.file)).catch((err) => [`! ${err?.message ?? err}`]);
    }
    // A card left "check" that the note's 同类 comparison sheet reads the same is confirmed.
    state.merged = confirmByPeer(state.merged, state.extras.peer);
    // 观看数 / 曝光数 not on the screenshots: offered from a channel's detail block, to check.
    state.merged = totalsFromChannels(state.merged, state.extras.channels);
    // Video length from the retention chart (its time marks split the video in four): the
    // average watch ratio can then be calculated.
    if (!state.merged.duration && state.extras.duration) {
      state.merged.duration = { status: 'ok', value: state.extras.duration, from: [{ value: state.extras.duration, text: `${Math.floor(state.extras.duration / 60)}:${String(state.extras.duration % 60).padStart(2, '0')}`, image: 0, conf: 90 }] };
      state.choice.duration = state.extras.duration;
    }
    if (state.postId === 'new') {
      const ti = $('#ocr-new-title', root);
      if (ti && !ti.value.trim() && state.extras.title) ti.value = state.extras.title;
      if (state.extras.publishedAt) {
        $('#ocr-new-date', root).value = state.extras.publishedAt.slice(0, 10);
        $('#ocr-new-time', root).value = state.extras.publishedAt.slice(11, 16);
      } else if (!state.extras.snapshotDerived && /T00:00$/.test(state.extras.snapshotAt ?? '')) {
        // No publish time read, but the data cut ("数据更新至 12-06 00:00") is midnight after the
        // publish day for D+1 (two days after for D+2): the publish date, better than "yesterday".
        const back = state.stage === 'd1' ? 1 : 2;
        $('#ocr-new-date', root).value = new Date(Date.parse(`${state.extras.snapshotAt.slice(0, 10)}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
      }
    }
    state.choice = {};
    for (const [key, m] of Object.entries(state.merged)) if (m.status === 'ok') state.choice[key] = m.value;
    drawResult();
    drawAdvice();
  }

  const lookup = followerLookup(followerHistory(posts, manual).daily);
  function previewFollowers() {
    const input = $('#ocr-followers', root);
    if (input) showFollowerHint(input, lookup(post() ?? { date: $('#ocr-new-date', root).value }));
  }

  function drawResult() {
    const p = post();
    const existing = p ? p[state.stage] : {};
    const readFans = state.extras?.followers;
    const different = readFans != null && p?.followers != null && p.followers !== readFans;
    const errors = state.images.filter((im) => im.status === 'error');
    const rows = INPUT_METRICS.filter((m) => !(state.stage === 'd2' && m.computedD2)).map((m) => {
      const r = state.merged?.[m.key];
      const chosen = state.choice[m.key];
      const old = existing?.[m.key] ?? null;
      const status = !r ? 'missing' : r.status === 'conflict' && chosen === undefined ? 'conflict' : r.status === 'check' && chosen === undefined ? 'check' : 'ok';
      const options = r?.options ?? r?.from ?? [];
      const diff = chosen != null && old != null && Math.abs(chosen - old) > 1e-9;
      const imgHide = status === 'missing' && chosen == null && IMAGE_IF_PRESENT.includes(m.key) ? ' data-img-only-if' : '';
      return `<tr${imgHide} class="${status === 'check' || status === 'conflict' ? 'cf-mid' : status === 'missing' ? '' : diff ? 'cf-bad' : ''}">
        <td><b>${esc(m.zh)}</b> <span class="text-[12px] text-muted">${esc(t(`m.${m.key}`))}</span></td>
        <td>${options.map((o) => `<button type="button" class="ocr-cand ${chosen === (o.value ?? o.candidate) ? 'is-on' : ''}" data-cand="${m.key}" data-v="${o.value ?? o.candidate}" title="${esc(t('ocr.fromImage', { n: o.image + 1, conf: Math.round(o.conf ?? 0) }))}">${esc(o.text)} <span class="text-[10px] text-muted">${o.reason === 'calc' ? '' : `#${o.image + 1}`}${o.reason ? `${o.reason === 'calc' ? '' : ' · '}${esc(t(`ocr.why.${o.reason}`))}` : ''}</span></button>`).join(' ') || '<span class="text-muted">–</span>'}</td>
        <td><input class="input !h-9 !w-28 text-right tabular-nums" data-val="${m.key}" value="${esc(chosen == null ? '' : toEditText(m.key, chosen))}" placeholder="${status === 'missing' ? '' : esc(t('ocr.needCheck'))}" />${m.kind === 'pct' ? ' %' : ''}</td>
        <td class="num">${esc(fmt(m.key, old))}</td>
        <td>${esc(t(`ocr.st.${status === 'ok' && diff ? 'diff' : status}`))}</td></tr>`;
    });
    // Mount the originals once per recognition run. Switching stages or posts
    // must leave the image scroller and its loaded images in the document.
    if (!$('#ocr-review', result)) {
      result.innerHTML = `
        <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
          <section id="ocr-review" class="card"></section>
          <aside class="card xl:sticky xl:top-4 self-start"><h3 class="text-[14px] font-semibold">${esc(t('ocr.original'))}</h3>
            <div class="mt-2 flex max-h-[75vh] flex-col gap-2 overflow-y-auto">${state.images.map((im, i) => `<figure><img src="${im.url}" alt="" class="w-full rounded-[10px] border border-line" /><figcaption class="text-[11px] text-muted">#${i + 1} ${esc(im.file.name)}</figcaption></figure>`).join('')}</div></aside>
        </div>`;
    }
    $('#ocr-review', result).innerHTML = `
          <h2 class="text-[16px] font-semibold">${esc(t('ocr.results', { stage: state.stage === 'd1' ? 'D+1' : 'D+2' }))}</h2>
          <p class="mt-1 text-[12px] text-muted">${esc(t('ocr.legend'))}</p>
          <div id="ocr-fmt-hint"></div>
          ${errors.length ? `<p class="form-error mt-2">${esc(t('ocr.failed', { n: errors.length, msg: errors[0].error }))}</p>` : ''}
          <div class="table-scroll mt-2"><table class="xtable"><thead><tr><th>${esc(t('crit.metric'))}</th><th>${esc(t('ocr.recognised'))}</th><th>${esc(t('ocr.toSave'))}</th><th class="num">${esc(t('ocr.inApp'))}</th><th>${esc(t('imp.th.status'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
          ${p && state.extras?.title && state.extras.title !== p.title ? `<label class="mt-3 flex items-start gap-2 rounded-[10px] bg-surface-2 px-3 py-2 text-[13px]"><input type="checkbox" id="ocr-fix-title" class="mt-1" /><span>${esc(t('ocr.fixTitle', { now: p.title, read: state.extras.title }))}</span></label>` : ''}
          <label class="field mt-3"><span class="field-label">${esc(t('ocr.followers'))}</span>
            <input class="input !w-40 tabular-nums" inputmode="numeric" id="ocr-followers" value="${esc(state.followersDraft ?? p?.followers ?? readFans ?? '')}" placeholder="–" /><span data-fan-help hidden class="mt-1 text-[12px] text-muted"></span></label>
          <p class="mt-1 text-[12px] text-muted">${esc(different ? t('ocr.keepProfile') : readFans != null ? t('ocr.followersRead', { n: fmt('followers', readFans) }) : t('ocr.followersHelp'))}</p>
          ${different ? `<button type="button" class="btn btn-secondary btn-sm mt-2" id="ocr-use-profile">${esc(t('ocr.useProfile', { n: fmt('followers', readFans) }))}</button>` : ''}
          ${noteMetaHtml(state.extras, p, state.stage === 'd1' ? 'D+1' : 'D+2', { posts, edit: true })}
          <div class="mt-3 flex flex-wrap gap-2"><button type="button" class="btn btn-primary" id="ocr-save">${esc(t('ocr.save'))}</button><button type="button" class="btn btn-secondary" id="ocr-text">${esc(t('ocr.showText'))}</button></div>`;
    previewFollowers();
    drawFormat();
  }

  /**
   * D+2: did an ad run before its data was cut? An ad already recorded says so; otherwise the user
   * is asked (the order results usually come days later).
   */
  function adAskHtml(p) {
    const win = adInWindow(p, 'd2');
    if (win.any) {
      const cut = Date.parse(`${p.date}T00:00:00Z`) + 2 * 86400000;
      const ads = (p.ads ?? []).filter((a) => a.executed !== false && (a.start ? Date.parse(`${a.start.slice(0, 10)}T00:00:00Z`) < cut : ['D', 'D+1'].includes(a.stage)));
      return `<p class="notice mt-3 text-[13px]">${esc(t('ocr.adKnown', { list: ads.map((a) => a.stage || '?').join(', ') || 'D+1' }))}</p>`;
    }
    return `<div class="mt-3 rounded-[12px] border border-line p-3"><p class="text-[14px] font-semibold">${esc(t('ocr.adAsk'))}</p>
      <div class="mt-2 inline-flex flex-wrap gap-1 rounded-[14px] bg-surface-2 p-1" role="radiogroup">${['none', 'D', 'D+1'].map((v) => `<button type="button" class="seg px-3 ${state.adAsk === v ? 'is-active' : ''}" data-adask="${v}" aria-checked="${state.adAsk === v}">${esc(v === 'none' ? t('ocr.adNone') : v === 'D' ? t('ocr.adD') : t('ocr.adD1'))}</button>`).join('')}</div>
      <p class="mt-1 text-[12px] text-muted">${esc(t('ocr.adAskHelp'))}</p></div>`;
  }

  async function save() {
    // Read the edit boxes: they are the final values.
    const values = {};
    let bad = 0;
    result.querySelectorAll('[data-val]').forEach((inp) => {
      const v = parseInput(inp.dataset.val, inp.value);
      if (v === undefined) bad++;
      else if (v !== null) values[inp.dataset.val] = v;
    });
    // Channel values as corrected in the review table (blank = not read).
    result.querySelectorAll('[data-ch]').forEach((inp) => {
      const [k, f] = inp.dataset.ch.split('.');
      const raw = inp.value.trim().replace(',', '.').replace(/[%秒s초]$/, '');
      const v = raw === '' ? null : Number(raw);
      if (raw !== '' && !(v >= 0)) return bad++;
      const ch = (state.extras.channels ??= {});
      ch[k] ??= {};
      if (v == null) delete ch[k][f];
      else ch[k][f] = inp.dataset.kind === 'pct' ? Number((v / 100).toPrecision(10)) : v;
      if (!Object.keys(ch[k]).length) delete ch[k];
    });
    const fansRaw = ($('#ocr-followers', root)?.value ?? '').replace(/[,\s]/g, '');
    const fans = fansRaw === '' ? null : Number(fansRaw);
    if (fans != null && (!/^\d+$/.test(fansRaw) || !Number.isSafeInteger(fans))) bad++;
    if (bad) return toast(t('ocr.badInput', { n: bad }), { tone: 'error' });
    const pending = Object.keys(state.merged ?? {}).filter((k) => !(k in values) && ['check', 'conflict'].includes(state.merged[k].status));
    let target = post();
    if (state.postId === 'new') {
      const title = $('#ocr-new-title', root).value.trim();
      if (!title) return toast(t('ocr.needTitle'), { tone: 'error' });
      target = normalizePost({ title, date: $('#ocr-new-date', root).value, time: $('#ocr-new-time', root).value, validity: '미확인', format: state.format, no: Math.max(0, ...posts.map((p) => p.no ?? 0)) + 1 });
    }
    const changes = Object.entries(values).map(([k, v]) => ({ k, before: target[state.stage][k], after: v })).filter((c) => c.before !== c.after);
    if (fans != null && fans !== target.followers) changes.push({ k: 'followers', before: target.followers, after: fans });
    // Post fields, experiment choices and the note that differ from what the post has.
    const expChanges = settings.experiments.filter((ex) => (state.exp[ex.id] ?? '') !== (target.experiments?.[ex.id] ?? ''));
    const same = (a, b) => (Array.isArray(a) ? JSON.stringify(a) === JSON.stringify(b ?? []) : (a ?? '') === (b ?? ''));
    const info = { ...state.info, experimentNote: (state.info.experimentNote ?? '').trim(), subTypes: (state.info.subTypes ?? []).filter((x) => x !== state.info.contentType) };
    const infoChanges = INFO_KEYS.filter((k) => !same(info[k], target[k]));
    const infoLine = (k) => {
      const v = info[k];
      const shown = k === 'videoOrient' || k === 'coverOrient' ? (v ? t(`fmt.o.${v}`) : '–') : k === 'coverGrid' ? (v ? t(`fmt.g.${v}`) : '–') : k === 'sponsored' ? t(v ? 'sn.yes' : 'sn.no') : k === 'subTypes' ? v.join(', ') || '–' : k === 'shootRegion' ? t(`oi.region.${v || 'unset'}`) : k === 'projectId' ? projects.find((pr) => pr.id === v)?.name ?? '–' : k === 'experimentNote' ? (v ? t('sn.saved') : t('sn.cleared')) : v || '–';
      return `<li>${esc(t(`sn.f.${k}`))}: ${esc(shown)}</li>`;
    };
    const noteNow = (state.notes[state.stage] ?? '').trim();
    const noteChanged = noteNow !== (target.stageNotes?.[state.stage] ?? '').trim();
    const fmtChange = state.postId !== 'new' && noteFormat(target) !== state.format;
    const ok = await openSheet({
      title: t('ocr.confirmTitle', { title: target.title, stage: state.stage === 'd1' ? 'D+1' : 'D+2' }),
      body: `<div class="table-scroll max-h-[50vh]"><table class="xtable"><thead><tr><th>${esc(t('crit.metric'))}</th><th class="num">${esc(t('grid.before'))}</th><th class="num">${esc(t('grid.after'))}</th></tr></thead><tbody>${changes.map((c) => `<tr><td>${esc(c.k === 'followers' ? t('ocr.followers') : METRIC[c.k].zh)}</td><td class="num text-muted">${esc(fmt(c.k, c.before) || '∅')}</td><td class="num font-semibold">${esc(fmt(c.k, c.after))}</td></tr>`).join('') || `<tr><td colspan="3" class="text-muted">${esc(t('ocr.noChange'))}</td></tr>`}</tbody></table></div>
        ${infoChanges.length || expChanges.length || noteChanged ? `<ul class="mt-2 list-disc pl-5 text-[13px]">${infoChanges.map(infoLine).join('')}${expChanges.map((ex) => `<li>${esc(t('sn.confirmExp', { name: ex.name, opt: state.exp[ex.id] || '–' }))}</li>`).join('')}${noteChanged ? `<li>${esc(noteNow ? t('sn.confirmNote', { stage: state.stage === 'd1' ? 'D+1' : 'D+2' }) : t('sn.confirmNoteClear', { stage: state.stage === 'd1' ? 'D+1' : 'D+2' }))}</li>` : ''}</ul>` : ''}
        ${fmtChange ? `<p class="mt-2 text-[13px] font-semibold">${esc(t('nf.ocr.willChange', { from: t(`nf.${noteFormat(target)}`), to: t(`nf.${state.format}`) }))}</p>` : ''}
        ${state.postId === 'new' && state.pendingQuotes.length ? `<p class="mt-2 text-[13px]">${esc(t('aq.withPost', { n: state.pendingQuotes.length }))}</p>` : ''}
        ${pending.length ? `<p class="mt-2 text-[13px] cf-mid rounded-[8px] px-2 py-1">${esc(t('ocr.pendingLeft', { list: pending.map((k) => METRIC[k].zh).join(', ') }))}</p>` : ''}
        <p class="mt-2 text-[12px] text-muted">${esc(keep ? t('ocr.willKeep', { n: state.images.length }) : t('ocr.wontKeep'))}</p>
        <div class="mt-3 grid grid-cols-[1fr_2fr] gap-2"><button type="button" class="btn btn-secondary" data-v="">${esc(t('common.cancel'))}</button><button type="button" class="btn btn-primary" data-v="1">${esc(t('ocr.saveConfirm'))}</button></div>`,
      onMount(el, close) {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-v]');
          if (b) close(b.dataset.v === '1');
        });
      },
    });
    if (!ok) return;
    const updated = { ...target, format: state.format, [state.stage]: { ...target[state.stage], ...values } };
    // Only what was changed here is written; the rest stays as it was.
    const exp = { ...(target.experiments ?? {}) };
    for (const ex of expChanges) {
      if (state.exp[ex.id]) exp[ex.id] = state.exp[ex.id];
      else delete exp[ex.id];
    }
    updated.experiments = exp;
    for (const k of infoChanges) updated[k] = info[k];
    if (state.postId === 'new' && state.pendingQuotes.length) updated.adQuotes = [...(updated.adQuotes ?? []), ...state.pendingQuotes];
    updated.stageNotes = { ...(target.stageNotes ?? {}), [state.stage]: noteNow };
    if ($('#ocr-fix-title', root)?.checked && state.extras?.title) updated.title = state.extras.title;
    // An ad before the D+2 cut, results to come: a placeholder the order screenshot replaces later.
    if (state.stage === 'd2' && (state.adAsk === 'D' || state.adAsk === 'D+1') && !adInWindow(updated, 'd2').any) {
      updated.ads = [...(updated.ads ?? []), normalizeAd({ stage: state.adAsk, executed: true, pending: true })];
    }
    // Followers: what the box says (blank leaves the post's value as it was).
    if (fans != null) updated.followers = fans;
    if (state.extras) updated[`${state.stage}Meta`] = state.extras;
    // The publish time read from the screenshots fills a time the post does not have yet.
    if (!updated.time && state.extras?.publishedAt && state.extras.publishedAt.slice(0, 10) === updated.date) updated.time = state.extras.publishedAt.slice(11, 16);
    if (keep) {
      const records = [];
      for (const im of state.images) {
        const blob = im.file;
        if (!blob) continue;
        records.push({ id: uid(), postId: updated.id, stage: state.stage, name: im.file.name, blob, createdAt: Date.now(), text: im.text ?? '', extracted: im.result?.values ? Object.fromEntries(Object.entries(im.result.values).map(([k, v]) => [k, v.value ?? null])) : {} });
      }
      await putMany('shots', records.map(ownShot));
      updated.screenshots = [...(updated.screenshots ?? []), ...records.map((r) => r.id)];
    }
    if (state.postId === 'new' && state.quoteImages.length) {
      await putMany('shots', state.quoteImages.map(s => ({ ...s, postId: updated.id })));
    }
    await savePosts([updated]);
    toast(t('ocr.saved', { n: changes.length }));
    navigate(`/c/${encodeURIComponent(updated.id)}`);
  }

  root.addEventListener('change', (e) => {
    if (e.target.id === 'ocr-files') {
      addFiles(e.target.files);
      e.target.value = '';
    }
    if (e.target.id === 'ocr-post') {
      state.postId = e.target.value;
      state.followersDraft = undefined;
      state.adAsk = undefined;
      if (post()) state.format = noteFormat(post());
      drawFormat();
      state.pendingQuotes = []; state.quoteImages = [];
      loadNotes();
      drawNew();
      drawAdAsk();
      drawNotes();
      if (state.merged) drawResult();
    }
    const field = e.target.dataset?.info;
    if (field) {
      state.info[field] = field === 'sponsored' ? e.target.checked : e.target.value;
      if (field === 'contentType') {
        state.info.subTypes = state.info.subTypes.filter((x) => x !== e.target.value);
        drawInfo();
      }
      drawAdvice();
    }
    // A new post's time is used by the "posting time" check.
    if (['ocr-new-date', 'ocr-new-time'].includes(e.target.id)) { previewFollowers(); drawAdvice(); }
    if (e.target.id === 'ocr-keep') {
      keep = e.target.checked;
      try {
        localStorage.setItem(KEEP_KEY, keep ? '1' : '0');
      } catch {
        /* ignore */
      }
    }
  });
  let adviceTimer = 0;
  root.addEventListener('input', (e) => {
    if (e.target.id === 'ocr-followers') {
      state.followersDraft = e.target.value;
      previewFollowers();
      return;
    }
    if (e.target.id === 'ocr-xnote') {
      state.info.experimentNote = e.target.value;
      return;
    }
    if (e.target.id === 'ocr-note') {
      state.notes[state.stage] = e.target.value;
      clearTimeout(adviceTimer);
      adviceTimer = setTimeout(drawAdvice, 300);
      return;
    }
    const k = e.target.dataset?.val;
    if (!k) return;
    const v = parseInput(k, e.target.value);
    if (v === undefined) return;
    if (v === null) delete state.choice[k];
    else state.choice[k] = v;
    clearTimeout(adviceTimer);
    adviceTimer = setTimeout(drawAdvice, 300);
  });
  root.addEventListener('click', async (e) => {
    const ask = e.target.closest('[data-adask]');
    if (ask) {
      state.adAsk = ask.dataset.adask;
      root.querySelectorAll('[data-adask]').forEach((b) => {
        b.classList.toggle('is-active', b === ask);
        b.setAttribute('aria-checked', String(b === ask));
      });
      return;
    }
    const fb = e.target.closest('[data-fmt]');
    if (fb) {
      state.format = fb.dataset.fmt;
      return drawFormat();
    }
    const cover = e.target.closest('[data-cover-exp]');
    if (cover) {
      if (cover.dataset.opt) state.exp[cover.dataset.coverExp] = cover.dataset.opt;
      else delete state.exp[cover.dataset.coverExp];
      drawExp();
      return drawAdvice();
    }
    const pick = e.target.closest('[data-info-pick]');
    if (pick) {
      state.info = pickFormat(state.info, pick.dataset.infoPick, pick.dataset.v);
      drawInfo();
      return;
    }
    const sub = e.target.closest('[data-info-sub]')?.dataset.infoSub;
    if (sub) {
      const list = state.info.subTypes;
      state.info.subTypes = list.includes(sub) ? list.filter((x) => x !== sub) : [...list, sub];
      return drawInfo();
    }
    const st = e.target.closest('[data-stage]');
    if (st) {
      state.stage = st.dataset.stage;
      drawStage();
      if (state.merged) drawResult();
      return;
    }
    const cand = e.target.closest('[data-cand]');
    if (cand) {
      // Update only this row. Recreating the form would discard edits in
      // other fields, including channel values that are read only on save.
      const key = cand.dataset.cand;
      const value = Number(cand.dataset.v);
      state.choice[key] = value;
      const row = cand.closest('tr');
      const old = post()?.[state.stage]?.[key];
      const diff = old != null && Math.abs(value - old) > 1e-9;
      row.querySelector('[data-val]').value = toEditText(key, value);
      row.querySelectorAll('[data-cand]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.v) === value));
      row.classList.remove('cf-mid');
      row.classList.toggle('cf-bad', diff);
      row.lastElementChild.textContent = t(diff ? 'ocr.st.diff' : 'ocr.st.ok');
      // Also copy what was read (the text before the image number), so it can be pasted elsewhere.
      const text = (cand.firstChild?.textContent ?? '').trim();
      if (text) copyText(text).then((ok) => toast(ok ? t('ocr.candCopied', { v: text }) : t('ocr.candUsed', { v: text })));
      return drawAdvice();
    }
    if (e.target.closest('#ocr-use-profile')) {
      state.followersDraft = String(state.extras.followers);
      $('#ocr-followers', root).value = state.followersDraft;
      previewFollowers();
      $('#ocr-followers', root).focus();
      return;
    }
    const rm = e.target.closest('[data-rm-img]');
    if (rm) {
      state.images.splice(Number(rm.dataset.rmImg), 1);
      return drawThumbs();
    }
    const view = e.target.closest('[data-view-img]');
    if (view) return openSheet({ title: t('ocr.original'), body: `<img src="${state.images[Number(view.dataset.viewImg)].url}" class="photo-full" alt="" />` });
    if (e.target.closest('#ocr-run')) return run();
    if (e.target.closest('#ocr-save')) return save();
    if (e.target.closest('#ocr-text')) {
      return openSheet({ title: t('ocr.showText'), body: `<pre class="max-h-[60vh] overflow-auto whitespace-pre-wrap text-[12px]">${esc([...state.images.map((im, i) => `#${i + 1}\n${im.text ?? ''}`), ...(state.rereadLog?.length ? [`[second reading]\n${state.rereadLog.join('\n')}`] : [])].join('\n\n'))}</pre>` });
    }
    const viewShot = e.target.closest('[data-shot]');
    if (viewShot) {
      try {
        const s = (await listShots()).find(x => x.id === viewShot.dataset.shot);
        const url = URL.createObjectURL(await readShot(s));
        try { await openSheet({ title: s.name, body: `<img src="${url}" class="photo-full" alt="" />` }); }
        finally { URL.revokeObjectURL(url); }
      } catch { toast(t('ocr.shotError')); }
      return;
    }
    const delShot = e.target.closest('[data-del-shot]');
    if (delShot) {
      if (!(await confirmDialog({ title: t('ocr.delShot'), message: t('ocr.delShotBody'), confirmText: t('common.delete'), danger: true }))) return;
      const id = delShot.dataset.delShot;
      try {
        const deleted = await removeShot(id);
        const keepId = key => !deleted.has(key);
        const owners = (await listPosts()).filter(p => p.screenshots.some(k => deleted.has(k)) ||
          p.ads.some(a => a.screenshots.some(k => deleted.has(k))));
        if (owners.length) await savePosts(owners.map(p => ({ ...p, screenshots: p.screenshots.filter(keepId),
          ads: p.ads.map(a => ({ ...a, screenshots: a.screenshots.filter(keepId) })) })));
      } catch { toast(t('ocr.shotError')); return; }
      navigate(location.hash.slice(1), { replace: true });
    }
  });
  const archive = root.querySelector('[data-archive]');
  const drawArchive = async () => {
    const items = await listShots();
    archive.innerHTML = savedShotsHtml(items, posts, postId);
    const size = items.reduce((n, s) => n + (s.sizeBytes ?? s.blob?.size ?? 0), 0);
    root.querySelector('[data-shot-policy]').textContent = t('ocr.keepPolicy', { n: items.length, mb: (size / 1048576).toFixed(1) });
  };
  const stopShots = onShotsChange(drawArchive);
  void drawArchive();
  archive.addEventListener('toggle', (e) => {
    try {
      localStorage.setItem(SHOTS_OPEN_KEY, e.target.open ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, true);
  const drop = $('#ocr-drop', root);
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('is-dragging');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-dragging'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-dragging');
    addFiles(e.dataTransfer.files);
  });
  const onPaste = (e) => !quotePasteTarget(root) && e.clipboardData?.files?.length && addFiles(e.clipboardData.files);
  window.addEventListener('paste', onPaste);
  return { kind: 'xhs-ocr', destroy: () => { stopShots(); window.removeEventListener('paste', onPaste); } };
}

function savedShotsHtml(shots, posts, postId) {
  const linked = new Set(posts.find(p => p.id === postId)?.ads.flatMap(a => a.screenshots));
  const mine = postId ? shots.filter(s => s.postId === postId || linked.has(s.id)) : shots;
  if (!mine.length) return '';
  const title = (id) => posts.find((p) => p.id === id)?.title ?? '?';
  const kb = mine.reduce((sum, s) => sum + (s.sizeBytes ?? s.blob?.size ?? 0), 0) / 1024;
  // Folded unless the user left it open last time (remembered on this device).
  let open = false;
  try {
    open = localStorage.getItem(SHOTS_OPEN_KEY) === '1';
  } catch {
    /* ignore */
  }
  return `<details class="card fold mt-4" id="ocr-shots" ${open ? 'open' : ''}><summary class="fold-summary"><span class="min-w-0 flex-1"><span class="block text-[16px] font-semibold">${esc(t('ocr.saved.title'))}</span><span class="fold-preview">${esc(t('ocr.saved.summary', { n: mine.length, size: kb >= 1024 ? `${(kb / 1024).toFixed(1)}MB` : `${kb.toFixed(0)}KB` }))}</span></span>${icon('chevronDown', 'size-5 fold-chevron text-muted')}</summary>
    <ul class="fold-body flex flex-col gap-1.5 text-[13px]">${mine
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((s) => `<li class="flex items-center gap-2"><button type="button" class="link-btn" data-shot="${esc(s.id)}">${esc(s.name || s.id)}</button><span class="text-muted">${esc(title(s.postId))} · ${s.pointKey ? esc(s.stage + ' · ' + s.pointKey.split('/')[0].replace('T',' ')) : s.stage === 'd2' ? 'D+2' : s.stage === 'd1' ? 'D+1' : esc(s.stage)} · ${s.cloud ? 'Supabase' : esc(t('ocr.localShot'))} · ${((s.sizeBytes ?? s.blob?.size ?? 0) / 1024).toFixed(0)}KB</span><button type="button" class="link-btn text-danger ml-auto" data-del-shot="${esc(s.id)}">${esc(t('common.delete'))}</button></li>`)
      .join('')}</ul></details>`;
}
