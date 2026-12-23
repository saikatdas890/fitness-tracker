/* Backups and spreadsheet files: nothing may be lost, and nothing private or harmful may get in. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packBackup, readBackup, contents, describe, backupName, mealsCsv, daysCsv, runsCsv, cell } from '../js/files.js';
import { cleanMeal, cleanDay, cleanFood, cleanCombo, cleanProf, cleanRun, cleanTrack } from '../js/model.js';
import { replay } from '../js/track.js';
import { walkOf } from './sim.mjs';
import { K } from '../js/nutrition.js';
import { today, isDate } from '../js/util.js';

const values = K.map((_, i) => i + .5), year = today().slice(0, 4);
const item = { n: 'Curd, plain (Dahi)', code: 'M100', g: 150, u: 'katori', ug: 150, src: 'db', v: values, q: 1, m: 'katori' };
const guess = { n: 'Mixed “sabzi”', code: '', g: 90, u: '', ug: 100, src: 'ai', v: values, e: values, db: values, seen: 'sabzi', sure: 'low' };
const made = (() => { const w = walkOf({ dist: 2500, v: 2.9, seed: 3, t0: 1766112300000 }); return replay(w.fixes, { type: 'run', kg: 60 }); })();
const everything = () => ({
  app: 'fitness-tracker', version: 3, saved: `${year}-12-20T08:00:00.000Z`,
  prof: cleanProf({ sex: 'f', age: 31, wt: 58.2, ht: 161, act: 1, goal: 'keep', kcal: 1900, diet: 'egg', goalWt: 57, water: 2500, glass: 300, fav: ['M100'], theme: 'dark', accent: 'blue', seen: 2, unit: 'mi', week: 20000, hrMax: 190, say: 0, kind: 'walk' }),
  meals: [cleanMeal('a1', { d: '2026-12-19', t: 1766112300000, slot: 'Lunch', name: 'दही और sabzi', thumb: 'data:image/jpeg;base64,/9j/4AAQ', items: [item, guess] }), cleanMeal('a2', { d: '2026-12-20', t: 1766198700000, slot: 'Dinner', name: 'Dal', items: [item] })],
  days: [cleanDay('2026-12-19', { water: 1750 }), cleanDay('2026-12-20', { water: 500, weight: 58.2, steps: 8123, rest: 61, pulse: [[1766198700000, 59, 'rest'], [1766198800000, 131, 'after']] })],
  foods: [cleanFood('my-1', { n: 'Protein bar', u: 'bar', ug: 60, v: values, kind: 'pack', bar: '8901030865278', brand: 'Acme', t: 5 }), cleanFood('my-2', { n: 'Khichdi', u: 'katori', ug: 150, v: values, kind: 'recipe', parts: [item], out: 900, serves: 4, t: 6 })],
  combos: [cleanCombo('c1', { name: 'Usual breakfast', items: [item], t: 7 })],
  runs: [cleanRun('r1', { ...made.run, name: 'कब्बन पार्क', note: 'Warm', track: 1 }), cleanRun('r2', { t: 1766198700000, type: 'walk', m: 3000, s: 2100, kcal: 120, src: 'typed' })],
  tracks: [{ id: 'r1', ...cleanTrack(made.track) }]
});

test('a backup comes back exactly as it was saved', () => {
  const all = everything();
  assert.deepEqual(readBackup(packBackup(all)), all);
});

test('an empty app can be backed up and restored', () => {
  const back = readBackup(packBackup({ prof: {}, meals: [], days: [], foods: [], combos: [] }));
  assert.deepEqual([back.meals, back.days, back.foods, back.combos, back.runs, back.tracks, back.prof], [[], [], [], [], [], [], {}]);
  assert.ok(!Number.isNaN(Date.parse(back.saved)));
});

test('keys and anything else unknown stay out of the file', () => {
  const all = everything(), key = 'sk-ant-api03-not-a-real-key';
  Object.assign(all, { key, reader: { claude: key } }); Object.assign(all.prof, { key, 'ft-api-key': key });
  all.meals[0].note = key; all.runs[0].key = key; all.tracks[0].key = key; all.meals[0].items[0].key = key; all.days[0].key = key; all.foods[0].key = key;
  assert.ok(!packBackup(all).includes('sk-ant'));
});

test('damaged records are repaired or left out, never trusted', () => {
  const back = readBackup(JSON.stringify({ app: 'fitness-tracker', version: 3, saved: 'yesterday', runs: [{ id: 'q', t: 'x', m: -4, s: 1e9, type: 'swim', src: '<i>', line: '"><script>', splits: [['a']], best: { 1000: -1, x: 2 } }, { name: 'no id' }], tracks: [{ id: 'q', n: 2, lat: '<b>', s: '??' }, { id: 'nobody', n: 5 }], prof: { age: 12, kcal: 400, theme: '<b>' },
    meals: [null, 7, { name: 'no id' }, { id: 'x', d: 'never', slot: 'Brunch', thumb: 'javascript:alert(1)', items: [{ n: 'Rice', g: -5, v: ['a'] }] }],
    days: [{ d: 'someday', water: 100 }, { d: '2026-12-01', water: 1e9, weight: 1 }], foods: 'none' }));
  assert.equal(back.meals.length, 1);
  assert.deepEqual([back.meals[0].d, back.meals[0].slot, back.meals[0].thumb, back.meals[0].items[0].g], ['1970-01-01', 'Snack', '', 0]);
  assert.deepEqual(back.days, [{ d: '2026-12-01', water: 20000, weight: 20 }]);
  assert.deepEqual([back.foods, back.combos, back.prof, back.saved], [[], [], {}, '']);
  assert.equal(back.runs.length, 1); const [r] = back.runs; assert.deepEqual([r.m, r.s, r.type, r.src, r.line, r.best, r.splits], [0, 1e6, 'run', 'typed', undefined, undefined, [[0, 0, 0, 0]]]); assert.deepEqual(back.tracks, [{ id: 'q', n: 2, s: '??' }]);
});

test('lists and objects where a text belongs are not taken for one', () => {
  const page = ['data:image/png;base64,' + 'A'.repeat(9e4)], node = { type: 'img', props: { src: 'x' }, __k: null, toString: 1 };
  const back = readBackup(JSON.stringify({ app: 'fitness-tracker', version: 3, prof: { fav: [node, ['a'], 'ASC001', 'x'.repeat(5000)] }, meals: [{ id: 'm', d: '2026-12-01', name: node, thumb: page, items: [{ n: node, u: node, code: [1], g: 5 }] }], days: [], foods: [{ code: 'my-1', n: node, brand: [node] }], combos: [{ id: 'c', name: [['x']] }], runs: [{ id: 'r', t: 1.7e12, name: node, note: node, ext: node, line: ['0 0 1 1'] }] }));
  const texts = [back.meals[0].name, back.meals[0].thumb, back.meals[0].items[0].n, back.meals[0].items[0].u, back.meals[0].items[0].code, back.foods[0].n, back.foods[0].brand ?? '', back.combos[0].name, back.runs[0].name, back.runs[0].note ?? '', back.runs[0].line ?? '', ...back.prof.fav];
  assert.deepEqual(texts.filter(x => typeof x !== 'string'), []); assert.equal(back.meals[0].thumb, ''); assert.deepEqual(back.prof.fav, ['ASC001']);
  const sly = readBackup('{"app":"fitness-tracker","version":3,"meals":[{"id":"a","d":"2026-12-01","__proto__":{"bad":1},"items":[]}],"prof":{"__proto__":{"theme":"dark","bad":1},"constructor":{"prototype":{"bad":1}}}}'); assert.equal({}.bad, undefined); assert.equal(sly.prof.bad, undefined);
});
test('a backup from Calorie Tracker can be restored here', () => {
  const { runs, tracks, ...old } = everything(), back = readBackup(JSON.stringify({ ...old, app: 'calorie-tracker', version: 2 })); assert.equal(back.app, 'fitness-tracker'); assert.deepEqual([back.meals, back.foods, back.runs, back.tracks], [old.meals, old.foods, [], []]);
  assert.throws(() => readBackup(JSON.stringify({ ...old, app: 'calorie-tracker', version: 3 })), /newer version/);
});

test('files that are not backups are refused, with what to do instead', () => {
  const says = (text, words) => assert.throws(() => readBackup(text), e => words.test(e.message), text.slice(0, 40));
  for (const text of ['', 'hello', '[]', 'null', '42', '{"meals":[]}', '{"app":"sleeplens","meals":[]}', '{"app":"fitness-tracker"}', packBackup(everything()).slice(0, -40)]) says(text, /isn’t a backup.*fitness-tracker-backup-/);
  says(mealsCsv(everything().meals), /spreadsheet/);
  says('\ufeff' + daysCsv(everything().days), /spreadsheet/);
  says(JSON.stringify({ ...everything(), version: 4 }), /newer version/);
});

test('a backup is described in one sentence', () => {
  const of = (m, d, f, c, saved) => describe({ meals: Array(m), days: Array(d), foods: Array(f), combos: Array(c), saved });
  assert.equal(of(212, 40, 6, 0, `${year}-12-20T08:00:00Z`), '212 meals, 40 days of water, weight and pulse, 6 foods, saved on 20 December');
  assert.equal(of(1, 1, 1, 1, '2019-03-05T08:00:00Z'), '1 meal, 1 day of water, weight and pulse, 1 food, 1 saved meal, saved on 5 March 2019');
  assert.equal(of(1234, 0, 0, 0, ''), '1,234 meals');
  assert.equal(of(0, 0, 0, 0, `${year}-01-02T08:00:00Z`), 'Settings only, saved on 2 January');
  assert.equal(contents({}), ''); assert.equal(contents({ runs: [{ type: 'run' }, { type: 'walk' }, { type: 'run' }] }), '2 runs, 1 walk');
});

test('the file name carries the local date', () => {
  assert.match(backupName(), /^fitness-tracker-backup-\d{4}-\d\d-\d\d\.json$/);
  assert.ok(isDate(backupName().slice(23, 33)));
  assert.equal(backupName('2026-12-20'), 'fitness-tracker-backup-2026-12-20.json');
});

test('text cells are quoted and can’t run as formulas', () => {
  assert.equal(cell('Dal, "tadka"'), '"Dal, ""tadka"""');
  assert.equal(cell('two\nlines'), '"two\nlines"');
  for (const bad of ['=HYPERLINK("http://x")', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) assert.ok(cell(bad).startsWith(`"'${bad[0]}`), JSON.stringify(bad));
  for (const bad of [' =1+1', '\n=1+1', '\u00a0@x', '＝1+1', '＋1', '－1', '＠x']) assert.ok(cell(bad).startsWith(`"'${bad[0]}`), JSON.stringify(bad));
  assert.equal(cell('Dal;=1+1;-2'), `"Dal;'=1+1;'-2"`, 'where lists are split at semicolons'); assert.equal(cell('\0=1'), `"'=1"`);
  assert.equal(cell('Rice = lunch'), '"Rice = lunch"');
  assert.equal(cell(undefined), '""');
});

test('meals become one line for each food, oldest first', () => {
  const [head, ...rows] = mealsCsv(everything().meals.reverse()).split('\n');
  assert.equal(head, 'date,meal,meal_name,food,grams,source,energy_kcal,protein_g,carbs_g,fat_g,fibre_g,sugars_g,saturated_fat_g,calcium_mg,iron_mg,magnesium_mg,potassium_mg,sodium_mg,zinc_mg,phosphorus_mg,vitamin_a_ug,vitamin_c_mg,folate_ug,thiamine_mg,riboflavin_mg,niacin_mg,vitamin_b6_mg');
  assert.equal(rows.length, 3);
  assert.ok(rows[0].startsWith('2026-12-19,Lunch,"दही और sabzi","Curd, plain (Dahi)",150,'));
  assert.ok(rows[1].includes(',90,"AI estimate",0.45,'));   // 0.5 kcal per 100 g in 90 g
  assert.ok(rows[2].startsWith('2026-12-20,Dinner,"Dal"'));
  assert.equal(rows[0].split('150,')[1].split(',').length, 1 + K.length);
});

test('water, weight, steps and pulse become one line for each day, with gaps left empty', () => {
  assert.equal(daysCsv(everything().days.reverse()), 'date,water_ml,weight_kg,steps,resting_heart_rate\n2026-12-19,1750,,,\n2026-12-20,500,58.2,8123,59');
});
test('runs and walks become one line each', () => {
  const [head, one, two] = runsCsv(everything().runs.reverse()).split('\n'); assert.ok(head.startsWith('date,start,type,name,distance_km,moving_s,elapsed_s,pace_s_per_km')); assert.match(one, /^\d{4}-\d\d-\d\d,\d\d:\d\d,run,"कब्बन पार्क",2\.\d+,/); assert.match(two, /,walk,"",3,2100,2100,700,,120,,,,typed$/);
});
