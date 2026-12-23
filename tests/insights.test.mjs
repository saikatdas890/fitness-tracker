import { test } from 'node:test';
import assert from 'node:assert/strict';
import { K, at, targets, sumItems, SLOTS } from '../js/nutrition.js';
import { daysBack, shift } from '../js/util.js';
import { counted, mean, average, bars, weeks, smooth, spanName, dated, against, weightChange, percents, byMeal, bare, percent, lowFirst, insights, onDays } from '../js/insights.js';

const NOW = '2026-12-22';   // a Tuesday
const t = targets({});      // 2,000 kcal, sodium limit 2,000 mg
/* a food with enough of everything to reach every allowance at 2,000 kcal, unless changed */
const full = (over = {}) => K.map(k => over[k] ?? (k === 'kcal' ? 100 : k === 'na' ? 50 : k === 'sfa' ? 1 : (t[k] || 0) / 20));
const item = (kcal, over) => ({ n: 'Food', code: 'x', g: kcal, v: full(over) });      // 100 kcal per 100 g, so grams are calories
const dayOf = (d, slots, over) => { const meals = Object.entries(slots).map(([slot, kcal]) => ({ slot, items: [item(kcal, over)] })); return { d, meals, sum: sumItems(meals.flatMap(m => m.items)) }; };
const plain = (d, kcal, over) => dayOf(d, { Breakfast: kcal / 4, Lunch: kcal / 4, Snack: kcal / 4, Dinner: kcal / 4 }, over);
const past = n => daysBack(n, shift(NOW, -1));

/* ---------- averages ---------- */
test('today is left out of the average, unless it is the only day', () => {
  const y = plain('2026-12-21', 1800), now = plain(NOW, 400);
  assert.deepEqual(counted([y, now], NOW), [y]);
  assert.deepEqual(counted([now], NOW), [now]);
  assert.deepEqual(counted([], NOW), []);
});
test('mean covers every value and is null without days', () => {
  const m = mean([plain('2026-12-20', 1000), plain('2026-12-21', 2000)]);
  assert.equal(m.length, K.length); assert.ok(Math.abs(m[0] - 1500) < 1e-9); assert.ok(Math.abs(m[at.na] - 750) < 1e-9);
  assert.equal(mean([]), null);
});
test('gaps never count as zeros', () => {
  const kcal = { '2026-12-18': 1500, '2026-12-21': 1700, [NOW]: 600 }, a = average(daysBack(7, NOW), d => kcal[d] ?? null, NOW);
  assert.deepEqual(a, { v: 1600, n: 2, soFar: false });
  assert.deepEqual(average(daysBack(7, NOW), d => d === NOW ? 600 : null, NOW), { v: 600, n: 1, soFar: true });
  assert.deepEqual(average(daysBack(7, NOW), () => null, NOW), { v: null, n: 0, soFar: false });
});
test('one past day is a plain average, not "so far"', () => {
  assert.deepEqual(average(daysBack(7, NOW), d => d === '2026-12-19' ? 1444 : null, NOW), { v: 1444, n: 1, soFar: false });
});

/* ---------- bars ---------- */
test('a week and a month have one bar a day, with gaps kept', () => {
  const b = bars(daysBack(30, NOW), d => d === '2026-12-01' ? null : 1000, NOW);
  assert.equal(b.length, 30); assert.equal(b.find(x => x.from === '2026-12-01').v, null);
  assert.equal(b.at(-1).off, true); assert.equal(b.filter(x => x.off).length, 1);
});
test('three months become weeks that end today', () => {
  const ds = daysBack(91, NOW), b = bars(ds, d => d === NOW ? 100 : d >= '2026-12-01' ? 1500 : null, NOW);
  assert.equal(b.length, 13); assert.deepEqual([b.at(-1).from, b.at(-1).to], ['2026-12-16', NOW]);
  assert.equal(b.at(-1).v, 1500, 'today is left out of its week'); assert.equal(b.at(-1).n, 6); assert.equal(b.at(-1).off, false);
  assert.equal(b[0].v, null, 'a week without a log is a gap');
  assert.equal(b.find(x => x.to === '2026-12-01').n, 1, 'a week averages only its logged days');
});
test('a week with nothing but today is marked as unfinished', () => assert.equal(bars(daysBack(91, NOW), d => d === NOW ? 500 : null, NOW).at(-1).off, true));
test('weeks keep a short first group', () => assert.deepEqual(weeks(daysBack(10, NOW)).map(w => w.length), [3, 7]));

/* ---------- smoothing ---------- */
test('a smoothed line keeps straight lines straight, and level ones level', () => {
  const line = Array.from({ length: 10 }, (_, i) => [i * 3, 70 + i * .3]);
  smooth(line, 3).forEach(([x, v], i) => { assert.equal(x, i * 3); assert.ok(Math.abs(v - (70 + x * .1)) < 1e-6); });
  smooth([[0, 72], [4, 72], [9, 72]], 2).forEach(([, v]) => assert.ok(Math.abs(v - 72) < 1e-9));
});
test('smoothing softens a spike', () => { const v = smooth([[0, 70], [1, 70], [2, 76], [3, 70], [4, 70]], 1.5)[2][1]; assert.ok(v > 70 && v < 74, `${v}`); });
test('smoothing copes with one point, two points and long gaps', () => {
  const close = (a, b) => a.forEach(([x, v], i) => { assert.equal(x, b[i][0]); assert.ok(Math.abs(v - b[i][1]) < .01, `${x}: ${v}`); });
  close(smooth([[5, 71.5]], 3), [[5, 71.5]]); close(smooth([[0, 70], [10, 72]], 3), [[0, 70], [10, 72]]); close(smooth([[0, 70], [90, 74]], 1.2), [[0, 70], [90, 74]]);
  close(smooth([[0, 75], [2, 74.8], [85, 71], [90, 71.4]], 5), [[0, 75], [2, 74.8], [85, 71], [90, 71.4]]);
  assert.deepEqual(smooth([], 3), []);
});

/* ---------- words ---------- */
test('names of periods', () => {
  assert.equal(spanName('2026-12-16', NOW), '16–22 December');
  assert.equal(spanName('2026-11-30', '2026-12-06'), '30 November – 6 December');
  assert.equal(spanName(NOW, NOW), '22 December');
  assert.equal(spanName('2026-12-28', '2027-01-03'), '28 December – 3 January');
});
test('the gap to the target adds up with the rounded average', () => {
  assert.equal(against(1626.4, 2000, 0), '374 under target');
  assert.equal(against(1625.5, 2000, 0), '374 under target');      // shown as 1,626
  assert.equal(against(2212, 2000, 0), '212 over target');
  assert.equal(against(3626, 2000, 0), '1,626 over target');
  assert.equal(against(2000.4, 2000, 0), 'On target');
  assert.equal(against(7.12, 8), '0.9 under target');
  assert.equal(against(8, 8), 'On target');
});
test('weight is compared with the first one in the period, in neutral words', () => {
  const w = [['2026-10-01', 75], ['2026-11-24', 73.2], ['2026-12-10', 72.9], [NOW, 72.4]];
  assert.equal(weightChange(w, '2026-11-23', NOW).line, '0.8 kg less than on 24 November');
  assert.equal(weightChange([['2026-12-01', 60], ['2026-12-20', 60.6]], '2026-11-23', NOW).line, '0.6 kg more than on 1 December');
  assert.equal(weightChange([['2026-12-01', 60], ['2026-12-20', 60]], '2026-11-23', NOW).line, 'The same as on 1 December');
});
test('weight with one entry in the period uses the entry before it', () => {
  assert.equal(weightChange([['2026-11-01', 73], [NOW, 72.4]], '2026-12-16', NOW).line, '0.6 kg less than on 1 November');
  assert.equal(weightChange([[NOW, 72.4]], '2026-12-16', NOW).line, 'Logged on 22 December');
  assert.equal(weightChange([['2026-11-01', 73], ['2026-11-20', 72]], '2026-12-16', NOW).line, 'Logged on 20 November');
  assert.equal(weightChange([], '2026-12-16', NOW), null);
});
test('dates far away carry their year', () => {
  assert.equal(weightChange([['2025-02-03', 80], [NOW, 72.4]], '2026-12-16', NOW).line, '7.6 kg less than on 3 February 2025');
  assert.equal(weightChange([['2025-02-03', 80]], '2026-12-16', NOW).line, 'Logged on 3 February 2025');
  assert.equal(dated('2026-06-03', NOW), '3 June');
});
test('logged days read naturally', () => { assert.equal(onDays(1), '1 day logged'); assert.equal(onDays(29), '29 days logged'); });

/* ---------- shares ---------- */
test('percentages add up to 100', () => {
  for (const v of [[1, 1, 1], [246, 351, 92, 311], [0, 5, 0, 0], [33.4, 33.3, 33.3, 0], [1e6, 1, 1, 1]]) assert.equal(percents(v).reduce((a, x) => a + x, 0), 100, `${v}`);
  assert.deepEqual(percents([1, 1, 1]), [34, 33, 33]); assert.deepEqual(percents([0, 0]), [0, 0]); assert.deepEqual(percents([]), []);
});
test('calories by meal keep the order of the day', () => {
  const m = byMeal([dayOf('2026-12-20', { Dinner: 700, Breakfast: 300 }), dayOf('2026-12-21', { Dinner: 500 })]);
  assert.deepEqual(m.map(x => x[0]), SLOTS); assert.deepEqual(m.map(x => Math.round(x[1])), [300, 0, 0, 1200]);
});

/* ---------- nutrients ---------- */
test('foods without any vitamin or mineral are recognised', () => {
  const none = Object.fromEntries(['fe', 'ca', 'zn', 'mg', 'k', 'ph', 'va', 'vc', 'fol', 'b1', 'b2', 'b3', 'b6'].map(k => [k, 0]));
  assert.equal(bare(item(200, none)), true); assert.equal(bare(item(200)), false);
  assert.equal(bare(item(200, { ...none, ca: 3 })), false, 'one value is enough'); assert.equal(bare(item(2, none)), false, 'black tea is not a gap in the data');
  assert.equal(bare(item(200, { ...none, na: 900, sfa: 4 })), true, 'a label with sodium and saturated fat still lacks vitamins');
});
test('percent matches what is shown, and lowest comes first', () => {
  const s = sumItems([item(1000, { fe: .1 })]);   // half of every allowance, almost no iron
  assert.equal(percent(s, t, 'ca'), 50); assert.equal(lowFirst(s, t)[0], 'fe'); assert.equal(lowFirst(s, t).length, 14);
});

/* ---------- insights ---------- */
test('no insight without four logged days', () => { assert.deepEqual(insights([], t), []); assert.deepEqual(insights(past(3).map(d => plain(d, 3000, { na: 200 })), t), []); });
test('nothing remarkable means nothing is said', () => assert.deepEqual(insights(past(6).map(d => plain(d, 2000)), t), []));
test('weekends against weekdays', () => {
  const days = past(6).map(d => plain(d, ['2026-12-19', '2026-12-20'].includes(d) ? 2400 : 2000));
  assert.deepEqual(insights(days, t), ['Weekends averaged 2,400 kcal, weekdays 2,000.']);
  assert.deepEqual(insights(past(6).map(d => plain(d, ['2026-12-19', '2026-12-20'].includes(d) ? 2080 : 2000)), t), [], 'a small difference is not worth a sentence');
});
test('one weekend day is not a weekend', () => assert.deepEqual(insights(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-19'].map((d, i) => plain(d, i === 3 ? 3000 : 2000)), t), []));
test('the meal that carries most calories', () => {
  const days = past(5).filter(d => d < '2026-12-19' || d === '2026-12-21').concat(['2026-12-15', '2026-12-16']).map(d => dayOf(d, { Breakfast: 400, Lunch: 900, Dinner: 700 }));
  assert.deepEqual(insights(days, t), ['Lunch brought 45% of your calories.']);
});
test('a tie between two meals is not reported', () => {
  const days = past(4).map(d => dayOf(d, { Breakfast: 200, Lunch: 900, Dinner: 900 }));
  assert.deepEqual(insights(days, t), []);
});
test('two meals alone say more about logging than eating', () => assert.deepEqual(insights(past(4).map(d => dayOf(d, { Lunch: 600, Dinner: 1400 })), t), []));
test('sodium over the limit', () => {
  const days = past(6).map((d, i) => plain(d, 2000, { na: i % 2 ? 130 : 50 }));
  assert.deepEqual(insights(days, t), ['Sodium was over its limit on 3 of 6 days.']);
  assert.deepEqual(insights(past(4).map(d => plain(d, 2000, { na: 130 })), t), ['Sodium was over its limit on all 4 days.']);
  assert.deepEqual(insights(past(6).map((d, i) => plain(d, 2000, { na: i ? 50 : 130 })), t), [], 'one salty day is not a pattern');
});
test('the nutrient that is lowest most often', () => {
  const days = past(6).map((d, i) => plain(d, 2000, i === 0 ? { ca: 1 } : { fe: .2 }));
  assert.deepEqual(insights(days, t), ['Iron was your lowest nutrient on 5 of 6 days.']);
});
test('a tie for lowest is not reported', () => {
  assert.deepEqual(insights(past(6).map((d, i) => plain(d, 2000, i % 2 ? { ca: 1 } : { fe: .2 })), t), []);
});
test('days made of foods without vitamin data are left out', () => {
  const none = Object.fromEntries(['fe', 'ca', 'zn', 'mg', 'k', 'ph', 'va', 'vc', 'fol', 'b1', 'b2', 'b3', 'b6'].map(k => [k, 0]));
  assert.deepEqual(insights(past(6).map(d => plain(d, 2000, none)), t), []);
});
test('at most one sentence about calories and one about nutrients, and none tells people to eat less', () => {
  const all = insights(past(6).map(d => plain(d, ['2026-12-19', '2026-12-20'].includes(d) ? 2600 : 1500, { na: 160, fe: .1 })), t);
  assert.equal(all.length, 2); assert.match(all[0], /^Weekends/); assert.match(all[1], /^Sodium/);
  assert.ok(!all.some(s => /should|try|less|great|well done|too much|!/i.test(s)));
});
