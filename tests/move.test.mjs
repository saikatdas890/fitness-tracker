/* Runs and walks in words and numbers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { far, about, pace, paceOf, spell, titleOf, count, weekOf, total, bests, heldBy, maxHr, zones, along, splitsOf } from '../js/move.js';
import { recorder, unpack } from '../js/track.js';
import { walkOf } from './sim.mjs';

test('distances, paces and times read as runners write them', () => {
  assert.deepEqual([far(4999), far(5000), far(12345), far(123456), far(1609.344, 'mi'), far(0)], ['4.99', '5.00', '12.34', '123.4', '1.00', '0.00']);
  assert.deepEqual([about(5230), about(10000), about(123456)], ['5.2', '10', '123']); assert.deepEqual([pace(332), pace(332, 'mi'), pace(0), pace(5000)], ['5:32', '8:54', '–', '–']);
  assert.deepEqual([spell(42), spell(60), spell(2880), spell(3600), spell(4920)], ['42 s', '1 min', '48 min', '1 h', '1 h 22 min']); assert.equal(paceOf({ m: 5000, s: 1500 }), 300); assert.equal(paceOf({ m: 0, s: 5 }), 0);
});
test('an activity is named after the time of day until someone names it', () => {
  const r = h => ({ t: +new Date(2026, 11, 23, h), type: 'run' }); assert.deepEqual([6, 13, 19, 23, 2].map(h => titleOf(r(h))), ['Morning run', 'Afternoon run', 'Evening run', 'Night run', 'Night run']); assert.equal(titleOf({ ...r(6), name: 'Cubbon Park' }), 'Cubbon Park');
  assert.equal(count([{ type: 'run' }, { type: 'walk' }, { type: 'walk' }]), '1 run and 2 walks'); assert.equal(count([]), 'Nothing yet');
});
test('a week starts on Monday', () => { assert.deepEqual(weekOf('2026-12-23').slice(0, 1).concat(weekOf('2026-12-23').at(-1)), ['2026-12-21', '2026-12-27']); assert.equal(weekOf('2026-12-27')[0], '2026-12-21'); assert.equal(weekOf('2026-12-28')[0], '2026-12-28'); });
test('bests are found over all runs', () => {
  const l = [{ id: 'a', type: 'run', m: 5000, s: 1500, kcal: 300, best: { 1000: 290, 5000: 1500 } }, { id: 'b', type: 'run', m: 10000, s: 3300, kcal: 600, best: { 1000: 300, 5000: 1600, 10000: 3300 } }, { id: 'c', type: 'walk', m: 3000, s: 2400, kcal: 100 }], b = bests(l);
  assert.deepEqual(b.fast.map(x => [x.name, x.run.id]), [['1 km', 'a'], ['5 km', 'a'], ['10 km', 'b']]); assert.deepEqual([b.longest.run.id, b.longest.walk.id], ['b', 'c']); assert.deepEqual(heldBy(l[0], l), ['1 km', '5 km']); assert.deepEqual(heldBy(l[1], l), ['Longest run'], 'the only 10 km is not a record'); assert.deepEqual(heldBy(l[2], l), []); assert.equal(total(l).m, 18000);
});
test('charts, zones and splits follow the points', () => {
  const w = walkOf({ dist: 5000, v: 2.9, seed: 5, alt: d => 900 + d / 100 }), e = recorder({ type: 'run' }); e.begin(w.fixes[0].t); w.fixes.forEach((f, i) => { e.fix(f); if (i % 5 === 0) e.heart(i < 800 ? 120 : 170, f.t); }); const { run, track } = e.end(w.fixes.at(-1).t), rows = unpack(track);
  const p = along(rows, 'pace'); assert.ok(p.length > 60 && p.every(x => x[1] > 280 && x[1] < 420), JSON.stringify(p.slice(0, 5))); const h = along(rows, 'alt'); assert.ok(h.at(-1)[1] - h[0][1] > 40); assert.ok(along(rows, 'hr').every(x => x[1] >= 120 && x[1] <= 170)); assert.deepEqual(along([], 'hr'), []);
  assert.equal(maxHr({ age: 30 }), 187); assert.equal(maxHr({ age: 30, hrMax: 195 }), 195); assert.equal(maxHr({}), 0); const z = zones(rows, 187); assert.ok(Math.abs(z[1] - 800) < 30 && z[4] > 700, z.join());
  assert.equal(splitsOf(run, rows, 'km'), run.splits); const mi = splitsOf(run, rows, 'mi'); assert.equal(mi.length, 4); assert.equal(mi[0][0], 1609); assert.ok(Math.abs(mi.reduce((a, x) => a + x[1], 0) - run.s) < 4);
});
