/* Runs and walks in words and numbers: units, names, weeks, bests, heart rate zones, and what the charts draw. Pure, so tests can run it without a screen. */
import { UNITS, EFFORTS, clock } from './track.js';
import { fmt, day, iso, shift, plural, clamp } from './util.js';

export const KIND = { run: { one: 'run', many: 'runs', Name: 'Run', ing: 'Running', icon: 'person-simple-run' }, walk: { one: 'walk', many: 'walks', Name: 'Walk', ing: 'Walking', icon: 'person-simple-walk' } };

/* ---------- distance, time and pace ---------- */
/* Distances are cut and not rounded, so 5.00 only shows once 5 km are done. */
export const far = (m, unit = 'km', places = 2) => { const n = m / UNITS[unit].m, p = n >= 100 ? Math.min(1, places) : places, k = 10 ** p; return new Intl.NumberFormat('en-IN', { minimumFractionDigits: p, maximumFractionDigits: p }).format(Math.floor(n * k + 1e-6) / k); };
/* the same without needless zeros, for lists: "5.2", "10" */
export const about = (m, unit = 'km') => fmt(m / UNITS[unit].m, m / UNITS[unit].m >= 100 ? 0 : 1);
/* seconds per km as minutes for the chosen unit; '–' when there is no meaningful one */
export const pace = (s, unit = 'km') => { const x = s * UNITS[unit].m / 1000; return x > 0 && x < 3600 ? clock(x) : '–'; };
export const paceOf = r => r.m > 0 ? r.s / r.m * 1000 : 0;
/* "48 min", "1 h 22 min" */
export const spell = s => { const m = Math.round(s / 60), h = Math.floor(m / 60); return s < 60 ? `${Math.round(s)} s` : [h && `${h} h`, (m % 60 || !h) && `${m % 60} min`].filter(Boolean).join(' '); };
export { clock };

/* ---------- names ---------- */
const PART = h => h < 4 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
export const titleOf = r => r.name || `${PART(new Date(r.t).getHours())} ${KIND[r.type].one}`;
export const timeOf = t => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' }).format(new Date(t)).replace(/ (am|pm)$/i, (_, x) => ' ' + x.toLowerCase());
/* "3 runs and 2 walks" */
export const count = list => { const w = list.filter(r => r.type === 'walk').length, r = list.length - w; return [r && plural(r, 'run'), w && plural(w, 'walk')].filter(Boolean).join(' and ') || 'Nothing yet'; };

/* ---------- weeks ---------- */
/* the seven days of a week, Monday first */
export const weekOf = d => { const from = shift(d, -((day(d).getDay() + 6) % 7)); return Array.from({ length: 7 }, (_, i) => shift(from, i)); };
export const total = list => list.reduce((a, r) => ({ n: a.n + 1, m: a.m + r.m, s: a.s + r.s, kcal: a.kcal + r.kcal, up: a.up + (r.up || 0) }), { n: 0, m: 0, s: 0, kcal: 0, up: 0 });

/* ---------- bests ---------- */
/* the fastest stretch of each length over all runs: [{ m, name, s, run }], and the longest run and walk */
export function bests(list) {
  const out = []; for (const [m, name] of EFFORTS) { const k = Math.round(m), run = list.filter(r => r.best?.[k]).reduce((a, r) => !a || r.best[k] < a.best[k] ? r : a, null); if (run) out.push({ m, name, s: run.best[k], run }); }
  const long = type => list.filter(r => r.type === type).reduce((a, r) => !a || r.m > a.m ? r : a, null); return { fast: out, longest: { run: long('run'), walk: long('walk') } };
}
/* which of them a run holds, as long as there is another one to compare it with */
export const heldBy = (run, list) => { const b = bests(list), two = k => list.filter(r => r.best?.[k]).length > 1; return [...b.fast.filter(x => x.run.id === run.id && two(Math.round(x.m))).map(x => x.name), ...(list.filter(r => r.type === run.type).length > 1 && b.longest[run.type]?.id === run.id ? [`Longest ${KIND[run.type].one}`] : [])]; };

/* ---------- heart rate ---------- */
/* the highest heart rate to expect: what the person set, or by age (Tanaka 2001) */
export const maxHr = p => p.hrMax || (p.age ? Math.round(208 - .7 * p.age) : 0);
export const ZONES = [[0, 'Under 60%'], [.6, '60 to 70%'], [.7, '70 to 80%'], [.8, '80 to 90%'], [.9, 'Over 90%']];
/* seconds in each of them. rows: from unpack() in track.js */
export function zones(rows, max) { const out = ZONES.map(() => 0); for (let i = 1; i < rows.length; i++) { const dt = rows[i][0] - rows[i - 1][0], hr = rows[i][5]; if (hr > 0 && dt > 0 && dt < 60) out[ZONES.findLastIndex(z => hr / max >= z[0])] += dt; } return out; }

/* ---------- what charts draw ---------- */
/* One value along a run, at up to n places: [[metres, value]]. what: 'pace' (seconds per km), 'alt', 'hr' or 'cad' */
export function along(rows, what, n = 120) {
  const col = { alt: 3, hr: 5, cad: 6 }[what], end = rows.at(-1)?.[4] || 0; if (end < 100) return [];
  const step = Math.max(end / n, what === 'pace' ? 40 : 10), out = []; let i = 0;
  for (let m = step; m <= end + step * .01; m += step) {
    /* pace is taken over a longer stretch than the step, so that it reads as effort and not as noise */
    const wide = what === 'pace' ? Math.max(step, 120) : step, a = Math.max(0, m - step / 2 - wide / 2), b = Math.min(end, m - step / 2 + wide / 2);
    if (what === 'pace') { const s = at(rows, b) - at(rows, a); if (s > 0 && b > a) out.push([m - step / 2, s / (b - a) * 1000]); continue; }
    let sum = 0, k = 0; while (i < rows.length && rows[i][4] <= m) { const v = rows[i++][col]; if (v != null && (what === 'alt' || v > 0)) { sum += v; k++; } } if (k) out.push([m - step / 2, sum / k]);
  }
  return out;
}
/* moving seconds when m metres were reached */
function at(rows, m) { let a = 0, b = rows.length - 1; while (b - a > 1) { const c = (a + b) >> 1; rows[c][4] <= m ? a = c : b = c; } const [p, q] = [rows[a], rows[b]], d = q[4] - p[4]; return d > 0 ? p[0] + (q[0] - p[0]) * clamp((m - p[4]) / d, 0, 1) : p[0]; }
/* the unit's splits, worked out again from the points when they were recorded in another unit */
export function splitsOf(run, rows, unit) {
  if (run.splits?.length && (run.unit || 'km') === unit || !rows?.length) return run.splits || []; const U = UNITS[unit].m, end = rows.at(-1)[4], out = []; let i = 0;
  for (let from = 0; from < end - 50; from += U) { const to = Math.min(end, from + U); let up = 0, low = null, hr = 0, n = 0; while (i < rows.length && rows[i][4] <= to) { const r = rows[i++]; if (r[3] != null) { low = low == null ? r[3] : Math.min(low, r[3]); if (r[3] - low > 3) { up += r[3] - low; low = r[3]; } } if (r[5]) { hr += r[5]; n++; } } out.push([Math.round(to - from), at(rows, to) - at(rows, from), Math.round(up), n ? Math.round(hr / n) : 0]); }
  return out;
}

/* ---------- a day's date from a time ---------- */
export const dayOf = t => iso(new Date(t));
