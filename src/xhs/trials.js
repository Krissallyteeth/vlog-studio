import { natural, editKey } from './review.js';
import { postFunnel, funnelValues, STEPS } from './funnel.js';
import { adInWindow } from './ad-report.js';
import { METRIC } from './metrics.js';
import { ordered, isValid } from './stats.js';
import { isImage, isValidRecord } from './note-format.js';

/** A suggestion is for the video track unless it was made from a 图文 (then it is for the next 图文). */
export const trialFormat = (trial) => (trial?.format === 'image' ? 'image' : 'video');
const fits = (format, p) => isImage(p) === (format === 'image') && (format === 'image' ? isValidRecord(p) : isValid(p));

// Freeze the evidence shown to the creator. Later edits to the baseline must not rewrite it.
// 'video': the latest valid video against my fixed baseline. 'image': the latest valid 图文 against
// my earlier 图文 (no baseline needed; nothing until there are enough to compare).
export function nextTrial(posts, baseline, model, format = 'video') {
  const image = format === 'image';
  const source = ordered(posts).reverse().find((p) => {
    if (!p.date || !natural(p) || !fits(format, p) || adInWindow(p, 'd1').any) return false;
    const values = funnelValues(p);
    return STEPS.some((step) => step.metrics.some((key) => Number.isFinite(values[key])));
  });
  if (!source || (!image && !baseline)) return null;
  const funnel = postFunnel(source, posts, baseline, 'd1', model);
  const check = funnel.checks.find((c) => c.metrics?.length);
  if (!check) return null;
  const metric = check.metrics[0];
  return {
    sourceId: source.id, sourceTitle: source.title, sourceDate: source.date, sourceTime: source.time,
    contentType: source.contentType, step: check.step, action: check.actions.at(-1), instruction: editKey(source, check.step, metric.key), metric: metric.key,
    before: metric.value, reference: metric.base, version: image ? null : baseline.version,
    ...(image ? { format: 'image' } : {}),
    projectId: '', targetId: '', status: 'planned',
  };
}

export function laterPost(trial, post) {
  if (!post || post.id === trial.sourceId || isImage(post) !== (trialFormat(trial) === 'image') || !post.date || (trial.plannedDate && post.date < trial.plannedDate)) return false;
  return post.date > trial.sourceDate || (post.date === trial.sourceDate && !!trial.sourceTime && post.time > trial.sourceTime);
}

export function trialResult(trial, post) {
  if (trial.status !== 'applied' || !post || post.id !== trial.targetId || !laterPost(trial, post)) return { status: 'waiting' };
  if (!natural(post) || !fits(trialFormat(trial), post) || adInWindow(post, 'd1').any ||
      (trial.contentType && post.contentType && trial.contentType !== post.contentType)) return { status: 'excluded' };
  const value = funnelValues(post)[trial.metric];
  if (!Number.isFinite(value) || !Number.isFinite(trial.before)) return { status: 'waiting' };
  const delta = (value - trial.before) * (METRIC[trial.metric]?.dir ?? 1);
  return { status: 'measured', value, improved: delta > 0 };
}
