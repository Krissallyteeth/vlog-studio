/**
 * The platform's peer comparison, checked: a rate read without its "%" ("21" for 21%) is put back to
 * a share; a value far from what this post itself measured (over 3× apart) is a misread and dropped;
 * a median and rank that contradict each other (far above the median but beating under half, or
 * the reverse) are left blank rather than shown wrong. `own`: the post's numbers at that stage.
 */
const PEER_PCT = ['ctr', 'retain5s', 'interactionRate'];
export function cleanPeer(peer = {}, own = {}) {
  const out = {};
  for (const [k, raw] of Object.entries(peer ?? {})) {
    if (!raw) continue;
    const share = (v) => (typeof v === 'number' && Number.isFinite(v) ? (v > 1 ? Number((v / 100).toPrecision(10)) : v) : null);
    const value = PEER_PCT.includes(k) ? share(raw.value) : raw.value ?? null;
    let median = PEER_PCT.includes(k) ? share(raw.median) : raw.median ?? null;
    let beat = share(raw.beat);
    const mine = own?.[k];
    if (value == null || (typeof mine === 'number' && mine > 0 && (value / mine > 3 || mine / value > 3))) continue;
    if (median != null && beat != null && ((value > median * 1.5 && beat < 0.5) || (value < median / 1.5 && beat > 0.5))) {
      median = null;
      beat = null;
    }
    out[k] = { value, median, beat };
  }
  return out;
}
