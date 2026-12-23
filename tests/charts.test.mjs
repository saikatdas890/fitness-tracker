import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysBack } from '../js/util.js';
import { rounds, dayTicks, inReach } from '../js/charts.js';

const days = (n, end = '2026-12-22') => daysBack(n, end).map(d => ({ from: d, to: d }));
test('gridlines are few and round', () => {
  assert.deepEqual(rounds(0, 2060), [0, 1000, 2000]); assert.deepEqual(rounds(0, 1545), [0, 1000]); assert.deepEqual(rounds(0, 9700), [0, 5000]);
  assert.deepEqual(rounds(0, 1.45), [0, .5, 1]); assert.deepEqual(rounds(71.4, 73.6), [72, 73]); assert.deepEqual(rounds(71.9, 78.4), [72, 74, 76, 78]);
  for (let lo = 0; lo < 120; lo += 7.3) for (const r of [.7, 2.24, 5, 13, 88, 640, 2060, 7777]) { const v = rounds(lo, lo + r); assert.ok(v.length >= 1 && v.length <= 4, `${lo}+${r}: ${v}`); assert.ok(v.every(x => x >= lo - 1e-6 && x <= lo + r + 1e-6)); }
});
test('day labels: weekdays, then dates a week apart, then months', () => {
  assert.deepEqual(dayTicks(days(7)), ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue']); assert.deepEqual(dayTicks(days(1)), ['Tue']);
  assert.deepEqual(dayTicks(days(30)).filter(Boolean), ['24 Nov', '1 Dec', '8', '15', '22']); assert.deepEqual(dayTicks(days(91)).filter(Boolean), ['Oct', 'Nov', 'Dec']);
});
test('week labels name the month that starts in them', () => {
  const d = daysBack(91, '2026-12-22'), w = Array.from({ length: 13 }, (_, i) => ({ from: d[i * 7], to: d[i * 7 + 6] })), t = dayTicks(w);
  assert.deepEqual(t.filter(Boolean), ['Oct', 'Nov', 'Dec']); t.forEach((x, i) => { if (x) assert.ok(w[i].to.slice(8) <= '07'); });
});
test('a goal is drawn only where it leaves the line readable', () => { assert.equal(inReach(71, [73, 72]), true); assert.equal(inReach(60, [73, 72]), false); assert.equal(inReach(60, [66, 78]), true); });
