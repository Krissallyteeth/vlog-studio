/*
 * Note format: video (영상) or 图文 (image post).
 *
 * The two formats are judged on different scales. The platform plays a 图文 like a slideshow (with
 * music), so it has a 5-second completion, watch time and completion of its own, but they do not
 * mean what a video's do, and its click and save habits differ too. So every video
 * analysis (fixed baseline, funnel, editing checks, learning …) uses video posts only (`isValid` in
 * stats.js), and an image post is compared only with my earlier image posts. The two formats meet
 * in one place: `formatCompare`, on the metrics both have — an observation, never a cause.
 *
 * Posts recorded before this field existed are videos (the app only handled videos then).
 */

export const FORMATS = ['video', 'image'];

export const noteFormat = (p) => (p?.format === 'image' ? 'image' : 'video');
export const isImage = (p) => noteFormat(p) === 'image';
export const isVideo = (p) => !isImage(p);
export const sameFormat = (posts, post) => posts.filter((p) => noteFormat(p) === noteFormat(post));

/**
 * Rows a 图文 shows only when they hold a value: not seen on a 图文 data screen so far (no video
 * length, so no watch ratio; 2-second exit not confirmed yet).
 */
export const IMAGE_IF_PRESENT = ['exit2s', 'duration', 'avgWatchRatio'];
export const hasMetric = (post, key) => isVideo(post) || !IMAGE_IF_PRESENT.includes(key) || [post?.d1, post?.d2].some((s) => s?.[key] != null);

/** A valid natural-reaction record of either format (stats.isValid is the video track). */
export const isValidRecord = (p) => p?.validity === '유효';
// Experiment items a 图文 does not have: the default "인트로" and any item measured only on video
// metrics (2-second exit, completion, watch ratio, length).
const VIDEO_ONLY_METRICS = ['exit2s', 'completion', 'avgWatchRatio', 'duration'];
export const videoOnlyExp = (ex) => ex?.id === 'intro' || (!!ex?.metrics?.length && ex.metrics.every((m) => VIDEO_ONLY_METRICS.includes(m)));
/** The experiment items that apply to a post of this format. */
export const expsFor = (experiments, image) => (experiments ?? []).filter((ex) => !image || !videoOnlyExp(ex));

/** Comparison rules shared with the rest of the app: both sides 2+, under 3 "for reference". */
export const MIN_COMPARE = 2;
export const RELIABLE = 3;

/**
 * Does what was read fit the chosen format? A video's overview shows 2秒退出率 next to 5秒完播率;
 * no 图文 screen has it. So 2秒退出率 read → looks like a video; 5秒完播率 read without
 * 2秒退出率 → maybe a 图文. Only a hint shown to the user, never applied by itself.
 */
export function formatHint(merged, format) {
  const read = (k) => merged?.[k] != null;
  if (format === 'image' && read('exit2s')) return 'looksVideo';
  if (format !== 'image' && read('retain5s') && !read('exit2s')) return 'maybeImage';
  return null;
}
