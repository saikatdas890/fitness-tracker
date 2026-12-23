/* Barcodes, Open Food Facts answers, typed labels and recipes. Run with: node --test tests/ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkDigit, readBar, barTrouble, serving, fromFacts, fromLabel, toLabel, doubt, cook, LABEL } from '../js/pack.js';
import { K, at } from '../js/nutrition.js';
import { cleanFood } from '../js/model.js';
import { prepareZXingModule, readBarcodes } from '../vendor/zxing.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const val = (food, k) => food.v[at[k]];

/* ---------- barcode numbers ---------- */
test('check digits', () => {
  for (const s of ['8901719101038', '4006381333931', '9638507' + '4', '036000291452', '5449000000996']) assert.equal(checkDigit(s.slice(0, -1)), Number(s.at(-1)), s);
});
test('every way of writing a barcode ends up as one number', () => {
  assert.equal(readBar('8901719101038'), '8901719101038');
  assert.equal(readBar(' 8 901719 101038 '), '8901719101038');
  assert.equal(readBar('8-901719-101038'), '8901719101038');
  assert.equal(readBar(8901719101038), '8901719101038');
  assert.equal(readBar('96385074'), '96385074');
  assert.equal(readBar('036000291452'), '0036000291452');       // UPC-A is EAN-13 with a leading 0
  assert.equal(readBar('0036000291452'), '0036000291452');
});
test('UPC-E is unfolded, for each of its four patterns', () => {
  assert.equal(readBar('04252614', 'upc_e'), '0042100005264');
  assert.equal(readBar('01234531', 'upc_e'), '0' + '01230000045' + checkDigit('01230000045'));
  assert.equal(readBar('01234543', 'upc_e'), '0' + '01234000005' + checkDigit('01234000005'));
  assert.equal(readBar('01234565', 'UPCE'), '0012345000065');
  assert.equal(readBar('04252614'), '0042100005264');            // typed: not a valid EAN-8, so it must be UPC-E
});
test('wrong or impossible numbers are refused', () => {
  for (const s of ['8901719101039', '036000291453', '96385075', '890171910103', '123', '', null, undefined, '00000000', '0000000000000', '89017191010381', 'abcdefgh']) assert.equal(readBar(s), '', String(s));
  assert.equal(readBar('19010008', 'upc_e'), '');                // number system 1: half of an 890... code
  assert.equal(readBar('96385074', 'upc_e'), '');
});
test('typed numbers get a reason', () => {
  assert.equal(barTrouble('8901719101038'), '');
  assert.equal(barTrouble('89017191010'), 'length');
  assert.equal(barTrouble('8901791101038'), 'digit');            // two digits swapped
});

/* ---------- the barcode reader in vendor/ ---------- */
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const flip = s => s.replace(/./g, b => 1 - b), R = L.map(flip), G = R.map(s => [...s].reverse().join(''));
const EAN = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const UPCE = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'];
const half = (digits, sides) => [...digits].map((d, i) => (sides[i] === 'L' ? L : G)[d]).join('');
const right = digits => [...digits].map(d => R[d]).join('');
const bars = code => code.length === 13 ? '101' + half(code.slice(1, 7), EAN[code[0]]) + '01010' + right(code.slice(7)) + '101'
  : code.startsWith('e') ? '101' + half(code.slice(2, 8), UPCE[code[8]]) + '010101'
  : '101' + half(code.slice(0, 4), 'LLLL') + '01010' + right(code.slice(4)) + '101';
/* a barcode on a grey table; cut: how much of its width is in the picture */
function picture(code, { px = 3, dark = 20, light = 240, cut = 1 } = {}) {
  const b = bars(code), width = 640, height = 240, data = new Uint8ClampedArray(width * height * 4).fill(255), end = Math.round((b.length * cut) * px);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = Math.floor((x - 60) / px), on = y > 50 && y < 190, label = on && x > 20 && x < 60 + Math.min(end, b.length * px + 40);
    data.fill(label ? (b[i] === '1' && i >= 0 ? dark : light) : 150, (y * width + x) * 4, (y * width + x) * 4 + 3);
  }
  return { data, width, height, colorSpace: 'srgb' };
}
test('the vendored reader decodes drawn barcodes', async () => {
  prepareZXingModule({ overrides: { wasmBinary: readFileSync(new URL('../vendor/zxing.wasm', import.meta.url)).buffer } });
  const read = async image => (await readBarcodes(image, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryInvert: false }))[0];
  for (const [code, want] of [['8901719101038', '8901719101038'], ['96385074', '96385074'], ['0036000291452', '0036000291452'], ['e04252614', '0042100005264']]) {
    for (const look of [{}, { px: 2 }, { dark: 110, light: 160 }]) { const hit = await read(picture(code, look)); assert.equal(hit?.text, want, code + JSON.stringify(look)); assert.equal(readBar(hit.text, 'EAN13'), want); }
  }
  assert.equal(await read(picture('8901719101039')), undefined);  // wrong check digit
  assert.equal(await read(picture('8901719101038', { cut: .3 })), undefined);
});

/* ---------- servings ---------- */
test('servings as people write them', () => {
  const is = (text, u, ug, grams) => assert.deepEqual(serving(text, grams), { u, ug }, text);
  is('2 biscuits (15 g)', 'biscuit', 7.5); is('15 g (2 biscuits)', 'biscuit', 7.5); is('1 serving = 2 biscuits (15 g)', 'biscuit', 7.5);
  is('1 packet (70g)', 'packet', 70); is('1 Pkt. 70 gm', 'packet', 70); is('two slices (56 grams)', 'slice', 28); is('2 tbsp (30 g)', 'tablespoon', 15);
  is('1 glass (200 ml)', 'glass', 200); is('250ml', 'serving', 250); is('0,25 l', 'serving', 250); is('30 g', 'serving', 30); is('3 pieces/30 g', 'piece', 10);
  is('30', 'serving', 30, 30); is('2 biscuits', 'biscuit', 7.5, '15'); is('1 cup (240 ml) 30 g', 'cup', 30);
  is('1/2 cup (50 g)', 'serving', 50); is('½ cup (50 g)', 'serving', 50); is('1.5 cups (300 g)', 'serving', 300);
  is('About 12 chips (28 g)', 'serving', 28); is('2 galletas (30 g)', 'serving', 30); is('10 biscuits (20 g)', 'serving', 20);   // 2 g each is too small to count in
});
test('servings without a believable weight', () => {
  for (const [text, grams] of [['', undefined], [null, null], ['1 biscuit', undefined], ['0 g', 0], ['30 mg', undefined], ['abc', 'abc'], ['', -5], ['', 90000], ['25 kg', undefined]]) assert.equal(serving(text, grams), null, `${text} ${grams}`);
});

/* ---------- Open Food Facts ---------- */
const answer = (product, status = 1) => ({ code: '8901719101038', status, product });
const PARLE = { code: '8901719101038', product_name: 'Parle-G Original Gluco Biscuits', product_name_en: '', brands: 'Parle, Parle Products', quantity: '70 g', serving_size: '4 biscuits (22 g)', serving_quantity: 22,
  nutriments: { 'energy-kcal_100g': 454, energy_100g: 1900, proteins_100g: 6.7, carbohydrates_100g: 77.3, sugars_100g: 25.5, fat_100g: 13, 'saturated-fat_100g': 6, fiber_100g: 1.9, sodium_100g: .281, calcium_100g: .076, iron_100g: .0054 } };

test('a well filled-in product', () => {
  const { food, ready, drink } = fromFacts(answer(PARLE), '8901719101038');
  assert.equal(ready, true); assert.equal(drink, false);
  assert.deepEqual([food.n, food.brand, food.bar, food.u, food.ug, food.kind], ['Parle-G Original Gluco Biscuits', 'Parle', '8901719101038', 'biscuit', 5.5, 'pack']);
  assert.deepEqual(['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'na', 'ca', 'fe'].map(k => val(food, k)), [454, 6.7, 77.3, 13, 1.9, 25.5, 6, 281, 76, 5.4]);
  assert.deepEqual(food.label, { per: 100, has: ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'ca', 'fe', 'na'] });
  assert.equal(food.v.length, K.length); assert.equal(val(food, 'vc'), 0);
  assert.equal(doubt({ ...food }), null);
});
test('unknown products', () => {
  for (const j of [{ code: '1', status: 0, status_verbose: 'product not found' }, { status: 0, product: {} }, { status: 'failure', product: PARLE }, null, undefined, '', 'oops', [], {}, answer(null), answer('x'), answer([]), answer({}), answer({ code: '1', nutriments: [] })]) assert.equal(fromFacts(j, '1'), null, JSON.stringify(j));
});
test('energy in kJ only, in either field', () => {
  near(val(fromFacts(answer({ product_name: 'Oats', nutriments: { energy_100g: 1590 } })).food, 'kcal'), 380, .1);
  near(val(fromFacts(answer({ product_name: 'Oats', nutriments: { 'energy-kj_100g': '1590' } })).food, 'kcal'), 380, .1);
  near(val(fromFacts(answer({ product_name: 'Oats', nutriments: { 'energy-kcal_100g': 1590 } })).food, 'kcal'), 380, .1);                         // kJ typed as kcal
  near(val(fromFacts(answer({ product_name: 'Oats', nutriments: { 'energy-kcal_100g': 1590, energy_100g: 6652.6 } })).food, 'kcal'), 380, .1);   // and then converted again
  assert.equal(val(fromFacts(answer({ product_name: 'Ghee', nutriments: { 'energy-kcal_100g': 900, fat_100g: 99.9 } })).food, 'kcal'), 900);
  near(val(fromFacts(answer({ product_name: 'Oats', nutriments: { 'energy-kcal_100g': 0, energy_100g: 1590 } })).food, 'kcal'), 380, .1);   // a 0 that was only left empty
  assert.equal(val(fromFacts(answer({ product_name: 'Diet cola', nutriments: { 'energy-kcal_100g': 0, energy_100g: 0 } })).food, 'kcal'), 0);
});
test('salt stands in for sodium', () => {
  near(val(fromFacts(answer({ product_name: 'Namkeen', nutriments: { salt_100g: 1.5 } })).food, 'na'), 600);
  near(val(fromFacts(answer({ product_name: 'Namkeen', nutriments: { salt_100g: 1.5, sodium_100g: .59 } })).food, 'na'), 590);
  assert.ok(fromFacts(answer({ product_name: 'Namkeen', nutriments: { salt_100g: 0 } })).food.label.has.includes('na'));
});
test('missing and absurd values are unknown, not zero', () => {
  const { food, ready } = fromFacts(answer({ product_name: 'Odd', nutriments: { 'energy-kcal_100g': -5, proteins_100g: 700, carbohydrates_100g: 'n/a', fat_100g: null, sugars_100g: '', fiber_100g: NaN, sodium_100g: 450, calcium_100g: 120, iron_100g: 4, 'vitamin-c_100g': { a: 1 }, potassium_100g: true } }));
  assert.equal(ready, false); assert.deepEqual(food.label.has, []); assert.ok(food.v.every(x => x === 0));
});
test('numbers as text', () => {
  const { food } = fromFacts(answer({ product_name: 'Text', nutriments: { 'energy-kcal_100g': '454', energy_100g: '1,900', proteins_100g: ' 6,7 ', carbohydrates_100g: '77.30' } }));
  assert.deepEqual([val(food, 'kcal'), val(food, 'p'), val(food, 'c')], [454, 6.7, 77.3]);
});
test('calories of 0 next to real macros mean nobody filled them in', () => {
  assert.equal(fromFacts(answer({ product_name: 'Chips', nutriments: { 'energy-kcal_100g': 0, proteins_100g: 7, carbohydrates_100g: 50, fat_100g: 35 } })).ready, false);
  const water = fromFacts(answer({ product_name: 'Water', quantity: '1 l', nutriments: { 'energy-kcal_100g': 0, proteins_100g: 0 } }));
  assert.equal(water.ready, true); assert.ok(water.drink); assert.deepEqual(water.food.label.has, ['kcal', 'p']);
});
test('values given only per serving', () => {
  const { food } = fromFacts(answer({ product_name: 'Bar', serving_size: '1 bar (40 g)', nutriments: { 'energy-kcal_serving': 180, proteins_serving: 8, sodium_serving: .1 } }));
  assert.deepEqual([food.u, food.ug, val(food, 'kcal'), val(food, 'p'), val(food, 'na')], ['bar', 40, 450, 20, 250]);
  assert.deepEqual(fromFacts(answer({ product_name: 'Bar', nutriments: { 'energy-kcal_serving': 180 } })).food.label.has, []);   // per serving of unknown size
});
test('parts larger than the whole are dropped', () => {
  const { food } = fromFacts(answer({ product_name: 'Juice', nutriments: { 'energy-kcal_100g': 50, carbohydrates_100g: 12, sugars_100g: 90, fat_100g: 1, 'saturated-fat_100g': 4 } }));
  assert.deepEqual(food.label.has, ['kcal', 'c', 'f']);
});
test('drinks count 1 ml as 1 g', () => {
  const cola = fromFacts(answer({ product_name: 'Cola', quantity: '250 ml', serving_size: '1 can (250 ml)', nutriments: { 'energy-kcal_100g': 42 } }));
  assert.deepEqual([cola.food.u, cola.food.ug, cola.drink], ['can', 250, true]);
  assert.deepEqual(fromFacts(answer({ product_name: 'Juice', quantity: '200ml', nutriments: {} })).food.u, 'pack');
});
test('the amount to start with', () => {
  const of = p => { const { u, ug } = fromFacts(answer({ product_name: 'x', ...p })).food; return [u, ug]; };
  assert.deepEqual(of({ quantity: '52 g' }), ['packet', 52]); assert.deepEqual(of({ quantity: '6 x 30 g' }), ['packet', 30]);
  assert.deepEqual(of({ quantity: '1 kg' }), ['100 g', 100]); assert.deepEqual(of({}), ['100 g', 100]);
  assert.deepEqual(of({ serving_size: '100g', quantity: '70 g' }), ['packet', 70]); assert.deepEqual(of({ serving_size: '100g' }), ['100 g', 100]);
});
test('names', () => {
  const name = p => fromFacts(answer({ nutriments: { 'energy-kcal_100g': 1 }, ...p })).food;
  assert.equal(name({ product_name: 'पारले-जी', product_name_en: 'Parle-G' }).n, 'Parle-G');
  assert.equal(name({ product_name: 'पारले-जी', product_name_en: ' ' }).n, 'पारले-जी');
  assert.equal(name({ product_name: 'Haldiram&#39;s  Aloo &amp; Bhujia&nbsp;' }).n, 'Haldiram’s Aloo & Bhujia');
  assert.equal(name({ product_name: 'MTR RAVA IDLI MIX' }).n, 'MTR Rava Idli Mix'); assert.equal(name({ product_name: 'KFC' }).n, 'KFC');
  const bare = fromFacts(answer({ brands: 'Amul', nutriments: { 'energy-kcal_100g': 60 } })); assert.equal(bare.ready, false); assert.equal(bare.food.n, ''); assert.equal(bare.food.brand, 'Amul');
});

/* ---------- labels typed in by hand ---------- */
test('a label comes back exactly as it was typed', () => {
  const pick = l => l[Math.floor(rnd() * l.length)]; let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const ug = pick([7.5, 15, 22, 30, 33.3, 70, 100, 250]), per = pick([1, 100]), salt = rnd() < .3;
    const values = Object.fromEntries(LABEL.map(k => [k, k !== 'kcal' && rnd() < .3 ? null : Math.round(rnd() * 10 ** pick([1, 2, 4])) / pick([1, 10, 100])]));
    const { v, label } = fromLabel({ values, per, ug, salt }), saved = JSON.parse(JSON.stringify({ ug, v, label }));
    assert.deepEqual(toLabel(saved), { per, salt, values });
  }
});
test('typed values are stored per 100 g', () => {
  const values = { kcal: 140, p: 2, c: 18, f: 6.5, na: 180 }, one = fromLabel({ values, per: 1, ug: 28 }), hundred = fromLabel({ values, per: 100, ug: 28 });
  near(one.v[at.kcal], 500); near(one.v[at.na], 642.857, .001); assert.equal(hundred.v[at.kcal], 140);
  assert.deepEqual(one.label, { per: 1, has: ['kcal', 'p', 'c', 'f', 'na'] });
  near(fromLabel({ values: { kcal: 1, na: 1.5 }, per: 100, ug: 30, salt: true }).v[at.na], 600);
});
test('editing keeps vitamins the form does not show', () => {
  const { food } = fromFacts(answer({ ...PARLE, nutriments: { ...PARLE.nutriments, 'vitamin-c_100g': .012 } })), form = toLabel(food);
  const { v, label } = fromLabel({ ...form, ug: 11, values: { ...form.values, p: 7, fe: null } }, food);
  assert.equal(v[at.vc], 12); assert.equal(v[at.p], 7); assert.equal(v[at.fe], 0); assert.ok(label.has.includes('vc')); assert.ok(!label.has.includes('fe'));
});
test('foods saved without a label record can still be edited', () => {
  const v = K.map(() => 0); v[at.kcal] = 200; v[at.p] = 10;
  assert.deepEqual(toLabel({ ug: 50, v }), { per: 1, salt: false, values: { kcal: 100, p: 5, c: null, f: null, fib: null, sug: null, sfa: null, na: null, ca: null, fe: null } });
});

/* ---------- questions about a label ---------- */
const ask = (values, per = 100, ug = 30) => doubt({ u: 'packet', ug, ...fromLabel({ values, per, ug }) })?.what ?? null;
test('labels that add up raise no question', () => {
  assert.equal(ask({ kcal: 454, p: 6.7, c: 77.3, f: 13 }), null);
  assert.equal(ask({ kcal: 900, p: 0, c: 0, f: 100 }), null);
  assert.equal(ask({ kcal: 0, p: 0, c: 0, f: 0 }), null);
  assert.equal(ask({ kcal: 190, p: 2, c: 85, f: 1, fib: 80 }), null);     // isabgol: almost all of its carbs are fibre
  assert.equal(ask({ kcal: 20, p: 1, c: 5, f: .2 }), null);               // small differences on small numbers
  assert.equal(ask({ kcal: 454 }), null); assert.equal(ask({ kcal: 454, p: 7 }), null);   // not finished yet
});
test('labels that do not add up', () => {
  assert.equal(ask({ kcal: 100, p: 6.7, c: 77.3, f: 13 }), 'sum'); assert.equal(ask({ kcal: 700, p: 6.7, c: 77.3, f: 13 }), 'sum');
  assert.equal(ask({ kcal: 100, f: 60 }), 'sum');                          // fat alone is already more than the calories
  assert.equal(ask({ kcal: 1900, p: 6.7, c: 77.3, f: 13 }), 'energy');
  assert.equal(ask({ kcal: 454, p: 6.7, c: 77.3, f: 13 }, 1, 22), 'basis');
  assert.equal(ask({ kcal: 40, p: 2, c: 20, f: 4 }, 1, 22), 'weight');     // 26 g in 22 g, and the calories don't fit 100 g either
  assert.equal(ask({ kcal: 454 }, 1, 22), 'energy');
  assert.equal(ask({ kcal: 500, p: 60, c: 70, f: 10 }), 'weight');
  assert.equal(ask({ kcal: 60, p: 0, c: 14, f: 0, sug: 20 }), 'sugars'); assert.equal(ask({ kcal: 97, p: 0, c: 15, f: 4, sfa: 9 }), 'fat');
});
test('questions use the numbers on the label', () => {
  const { text } = doubt({ u: 'packet', ug: 30, ...fromLabel({ values: { kcal: 40, p: 2, c: 20, f: 4 }, per: 1, ug: 30 }) });
  assert.match(text, /about 124 kcal, but calories say 40\./); assert.match(text, /\?$/);
});

/* ---------- recipes ---------- */
const part = (g, v) => ({ g, v: K.map(k => v[k] ?? 0) });
test('a recipe from its parts', () => {
  const dal = [part(200, { kcal: 340, p: 24, fe: 6 }), part(15, { kcal: 900, f: 100 }), part(600, {})];
  const pot = cook(dal, 4);
  near(pot.pot[0], 815); near(pot.raw, 815); near(pot.ug, 203.75); near(pot.each[0], 203.75); near(pot.v[0], 100);
  const boiled = cook(dal, 4, 700);                                       // water boiled off
  near(boiled.each[0], pot.each[0]); near(boiled.ug, 175); near(boiled.v[0] * boiled.ug / 100, pot.each[0]);
  assert.ok(boiled.v[0] > pot.v[0]);
});
test('an empty pot', () => { const e = cook([]); assert.ok(e.v.every(x => x === 0)); assert.equal(e.ug, 0); });

test('a saved food keeps its label', () => {
  const { food } = fromFacts(answer(PARLE), '8901719101038'), saved = cleanFood('my-1', JSON.parse(JSON.stringify(food)));
  assert.deepEqual(saved.label, food.label); assert.deepEqual(toLabel(saved), toLabel(food));
  assert.deepEqual(cleanFood('my-2', { n: 'x', label: { per: '7', salt: 'yes', has: ['kcal', 'magic', 3] } }).label, { per: 1, salt: 1, has: ['kcal'] });
  assert.equal(cleanFood('my-3', { n: 'x' }).label, undefined);
});
test('very long texts, which anyone can write at Open Food Facts, don’t freeze the app', () => {
  const long = '1'.repeat(3e5), t = performance.now(), { food } = fromFacts({ status: 1, product: { product_name: 'A&amp;B ' + 'x'.repeat(1e5), brands: ' '.repeat(3e5), quantity: long, serving_size: long, serving_quantity: long, nutriments: { 'energy-kcal_100g': 100, proteins_100g: long, carbohydrates_100g: { a: 1 } } } }, '8901234567890');
  assert.ok(performance.now() - t < 500); assert.ok(food.n.startsWith('A&B x') && food.n.length <= 200); assert.equal(food.v[1], 0);
});
