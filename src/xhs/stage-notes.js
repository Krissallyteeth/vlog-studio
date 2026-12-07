import { adInWindow } from './ad-report.js';
import { isValid, median, ordered, stage } from './stats.js';
import { isImage, isValidRecord } from './note-format.js';
import { METRIC } from './metrics.js';

/*
 * What the user noted when uploading a D+1 / D+2 screenshot ("특이사항"), read with fixed keyword
 * rules (no AI), and turned into suggestions grounded in the user's own records:
 *  - the cover choice (experiment items about the cover) against posts with the same / another choice,
 *  - topics found in the note (cover or title changed midway, an ad, a sponsor, a platform limit,
 *    posting time, a repost, an editing change, comments, outside sharing) with the matching check.
 * Everything is an observation; nothing is changed automatically.
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MIN = 2; // a comparison needs at least two posts on a side
const SOLID = 3; // fewer than three: "참고"

/** Keyword rules (Korean, Chinese, English). Order = order shown. */
export const NOTE_TOPICS = [
  ['coverChange', /(표지|썸네일|커버)\s*\S{0,6}\s*(바꿈|바꿨|바꾸|교체|수정|변경)|换了?封面|改了?封面|封面\S{0,4}(换|改)|chang\w*\s+(the\s+)?(cover|thumbnail)|(cover|thumbnail)\s+chang/i],
  ['titleChange', /제목\s*\S{0,6}\s*(바꿈|바꿨|바꾸|교체|수정|변경)|改了?标题|标题\S{0,4}(换|改)|chang\w*\s+(the\s+)?title|title\s+chang/i],
  ['restricted', /限流|违规|审核|下架|屏蔽|封号|封禁|제한|저품질|심사|경고|신고|정지|섀도우|shadow\s*ban|restrict|flagged|suspend/i],
  ['repost', /재업|다시\s*올|삭제\s*후|지우고|重新发|重发|删了|删除后|repost|re-?upload|deleted/i],
  ['sponsor', /협찬|광고주|브랜드|제공받|合作|品牌|恰饭|商单|sponsor|brand\s+deal/i],
  ['ad', /광고(?!주)|薯条|投流|推广|부스팅|boost|\bads?\b/i],
  ['timing', /(게시|올린|업로드|발행)\s*(시간|시각)|시간대|늦게|일찍|예약|새벽|发布时间|发的时间|时间段|晚发|早发|定时|posted\s+(late|early)|post(ing)?\s+time|timing|schedul/i],
  ['editing', /인트로|나레이션|내레이션|자막|bgm|음악|노래|편집|컷|开头|配乐|音乐|字幕|剪辑|旁白|intro|narrat|music|subtitle|edit/i],
  ['comments', /댓글|악플|논란|비판|评论|争议|骂|弹幕|comment|controvers/i],
  ['outside', /공유|단톡|지인|친구|외부|分享|转发|朋友|share|shared/i],
  // Where the views came from ("视频推荐이 없었다", "首页推荐 위주").
  ['channel', /视频推荐|首页推荐|推荐流|渠道|유입|추천\s*(탭|피드|유입)|traffic\s+source|recommend(ed|ation)?\s+feed/i],
  ['external', /명절|연휴|휴일|공휴일|주말|이슈|뉴스|节日|假期|放假|周末|热点|holiday|weekend|news/i],
];

/** Topic keys found in a note, in the rules' order. */
export function readNote(text) {
  const s = typeof text === 'string' ? text : '';
  if (!s.trim()) return [];
  return NOTE_TOPICS.filter(([, re]) => re.test(s)).map(([k]) => k);
}

/** Experiment items about the cover: those expected to move the cover click rate, or named so. */
export function coverItems(experiments) {
  return (experiments ?? []).filter((ex) => ex.metrics?.includes('ctr') || /썸네일|표지|커버|封面|cover|thumbnail/i.test(ex.name ?? ''));
}

const hm = (v) => (/^\d{2}:\d{2}/.test(v ?? '') ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)) : null);
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** The most common posting time (ties: the earliest), as minutes. */
function usualMinutes(posts) {
  const count = new Map();
  for (const p of posts) {
    const m = hm(p.time);
    if (m != null) count.set(m, (count.get(m) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}
/** Hours between publishing and the data cut of a stage, when both are known. */
export function hoursLive(post, which) {
  const meta = post?.[`${which}Meta`];
  const pub = meta?.publishedAt || (post?.date && post?.time ? `${post.date}T${post.time}` : '');
  const cut = meta?.snapshotAt;
  if (!pub || !cut) return null;
  const h = (Date.parse(`${cut.slice(0, 16)}:00Z`) - Date.parse(`${pub.slice(0, 16)}:00Z`)) / 3600000;
  return isNum(h) && h > 0 ? h : null;
}

/**
 * Suggestions for one post at one stage (d1 / d2), from its cover choices and its note.
 * Returns { topics, items: [{ key, tone: good|warn|info, ref?, vars }] }.
 */
export function noteAdvice(post, which, posts, { experiments = [] } = {}) {
  const items = [];
  if (!post) return { topics: [], items };
  const note = post.stageNotes?.[which] ?? '';
  const topics = readNote(note);
  const own = stage(post, which);
  // Comparison posts: other valid posts with no ad before this stage's cut.
  const peers = ordered(posts).filter((p) => p.id !== post.id && isValid(p) && !adInWindow(p, which).any);
  const med = (k, list = peers) => {
    const v = list.map((p) => stage(p, which)[k]).filter(isNum);
    return { n: v.length, med: v.length ? median(v) : null };
  };
  const mixed = !isValid(post) || adInWindow(post, which).any;
  const push = (key, tone, vars = {}, ref = false) => items.push({ key, tone, vars, ref });

  // 1. The cover choice against posts with the same and the other choices.
  const covers = coverItems(experiments);
  for (const ex of covers) {
    const opt = post.experiments?.[ex.id];
    if (!opt) continue;
    const ctr = own.ctr;
    const same = med('ctr', peers.filter((p) => p.experiments?.[ex.id] === opt));
    const others = ex.options.filter((o) => o !== opt).map((o) => ({ opt: o, ...med('ctr', peers.filter((p) => p.experiments?.[ex.id] === o)) })).filter((g) => g.n >= MIN);
    const best = others.sort((a, b) => b.med - a.med)[0];
    const base = { name: ex.name, opt, ctr, n: same.n, same: same.med };
    if (!isNum(ctr)) {
      push('coverNoCtr', 'info', base);
      continue;
    }
    if (same.n < MIN) push('coverFew', 'info', { ...base, need: MIN });
    else if (ctr < same.med * 0.9) push('coverBelowSame', 'warn', base, same.n < SOLID || mixed);
    else if (ctr > same.med * 1.1) push('coverAboveSame', 'good', base, same.n < SOLID || mixed);
    else push('coverLikeSame', 'info', base, same.n < SOLID || mixed);
    // Another choice did clearly better on my other posts (both sides with enough posts).
    if (best && same.n >= MIN && best.med > same.med * 1.1) push('coverTryOther', 'info', { name: ex.name, opt, other: best.opt, otherMed: best.med, otherN: best.n, same: same.med, n: same.n }, Math.min(best.n, same.n) < SOLID);
  }
  if (covers.length && !covers.some((ex) => post.experiments?.[ex.id])) push('coverUnset', 'info', { names: covers.map((ex) => ex.name).join(', ') });

  // 2. What the note says.
  const ad = adInWindow(post, which).any;
  for (const k of topics) {
    if (k === 'coverChange') push('coverChange', 'warn', { ctr: own.ctr });
    else if (k === 'titleChange') push('titleChange', 'warn', { ctr: own.ctr });
    else if (k === 'restricted') push(post.validity === '유효' ? 'restrictedValid' : 'restrictedOut', post.validity === '유효' ? 'warn' : 'info', { validity: post.validity });
    else if (k === 'repost') push(post.validity === '유효' ? 'repostValid' : 'repostOut', post.validity === '유효' ? 'warn' : 'info', { validity: post.validity });
    else if (k === 'sponsor') push(post.sponsored ? 'sponsorSet' : 'sponsorUnset', post.sponsored ? 'info' : 'warn');
    else if (k === 'ad') push(ad ? 'adKnown' : 'adMissing', ad ? 'info' : 'warn', { stage: which === 'd2' ? 'D+2' : 'D+1' });
    else if (k === 'timing') {
      const usual = usualMinutes(posts.filter((p) => p.id !== post.id));
      const mine = hm(post.time);
      const h = hoursLive(post, which);
      const hs = peers.map((p) => hoursLive(p, which)).filter(isNum);
      const vars = { time: post.time || '–', usual: usual == null ? '–' : clock(usual), hours: h == null ? null : Math.round(h), usualHours: hs.length >= MIN ? Math.round(median(hs)) : null };
      if (mine == null || usual == null) push('timingUnknown', 'info', vars);
      else if (Math.abs(mine - usual) >= 90) push('timingOff', 'warn', { ...vars, diff: Math.round((Math.abs(mine - usual) / 60) * 10) / 10 });
      else push('timingUsual', 'info', vars);
    } else if (k === 'editing') {
      const r = med('retain5s');
      const e = med('exit2s');
      push('editing', 'info', { retain: own.retain5s, retainMed: r.n >= MIN ? r.med : null, exit: own.exit2s, exitMed: e.n >= MIN ? e.med : null });
    } else if (k === 'comments') {
      const c = med('comments');
      const r = med('interactionRate');
      push('comments', 'info', { comments: own.comments, commentsMed: c.n >= MIN ? c.med : null, rate: own.interactionRate, rateMed: r.n >= MIN ? r.med : null }, mixed);
    } else if (k === 'outside') {
      const s = med('shares');
      push('outside', 'info', { shares: own.shares, sharesMed: s.n >= MIN ? s.med : null });
    } else if (k === 'external') push('external', 'info');
  }
  if (note.trim() && !topics.length) push('noTopic', 'info');
  return { topics, items };
}

/*
 * 특이사항 기억: every note is kept with its post, so a topic written now is looked up in the notes
 * of my other posts (either stage, same format). Their numbers at this stage are put against the
 * posts that never noted it: valid records without an ad before the cut only. An observation —
 * posts that share a note differ in many other ways too.
 */
const MEMORY_METRIC = { coverChange: 'ctr', titleChange: 'ctr', editing: 'retain5s', comments: 'comments', outside: 'shares' };
const NO_MEMORY = ['ad', 'sponsor']; // recorded as ads / the sponsored mark, compared there
const CLEAR = 0.1;
const SHOW = 3; // earlier notes listed per topic

export function noteMemory(post, which, posts) {
  if (!post) return [];
  const topics = readNote(post.stageNotes?.[which] ?? '').filter((k) => !NO_MEMORY.includes(k));
  if (!topics.length) return [];
  const others = ordered(posts).filter((p) => p.id !== post.id && isImage(p) === isImage(post));
  const noted = (p, k) => ['d1', 'd2'].some((w) => readNote(p.stageNotes?.[w] ?? '').includes(k));
  const usable = (p) => isValidRecord(p) && !adInWindow(p, which).any;
  return topics.map((topic) => {
    const metric = MEMORY_METRIC[topic] ?? 'views';
    const withTopic = others.filter((p) => noted(p, topic));
    const side = (list) => {
      const v = list.filter(usable).map((p) => stage(p, which)[metric]).filter(isNum);
      return { n: v.length, med: v.length ? median(v) : null };
    };
    const w = side(withTopic);
    const o = side(others.filter((p) => !noted(p, topic)));
    const ready = w.n >= MIN && o.n >= MIN && o.med > 0;
    const rel = ready ? ((w.med - o.med) / o.med) * (METRIC[metric]?.dir ?? 1) : null;
    const key = !withTopic.length ? 'first' : !ready ? 'few' : rel >= CLEAR ? 'better' : rel <= -CLEAR ? 'worse' : 'same';
    const notes = withTopic
      .slice(-SHOW)
      .reverse()
      .map((p) => {
        const st = ['d1', 'd2'].find((x) => readNote(p.stageNotes?.[x] ?? '').includes(topic));
        return { id: p.id, title: p.title, date: p.date, stage: st, text: p.stageNotes[st] };
      });
    return { topic, metric, key, value: stage(post, which)[metric] ?? null, count: withTopic.length, with: w, without: o, pct: isNum(rel) ? Math.round(Math.abs(rel) * 100) : null, ref: ready && Math.min(w.n, o.n) < SOLID, notes };
  });
}
