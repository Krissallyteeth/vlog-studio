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

export function adFlowHtml(tl) {
  return `<details class="mt-3 text-[13px]"><summary class="cursor-pointer font-semibold">${esc(t("coach.history"))}</summary><p>${esc(t('coach.historyHint'))}</p>
    <ol class="mt-2 grid gap-2">${step(t("adv.d1"),tl.d1)}${step(t("adv.d2"),tl.d2)}</ol><p class="mt-2 text-muted">${esc(t("adv.note"))}</p></details>`;
}
