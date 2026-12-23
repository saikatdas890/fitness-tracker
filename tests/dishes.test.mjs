import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const read = p => JSON.parse(readFileSync(new URL('../' + p, import.meta.url)));
const K = ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'ca', 'fe', 'mg', 'k', 'na', 'zn', 'ph', 'va', 'vc', 'fol', 'b1', 'b2', 'b3', 'b6'];
const { f: rows } = read('tools/dishes/dishes.json'), { dishes, parts } = read('tools/dishes/recipes.json'), foods = read('foods.json');
const list = rows.map(([code, n, u, ug, src, cat, diet, alias, ...v]) => ({ code, n, u, ug, src, cat, diet, alias, v, ...Object.fromEntries(K.map((k, i) => [k, v[i]])) }));
const old = foods.f.filter(r => !/^CT\d/.test(r[0]));   // the table without these dishes, whether or not they have been merged into it

test('every row has the shape foods.json uses', () => {
  const cats = foods.cats.map(c => c[0]);
  for (const d of list) {
    assert.match(d.code, /^CT\d{3}$/);
    assert.ok(d.n && d.u && typeof d.alias === 'string', d.code);
    assert.ok(d.ug > 0 && d.ug <= 500, `${d.n}: ${d.ug} g`);
    assert.equal(d.src, 5); assert.ok(cats.includes(d.cat), `${d.n}: ${d.cat}`); assert.ok([0, 1, 2].includes(d.diet), d.n);
    assert.equal(d.v.length, K.length, d.n);
    for (const x of d.v) assert.ok(Number.isFinite(x) && x >= 0 && Number(x.toPrecision(3)) === x, `${d.n}: ${x}`);
  }
});

test('codes and names are unique and not in the table already', () => {
  const lower = xs => xs.map(x => x.toLowerCase()), codes = list.map(d => d.code), names = lower(list.map(d => d.n));
  assert.equal(new Set(codes).size, codes.length); assert.equal(new Set(names).size, names.length);
  assert.deepEqual(codes.filter(c => old.some(r => r[0] === c)), []);
  assert.deepEqual(names.filter(n => lower(old.map(r => r[1])).includes(n)), []);
});

test('dishes.json is up to date with recipes.json', () => {
  assert.deepEqual(rows.map(r => r.slice(0, 8)), dishes.map(d => [d.code, d.name, d.unit, d.grams, 5, d.cat, d.diet, d.alias]));
  const known = new Set([...Object.keys(parts), ...dishes.map(d => d.code)]);
  for (const r of [...Object.values(parts), ...dishes]) {
    assert.ok(r.why, r.name);
    for (const line of r.in) { const [, code] = line.match(/^-?[\d.]+ (\S+)/) || []; assert.ok(known.has(code) || /^[A-Z]\d{3}$/.test(code), line); }
  }
});

test('energy fits the protein, carbs and fat', () => {
  for (const d of list) { const sum = 4 * d.p + 4 * d.c + 9 * d.f; assert.ok(Math.abs(d.kcal - sum) <= Math.max(1, .1 * sum), `${d.n}: ${d.kcal} kcal, ${sum.toFixed(0)} from macros`); }
});

test('what is left for water is plausible', () => {
  const WET = { drink: [85, 100], soup: [75, 95], dal: [60, 90], veg: [60, 90], rice: [55, 80], bread: [15, 65], sweet: [2, 75], world: [70, 90] };
  for (const d of list) {
    assert.ok(d.sfa <= d.f && d.sug <= d.c + .1, d.n);
    const water = 100 - d.p - d.c - d.f - d.fib, [lo, hi] = WET[d.cat] || [2, 85];
    assert.ok(water >= lo && water <= hi, `${d.n}: ${water.toFixed(0)}% water`);
  }
});

test('one serving has a sensible number of calories', () => {
  const KCAL = { bread: [80, 900], rice: [300, 700], dal: [90, 250], veg: [80, 330], paneer: [200, 400], egg: [250, 450], meat: [50, 500], fish: [80, 200], south: [40, 450], snack: [30, 650], sweet: [80, 400], drink: [0, 130], side: [20, 80], soup: [80, 400], world: [100, 350], bakery: [20, 300] };
  for (const d of list) { const kcal = d.kcal * d.ug / 100, [lo, hi] = KCAL[d.cat]; assert.ok(kcal >= lo && kcal <= hi, `${d.n}: ${kcal.toFixed(0)} kcal in one ${d.u}`); }
});

test('every photo label points to a food that exists', () => {
  const labels = read('tools/dishes/labels.json'), codes = new Set([...list.map(d => d.code), ...old.map(r => r[0])]);
  for (const [n, to] of Object.entries(labels)) assert.ok(to.length && to.every(c => codes.has(c)), n);
  for (const l of read('vision/labels.json').labels) assert.ok(l.c.length || labels[l.n], `${l.n} has no food`);
});

/* the reader runs what it downloads, so it first checks that it is what was published here */
test('the photo reader only runs the files it was made for', () => {
  const worker = readFileSync(new URL('../vision-worker.js', import.meta.url), 'utf8'), { parts, bytes, sha256 } = read('vision/labels.json'), sum = b => createHash('sha256').update(b).digest('hex'), all = kind => Buffer.concat(Array.from({ length: kind === 'model' ? parts : 2 }, (_, i) => readFileSync(new URL(`../vision/${kind}-${i}.bin`, import.meta.url))));
  const runtime = all('runtime'), model = all('model'); assert.equal(worker.match(/RUNTIME = (\d+)/)[1], String(runtime.length)); assert.equal(worker.match(/PROGRAM = '(\w+)'/)[1], sum(gunzipSync(runtime))); assert.equal(model.length, bytes); assert.equal(sum(model), sha256);
  assert.ok(worker.indexOf('sum(run) !== PROGRAM') > 0 && worker.indexOf('sum(run) !== PROGRAM') < worker.indexOf('wasmBinary = run'));
});
