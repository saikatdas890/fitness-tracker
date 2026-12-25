/* What the log says, in numbers and plain sentences. Pure functions, so tests can run them without a screen.

   A logged day is { d: 'YYYY-MM-DD', sum: [21 values], meals: [{ slot, items }] }. Days without a log are never passed in as zeros.
   Sentences state facts. They do not advise, judge or praise, and eating less is never the point of one. */
import { MIC, SLOTS, at, zero, sumItems } from './nutrition.js';
import { day, nice, gapDays, fmt, plural } from './util.js';

/* ---------- averages ---------- */
/* the days an average is made of: today is still in progress, so it only counts when there is nothing else */
export const counted = (days, now) => { const past = days.filter(x => x.d !== now); return past.length ? past : days; };
export const mean = days => days.length ? days.reduce((a, x) => a.map((v, i) => v + x.sum[i] / days.length), zero()) : null;
/* the same for any single number a day. valueOf(d) gives null when there is none. Returns { v, n, soFar: only today counted } */
export function average(dates, valueOf, now) {
  const use = counted(dates.map(d => ({ d, v: valueOf(d) })).filter(x => x.v != null), now);
  return { v: use.length ? use.reduce((a, x) => a + x.v, 0) / use.length : null, n: use.length, soFar: use.length === 1 && use[0].d === now };
}

/* ---------- what a chart draws ---------- */
/* one entry per bar: a day, or a week's daily average once there are too many days to tell apart.
   v is null for a gap. off marks a bar the average leaves out, because the day isn't over */
export function bars(dates, valueOf, now) {
  if (dates.length <= 45) return dates.map(d => ({ from: d, to: d, v: valueOf(d), n: 1, off: d === now }));
  return weeks(dates).map(w => { const a = average(w, valueOf, now); return { from: w[0], to: w.at(-1), v: a.v, n: a.n, off: a.soFar }; });
}
/* groups of seven days, the last one ending on the last date */
export function weeks(dates) { const out = []; for (let i = dates.length; i > 0; i -= 7) out.unshift(dates.slice(Math.max(0, i - 7), i)); return out; }

/* takes the daily noise out of uneven measurements: at each one a straight line is fitted, near points counting most.
   points: [[x, v]] in order, wide: how many days to look around. Returns the same x with smoothed values */
export function smooth(points, wide) {
  return points.map(([x0]) => {
    let s = 0, sx = 0, sv = 0, sxx = 0, sxv = 0;
    for (const [x, v] of points) { const u = x - x0, w = Math.exp(-((u / wide) ** 2) / 2); s += w; sx += w * u; sv += w * v; sxx += w * u * u; sxv += w * u * v; }
    const det = s * sxx - sx * sx;
    return [x0, det > 1e-9 ? (sxx * sv - sx * sxv) / det : sv / s];
  });
}

/* ---------- words ---------- */
/* "16–22 December", "30 November – 6 December" */
export function spanName(a, b) {
  return a === b ? dated(a, b) : a.slice(0, 7) === b.slice(0, 7) ? `${day(a).getDate()}–${dated(b, b)}` : `${dated(a, b)} – ${dated(b, b)}`;
}
/* "24 November", with the year when it is far from `now` */
export const dated = (d, now) => nice(d, { day: 'numeric', month: 'long', ...(Math.abs(gapDays(d, now)) > 300 ? { year: 'numeric' } : {}) });
const round = (x, places) => Number(x.toFixed(places));
/* what a bar stands for: "Today", "Wednesday, 16 December" or "16–22 December" */
export const barName = (b, now) => b.from !== b.to ? spanName(b.from, b.to) : b.from === now ? 'Today' : nice(b.from, { weekday: 'long', day: 'numeric', month: 'long' });
/* "374 under target". Works from the rounded figures, so it always adds up with the number on screen */
export function against(v, target, places = 1) {
  const gap = round(round(v, places) - round(target, places), places);
  return gap ? `${fmt(Math.abs(gap), places)} ${gap < 0 ? 'under' : 'over'} target` : 'On target';
}
/* weights: [[date, kg]] in order. Compares the latest with the first one since `from`, or with the one before if there is only one.
   Returns { d, kg, line } or null */
export function weightChange(weights, from, now) {
  if (!weights.length) return null;
  const [d, kg] = weights.at(-1);
  const then = d < from ? null : weights.find(w => w[0] >= from && w[0] < d) || weights.at(-2);
  if (!then) return { d, kg, line: `Logged on ${dated(d, now)}` };
  const gap = round(round(kg, 1) - round(then[1], 1), 1);
  return { d, kg, line: gap ? `${fmt(Math.abs(gap), 1)} kg ${gap < 0 ? 'less' : 'more'} than on ${dated(then[0], now)}` : `The same as on ${dated(then[0], now)}` };
}

/* ---------- where calories come from ---------- */
/* whole percentages that add up to 100 */
export function percents(values) {
  const all = values.reduce((a, v) => a + v, 0); if (!all) return values.map(() => 0);
  const exact = values.map(v => v / all * 100), out = exact.map(Math.floor), left = 100 - out.reduce((a, v) => a + v, 0);
  exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, left).forEach(([, i]) => out[i]++);
  return out;
}
/* [[meal, kcal]] in the order of the day */
export const byMeal = days => SLOTS.map(slot => [slot, days.reduce((a, x) => a + x.meals.filter(m => m.slot === slot).reduce((b, m) => b + sumItems(m.items)[0], 0), 0)]);

/* ---------- nutrients ---------- */
const TRACE = MIC.filter(m => m[0] !== 'fib').map(m => at[m[0]]);
/* foods from a pack, or logged as plain calories, often come without a single vitamin or mineral */
export const bare = item => item.v[0] * item.g / 100 >= 5 && TRACE.every(i => !item.v[i]);
/* share of the allowance in whole percent, so that what is counted matches what is shown */
export const percent = (sum, t, k) => Math.round(sum[at[k]] / t[k] * 100);
/* days that say something about vitamins and minerals. A day of packs doesn't, because they come without those numbers */
const telling = days => days.filter(x => x.meals.flatMap(m => m.items).filter(bare).reduce((a, i) => a + i.v[0] * i.g / 100, 0) <= x.sum[0] / 4);
/* what these days were low in, the lowest first */
export function lowIn(days, t) { const l = telling(days), sum = l.length > 2 && mean(l); return sum ? lowFirst(sum, t).filter(k => percent(sum, t, k) < 80) : []; }
export const lowFirst = (sum, t) => MIC.map(m => m[0]).sort((a, b) => sum[at[a]] / t[a] - sum[at[b]] / t[b]);

/* ---------- one or two things worth knowing ---------- */
const kcal = days => mean(days)[0];
const weekend = d => [0, 6].includes(day(d).getDay());
const times = (n, all) => n === all ? `all ${all} days` : `${n} of ${all} days`;

/* weekend against weekdays, if they really differ; otherwise the meal that carries most, if one clearly does */
function aboutCalories(days) {
  const off = days.filter(x => weekend(x.d)), work = days.filter(x => !weekend(x.d));
  if (off.length > 1 && work.length > 1) {
    const a = kcal(off), b = kcal(work); if (Math.abs(a - b) >= Math.max(100, Math.min(a, b) * .1)) return `Weekends averaged ${fmt(a, 0)} kcal, weekdays ${fmt(b, 0)}.`;
  }
  const meals = byMeal(days), share = percents(meals.map(m => m[1])), [top, next] = meals.map((m, i) => [m[0], share[i]]).sort((a, b) => b[1] - a[1]);
  return share.filter(Boolean).length > 2 && top[1] >= 35 && top[1] - next[1] >= 5 ? `${top[0]} brought ${top[1]}% of your calories.` : '';
}
/* sodium over the limit; otherwise the nutrient that is lowest most often */
function aboutNutrients(days, t) {
  const salty = days.filter(x => x.sum[at.na] > t.na).length;
  if (salty > 1 && salty >= days.length / 4) return `Sodium was over its limit on ${times(salty, days.length)}.`;
  const seen = telling(days);
  if (seen.length < 4) return '';
  const wins = {}; for (const x of seen) { const [k] = lowFirst(x.sum, t); if (percent(x.sum, t, k) < 80) wins[k] = (wins[k] || 0) + 1; }
  const [top, next] = Object.entries(wins).sort((a, b) => b[1] - a[1]);
  return top && top[1] >= seen.length / 2 && top[1] !== next?.[1] ? `${MIC.find(m => m[0] === top[0])[1].replace(/ \(.*/, '')} was your lowest nutrient on ${times(top[1], seen.length)}.` : '';
}
/* days: logged days without today. Returns at most two sentences, one about calories and one about what the food holds */
export const insights = (days, t) => days.length < 4 ? [] : [aboutCalories(days), aboutNutrients(days, t)].filter(Boolean);

export const onDays = n => `${plural(n, 'day')} logged`;
