/* What an iPhone app around the page hands over from Apple Health and from its own recordings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withBeats, fromHealth, fromSteps } from '../js/health.js';
import { replay, unpack } from '../js/track.js';
import { cleanRun, cleanTrack } from '../js/model.js';
import { walkOf } from './sim.mjs';

const w = walkOf({ dist: 5000, v: 2.9, seed: 6 }), t0 = Math.round(w.fixes[0].t), rows = w.fixes.map(f => [Math.round(f.t), f.lat, f.lng, f.alt, f.acc, f.speed]);
const watch = (more = {}) => ({ ext: 'ABC', type: 'run', t: t0, s: w.secs, total: w.secs + 40, m: 5030, kcal: 350, steps: 4800, rows, ...more });

test('a workout from a watch keeps what the watch counted, and gets its route, splits and bests here', () => {
  const { run, track } = fromHealth(watch({ beats: Array.from({ length: 300 }, (_, i) => [t0 + i * 6000, 120 + i / 6]) }), { kg: 70 }), clean = cleanRun('x', { ...run, track: 1 });
  assert.deepEqual([clean.m, clean.kcal, clean.steps, clean.src, clean.ext], [5030, 350, 4800, 'health', 'health:ABC']); assert.ok(clean.line && clean.splits.length === 5 && clean.best[1000] > 300); assert.ok(run.hr > 135 && run.hr < 155, run.hr); assert.equal(run.hrMax, 170);
  const p = unpack(cleanTrack(track)); assert.ok(p[60][5] >= 121 && p[60][5] <= 123, p[60][5]); assert.ok(clean.splits[0][3] < clean.splits[4][3], 'splits have their own heart rate');
});
test('a workout without a route is kept too', () => {
  const { run, track } = fromHealth(watch({ rows: [], beats: [[t0 + 1000, 140], [t0 + 9000, 150]] })); assert.equal(track, null); assert.deepEqual([run.m, run.hr, run.hrMax, run.line], [5030, 145, 150, '']); assert.ok(fromHealth(watch({ rows: [], kcal: 0 })).run.kcal > 300, 'calories are worked out when the watch has none');
});
test('points that don’t match the distance only give the drawing', () => { const { run, track } = fromHealth(watch({ m: 9000 })); assert.equal(run.m, 9000); assert.equal(track, null); assert.ok(run.line); });
test('heart rates only count near the time they were measured', () => {
  const own = replay(w.fixes, { type: 'run' }), at = own.run.t; assert.deepEqual(withBeats(own, []), own); assert.deepEqual(withBeats(own, [[at - 1e6, 90]]), own);
  const { run, track } = withBeats(own, [[at + 60000, 130], [at + 900000, 160]]), p = unpack(track); assert.equal(p.find(r => r[8] >= 60)[5], 130); assert.equal(p.find(r => r[8] >= 400)[5], 0, 'a quarter of an hour apart: nothing is made up in between'); assert.equal(run.hrMax, 160);
});
test('a walk noticed from steps has distance and calories', () => { const { run } = fromSteps({ type: 'walk', t: t0, s: 1500, total: 1600, m: 2000, steps: 2700 }, { kg: 70 }); const c = cleanRun('y', run); assert.deepEqual([c.m, c.steps, c.src, c.kcal], [2000, 2700, 'auto', 70]); });
