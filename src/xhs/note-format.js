/*
 * Note format: video (영상) or 图文 (image post).
 *
 * The two formats are judged on different scales: an image post has no 2-second exit, 5-second
 * completion or watch time, and its click and save habits differ from a video's. So every video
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

/** Metrics that only a video has; an image post leaves them blank (not 0). */
export const VIDEO_ONLY = ['exit2s', 'retain5s', 'danmaku', 'duration', 'avgWatch', 'avgWatchRatio', 'plays60s', 'completion'];
export const hasMetric = (post, key) => isVideo(post) || !VIDEO_ONLY.includes(key);

/** A valid natural-reaction record of either format (stats.isValid is the video track). */
export const isValidRecord = (p) => p?.validity === '유효';

/** Comparison rules shared with the rest of the app: both sides 2+, under 3 "for reference". */
export const MIN_COMPARE = 2;
export const RELIABLE = 3;
