import { orderFacts } from './decisions.js';
import { growthRow } from './growth.js';
import { isImage } from './note-format.js';
import { natural, slowKorean } from './review.js';
import { median } from './stats.js';

const num = Number.isFinite;
export const recordKey = (post,d) => [post.id,d.goal,d.d,d.performance.length].join(':');

// Freeze only on a creator's explicit action. Never backfill decisions for past purchases.
export function snapshot(post,d,at=Date.now()) {
  const now = new Date(+at+28800000).toISOString().slice(0,16);
  return { key:recordKey(post,d), postId:post.id, at:now, goal:d.goal, action:d.action, reason:d.reason,
    stage:d.d, amount:d.amount, ceiling:d.ceiling, usual:d.usual, range:d.range ?? null, n:d.n,
    views:post[d.d]?.views ?? null, ctr:post[d.d]?.ctr ?? null, orderIds:d.performance.map((p) => p.id) };
}

// Most recent recommendation before each order wins. A non-purchase has no measurable counterfactual.
export function matchResults(posts,logs) {
  const orders = orderFacts(posts);
  const taken = new Set();
  return [...logs].sort((a,b) => b.at.localeCompare(a.at)).map((log) => {
    const o = orders.find((o) => o.links.some((l) => l.post.id === log.postId) &&
      !log.orderIds.includes(o.ad.id) && o.ad.start?.length >= 16 && o.ad.start.slice(0,16) >= log.at);
    const row = { log, matched:false, evaluated:false };
    if (!o || taken.has(o.key)) return row;
    taken.add(o.key);
    if (o.multi || o.g !== log.goal) return row;
    row.matched = true;
    if (!o.usable || !(log.ceiling > 0)) return row;
    const recommended = log.amount > 0;
    const efficient = o.result > 0 && o.cost <= log.ceiling;
    const sameAmount = recommended && Math.abs(o.spend-log.amount) < .005;
    return { ...row, evaluated:true, efficient, recommended, sameAmount, cost:o.cost, result:o.result, spend:o.spend,
      inRange:sameAmount && log.range ? o.result >= log.range[0] && o.result <= log.range[1] : null };
  });
}

export function outcomeStats(rows) {
  const judged = rows.filter((r) => r.evaluated);
  const stats = (xs) => ({ n:xs.length, good:xs.filter((r) => r.efficient).length });
  const ranges = judged.filter((r) => r.inRange != null);
  return { total:rows.length, skipped:rows.length-judged.length,
    followed:stats(judged.filter((r) => r.recommended)), against:stats(judged.filter((r) => !r.recommended)),
    predicted:{n:ranges.length, good:ranges.filter((r) => r.inRange).length} };
}

function buckets(items, label) {
  const map = new Map();
  for (const x of items) {
    const k = label(x);
    if (!k) continue;
    if (!map.has(k)) map.set(k,[]);
    map.get(k).push(x);
  }
  return [...map];
}

export function patterns(posts) {
  const clean = posts.filter((p) => natural(p) && !isImage(p) && num(p.d1?.views));
  const pair = clean.map(growthRow).filter((r) => r.group === 'organic' && num(r.delta.growth));
  const base = median(pair.map((r) => r.a.views));
  const pace = median(pair.map((r) => r.delta.growth));
  const low = pair.filter((r) => r.a.views < base);
  const recovered = low.filter((r) => r.delta.growth >= pace);
  const types = buckets(clean,(p) => slowKorean(p) ? 'Slow Korean' : p.contentType).map(([name,list]) => {
    const rate = (k) => {
      const rates = list.filter((p) => p.d1.views>0 && num(p.d1[k])).map((p) => p.d1[k]/p.d1.views);
      return rates.length >= 2 ? median(rates) : null;
    };
    return {name,n:list.length,views:list.length>=2 ? median(list.map((p)=>p.d1.views)) : null,save:rate('favorites'),follow:rate('newFollowers')};
  }).sort((a,b)=>(b.views??-1)-(a.views??-1));
  const days = buckets(clean.filter((p)=>p.contentType), (p) => (slowKorean(p) ? 'Slow Korean' : p.contentType)+' · '+(p.shootRegion || '–'))
    .map(([name,list])=>({name,groups:buckets(list,(p)=>String(new Date(p.date+'T12:00Z').getUTCDay()))
      .filter(([,ps])=>ps.length>=2).map(([day,ps])=>({day,n:ps.length,views:median(ps.map((p)=>p.d1.views))}))}))
    .filter((x)=>x.groups.length>=2);
  const orders = orderFacts(posts).filter((o)=>o.usable && !isImage(o.links[0].post));
  const prices = buckets(orders,(o)=>o.g+'-'+o.spend).filter(([,xs])=>xs.length>=2).map(([,xs])=>{
    const results = xs.reduce((n,o)=>n+o.result,0);
    return { goal:xs[0].g,spend:xs[0].spend,n:xs.length,cost:results>0 ? xs[0].spend*xs.length/results : null };
  });
  const repeats = ['follow','likeFav'].map((goal)=>{
    const series=buckets(orders.filter((o)=>o.g===goal),(o)=>o.links[0].post.id).map(([,xs])=>xs).filter(([a,b])=>a?.cost>0 && b?.cost>0);
    return {goal,n:series.length,ratio:series.length>=2 ? median(series.map(([a,b])=>b.cost/a.cost-1)) : null};
  });
  return { types, days, prices, repeats, low:low.length, recovered:recovered.length, pace, base };
}
