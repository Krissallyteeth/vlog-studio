import { natural } from './review.js';
import { METRIC } from './metrics.js';
import { expsFor, FORMATS, noteFormat, videoOnlyExp } from './note-format.js';
import { median, stage } from './stats.js';

export const notesOf = p => [p.experimentNote, p.improvementNote, p.nextExperimentNote, p.stageNotes?.d1, p.stageNotes?.d2].map(v => v ?? '');
export const hasMemo = p => notesOf(p).some(v => v.trim());
export const hasStage = p => notesOf(p).slice(3).some(v => v.trim());
export function noteMatches(p, { q = '', format, type, region, tab, showEmpty } = {}) {
  if (format && format !== noteFormat(p) || type && type !== p.contentType || region && region !== p.shootRegion) return false;
  if (tab === 'next' && !p.nextExperimentNote?.trim()) return false;
  if (tab === 'pins' && !p.planningPin || tab === 'stage' && !hasStage(p) || tab === 'improve' && !p.improvementNote?.trim()) return false;
  if (!showEmpty && !q.trim() && !p.planningPin && !hasMemo(p)) return false;
  return [p.title, p.contentType, ...notesOf(p), ...Object.values(p.experiments ?? {})].join(' ').toLowerCase().includes(q.trim().toLowerCase());
}

// Use the weakest sample size. A large group cannot compensate for a rare alternative.
// The original rule is to retest. Conflicting targets never produce a winning option.
export const EXP_MIN = 3;
export function learnExperiments(posts, experiments = []) {
  const results = [];
  for (const format of FORMATS) {
    const same = posts.filter(p => noteFormat(p) === format);
    if (!same.length) continue;
    const rows = same.filter(natural).map(p => ({ p, values: stage(p) }));
    for (const ex of expsFor(experiments, format === 'image')) {
      const targets = [];
      for (const key of new Set(ex.metrics)) {
        const metric = METRIC[key];
        if (!metric?.dir || format === 'image' && videoOnlyExp({ metrics: [key] })) continue;
        const groups = [...new Set(ex.options)].map(option => {
          const matched = rows.filter(r => r.p.experiments?.[ex.id] === option && Number.isFinite(r.values[key]));
          return { option, n: matched.length, median: median(matched.map(r => r.values[key])), posts: matched.map(r => r.p) };
        });
        if (groups.length < 2) continue;
        const min = Math.min(...groups.map(g => g.n));
        const target = { format, id: ex.id, name: ex.name, key, groups, min, pick: '', score: 0 };
        if (min >= EXP_MIN) {
          const [a,b] = [...groups].sort((x,y) => metric.dir * (y.median - x.median));
          const scale = Math.max(Math.abs(a.median), Math.abs(b.median));
          target.score = scale ? Math.abs(a.median - b.median) / scale * min / (min + EXP_MIN) : 0;
          if (target.score > (metric.band ?? 0.1)) target.pick = a.option;
        }
        targets.push(target);
      }
      if (new Set(targets.map(r => r.pick).filter(Boolean)).size > 1) {
        for (const r of targets) { r.pick = ''; r.conflict = true; }
      }
      results.push(...targets);
    }
  }
  // Progress towards the first comparable pair, capped per option.
  const n = Math.max(0, ...results.map(r => r.groups.map(g => Math.min(g.n, EXP_MIN))
    .sort((a,b) => a-b).slice(0,2).reduce((sum,v) => sum + v, 0)));
  const picks = results.filter(r => r.pick).sort((a,b) => b.score - a.score);
  return { area: 'experiments', n, need: EXP_MIN * 2, results, picks, status: picks.length ? 'active' : n >= EXP_MIN * 2 ? 'steady' : 'learning' };
}
