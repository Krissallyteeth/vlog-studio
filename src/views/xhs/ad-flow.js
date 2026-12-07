import { t } from '../../i18n/index.js';
import { esc } from '../../ui/dom.js';
import { fmt, yuan } from '../../xhs/format.js';
import { emph } from './insight-text.js';

/*
 * A post's ad story (src/xhs/ad-advice.js): D+1 advice → D+2 advice → what was done → how it went.
 */

const VERDICT = { go: 'cf-good', hold: 'cf-mid', skip: 'cf-bad', unknown: 'bg-surface-2' };

export function reasonText(r) {
  const v = { ...r.vars };
  if (r.key === 'ctrWeak') {
    v.v = fmt('ctr', v.v);
    v.base = fmt('ctr', v.base);
  }
  if (r.key === 'expect') {
    v.cost = yuan(v.cost);
    v.all = v.all == null ? '–' : yuan(v.all);
  }
  return t(`adv.r.${r.key}`, v);
}

export const verdictBadge = (a) => (a ? `<span class="badge ${VERDICT[a.verdict]}">${esc(t(`adv.v.${a.verdict}`))}</span>` : `<span class="badge bg-surface-2">${esc(t('adv.noData'))}</span>`);

function step(label, a) {
  return `<li class="rounded-[10px] bg-surface-2 p-2"><div class="flex flex-wrap items-center gap-2 text-[13px]"><b>${esc(label)}</b>${verdictBadge(a)}${a?.decideOn ? `<span class="text-[12px] text-muted">${esc(a.decideOn)}</span>` : ''}</div>${a?.reasons?.length ? `<ul class="mt-1 list-disc pl-5 text-[12px]">${a.reasons.map((r) => `<li>${emph(reasonText(r))}</li>`).join('')}</ul>` : ''}</li>`;
}

/** "추가 광고" — run another follower ad on this post, and for how much. */
function followUpHtml(f) {
  if (!f) return '';
  const tone = { more: 'cf-good', stop: 'cf-bad', wait: 'cf-mid', late: 'bg-surface-2', unknown: 'bg-surface-2' }[f.verdict];
  const v = { ...f, cost: yuan(f.cost), usual: yuan(f.usual), expect: yuan(f.expect), amount: yuan(f.amount), credit: yuan(f.credit), lo: f.range?.[0], hi: f.range?.[1] };
  const lines = [];
  if (f.verdict === 'more') {
    lines.push(t('adv.fu.moreWhy', v));
    if (f.ratio != null) lines.push(t('adv.fu.ratio', v));
    lines.push(t('adv.fu.expect', v));
    if (f.credit) lines.push(t('adv.fu.credit', v));
    lines.push(t('adv.fu.stopLine', v));
  } else if (f.verdict === 'stop') lines.push(t(f.reason === 'zero' ? 'adv.fu.zero' : 'adv.fu.stopWhy', v));
  else lines.push(t(`adv.fu.${f.verdict}`, v));
  const head = f.verdict === 'more' ? t('adv.fu.more', v) : t(`adv.fu.h.${f.verdict}`);
  return `<li class="rounded-[10px] p-2 text-[13px] ${tone}"><b>${esc(t('adv.fu.title'))}</b> <span class="text-[15px] font-bold">${emph(head)}</span>
    <ul class="mt-1 list-disc pl-5 text-[12px]">${lines.map((x) => `<li>${emph(x)}</li>`).join('')}</ul></li>`;
}

/** The final word, said plainly: cheaper / about the same / dearer than my usual follower price. */
function finalText(tl) {
  const per = tl.ad?.perFollow;
  const usual = tl.ad?.usual;
  if (tl.final.outcome === 'zero') return { text: t('adv.fin.zero'), tone: 'cf-bad' };
  if (per == null || usual == null || !usual) return null;
  const rel = per / usual - 1;
  const key = rel <= -0.1 ? 'good' : rel >= 0.1 ? 'bad' : 'same';
  return { text: t(`adv.fin.${key}`, { per: yuan(per), usual: yuan(usual), pct: Math.round(Math.abs(rel) * 100) }), tone: { good: 'cf-good', bad: 'cf-bad', same: 'cf-mid' }[key] };
}

/** The flow for one post: two advice steps, the decision taken, the final word, the next ad. */
export function adFlowHtml(tl) {
  const done = tl.ad
    ? t('adv.did', { stage: tl.ad.stage || '?', spend: yuan(tl.ad.spend) || '–', per: tl.ad.perFollow == null ? '–' : yuan(tl.ad.perFollow), usual: tl.ad.usual == null ? '–' : yuan(tl.ad.usual) })
    : t(tl.final.key === 'notRun' ? 'adv.didNot' : 'adv.notYet');
  const finalKey = `adv.f.${tl.final.key}${tl.ad ? `.${tl.final.outcome}` : tl.final.key === 'notRun' && tl.d2?.verdict === 'go' ? '.missed' : ''}`;
  const plain = tl.ad ? finalText(tl) : null;
  const tone = plain?.tone ?? (tl.final.outcome === 'good' ? 'cf-good' : tl.final.outcome === 'bad' ? 'cf-bad' : 'bg-surface-2');
  // An ad before the D+2 cut: no natural-reach judgement, the follow-up below answers instead.
  const d2 = tl.followUp && tl.d2?.verdict === 'unknown' && tl.d2.reasons?.[0]?.key === 'mixedData' ? { ...tl.d2, reasons: [{ key: 'adRan', vars: {} }] } : tl.d2;
  return `<div class="mt-2 rounded-[12px] border border-line p-3"><h3 class="text-[14px] font-semibold">${esc(t('adv.title'))}</h3>
    <ol class="mt-2 flex flex-col gap-1.5">${step(t('adv.d1'), tl.d1)}${step(t('adv.d2'), d2)}
      <li class="rounded-[10px] bg-surface-2 p-2 text-[13px]"><b>${esc(t('adv.decision'))}</b> ${emph(done)}</li>
      <li class="rounded-[10px] p-2 text-[13px] ${tone}"><b>${esc(t('adv.final'))}</b> <span class="font-semibold">${emph(plain?.text ?? t(finalKey))}</span></li>
      ${followUpHtml(tl.followUp)}</ol>
    <p class="mt-1 text-[12px] text-muted">${esc(t('adv.note'))}${tl.d1?.weighted || tl.d2?.weighted ? ` ${esc(t('adv.learned'))}` : ''}</p></div>`;
}
