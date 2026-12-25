/* What an iPhone app around this page hands over: recordings it made by itself, and workouts and heart rates from Apple Health. Pure, so tests can run it. */
import { replay, energy, pack, unpack, sketch } from './track.js';

/* Puts heart rates that were measured elsewhere, such as by a watch, on the points of a run. beats: [[ms, beats a minute]] in order.
   A reading counts for the time around it, and between two that are close together the rate is taken to change evenly. */
const NEAR = 90000;
export function withBeats({ run, track }, beats) {
  beats = beats.filter(b => b[1] >= 30 && b[1] <= 240 && b[0] >= run.t - NEAR && b[0] <= run.t + run.total * 1000 + NEAR); if (!beats.length) return { run, track };
  const rows = unpack(track); let i = 0; for (const r of rows) {
    const t = run.t + r[8] * 1000; while (i < beats.length - 1 && beats[i + 1][0] <= t) i++; const [a, b] = [beats[i], beats[i + 1]];
    r[5] = b && a[0] <= t && b[0] - a[0] <= NEAR * 2 ? Math.round(a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0])) : Math.abs(a[0] - t) <= NEAR ? Math.round(a[1]) : 0;
  }
  const on = beats.map(b => b[1]), known = rows.map(r => r[5]).filter(Boolean), avg = l => Math.round(l.reduce((a, x) => a + x, 0) / l.length); let m = 0;
  const splits = run.splits?.map(([d, s, up]) => { const l = rows.filter(r => r[4] > m && r[4] <= m + d && r[5]).map(r => r[5]); m += d; return [d, s, up, l.length ? avg(l) : 0]; });
  return { run: { ...run, hr: avg(known.length ? known : on), hrMax: Math.round(Math.max(...on)), ...(splits && { splits }) }, track: rows.length ? pack(rows) : track };
}

/* w: a workout as that app describes it: { ext, type, t, s, total, m, kcal, steps, rows: [[ms, lat, lng, height, m of accuracy, m/s]], beats } */
export function fromHealth(w, { kg = 70, unit = 'km' } = {}) {
  let made = w.rows?.length > 20 && replay(w.rows.map(([t, lat, lng, alt, acc, speed]) => ({ t, lat, lng, alt, acc, altAcc: 5, speed })), { type: w.type, kg, unit });
  /* the watch counted for itself, and that is what the person has seen on it. The points only give the way there */
  if (made && w.m > 0 && Math.abs(made.run.m / w.m - 1) > .15) made = null;
  const own = { t: w.t, type: w.type, m: Math.round(w.m || made?.run.m || 0), s: Math.round(w.s), total: Math.round(Math.max(w.total || 0, w.s)), kcal: Math.round(w.kcal || energy({ m: w.m, s: w.s, kg, running: w.type === 'run' })), steps: w.steps || 0, src: 'health', ext: 'health:' + w.ext, unit };
  const out = made ? { run: { ...made.run, ...own, up: made.run.up, down: made.run.down, splits: made.run.splits, best: made.run.best, line: made.run.line }, track: made.track } : { run: { ...own, line: w.rows?.length ? sketch(w.rows.map(r => [0, r[1], r[2], 0, 0, 0, 0, 0])) : '' }, track: null };
  return w.beats?.length ? withBeats(out, w.beats) : out;
}
/* a walk or run the phone noticed afterwards from its steps, without a route */
export const fromSteps = (w, { kg = 70, unit = 'km' } = {}) => ({ run: { t: w.t, type: w.type, m: Math.round(w.m), s: Math.round(w.s), total: Math.round(w.total), steps: w.steps, kcal: Math.round(energy({ m: w.m, s: w.s, kg, running: w.type === 'run' })), src: 'auto', ext: `steps:${w.t}`, unit }, track: null });
