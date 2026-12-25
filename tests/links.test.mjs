/* The food graph in js/links.js: what goes with a food, what is like it, and which foods an AI is told about */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { F, byCode, everyday, isRaw, itemOf, loadFoods, setCustomFoods, short } from '../js/foods.js';
import { PLATES, alike, goesWith, named, shortlist, together } from '../js/links.js';
import { lowIn } from '../js/insights.js';
import { MIC, at, targets } from '../js/nutrition.js';
import { UNNAMED, habits } from '../js/plate.js';
import { mealOf, offered, prompt } from '../js/reader.js';

await loadFoods(JSON.parse(readFileSync(new URL('../foods.json', import.meta.url))));
const item = (name, q) => itemOf(named(name), q), names = list => list.map(i => short(i.n)), t = targets({ sex: 'f', age: 30, wt: 60 });
const day = 864e5, meal = (n, slot, ...items) => ({ d: `2026-01-${String(30 - n).padStart(2, '0')}`, t: Date.UTC(2026, 0, 30 - n), slot, items });
const known = meals => ({ last: habits(meals).last, own: together(meals) });

test('typical plates are made of foods on the list', () => {
  for (const plate of PLATES) {
    const [these, those, more] = plate.split(': '); assert.ok(those && !more, plate);
    for (const name of [...these.split(', '), ...those.split(', ')]) { const f = named(name); assert.ok(f, `${name} is not on the food list`); assert.ok(!isRaw(f) || ['Ghee', 'Butter', 'Jaggery', 'Peanut butter', 'Apple jam'].includes(name), `${name} is an ingredient`); }
  }
});
test('typical plates help whoever has not logged much', () => {
  assert.deepEqual(names(goesWith([item('Idli')])), ['Sambar', 'Coconut chutney', 'Tomato chutney', 'Filter coffee']); assert.deepEqual(names(goesWith([item('Idli'), item('Sambar')])), ['Coconut chutney', 'Tomato chutney', 'Filter coffee']);
  assert.deepEqual(goesWith([]), []); assert.deepEqual(goesWith([item('Cola')]), []); assert.equal(goesWith([item('Chapati')], { n: 2 }).length, 2);
  const thali = names(goesWith([item('Chapati'), item('Mixed dal')], { n: 20 })); assert.ok(thali.includes('Curd, plain') && !thali.includes('Boiled rice') && !thali.includes('Dal tadka'), 'one kind of bread or rice and one dal are enough');
  for (const f of everyday()) for (const i of goesWith([itemOf(f)], { n: 50 })) { const g = byCode.get(i.code); assert.ok(g.diet <= f.diet && g !== f && i.g > 0, `${short(f.n)}: ${short(g.n)}`); }
  assert.ok(names(goesWith([item('Boiled rice')], { last: new Map([['ASC240', item('Chicken curry')]]), n: 50 })).includes('Fish curry')); assert.ok(goesWith([item('Boiled rice')], { last: new Map([['ASC240', item('Chicken curry')]]), diet: 'veg', n: 50 }).every(i => byCode.get(i.code).diet === 0));
});
test('what somebody eats together comes first, in their usual amount', () => {
  const chutney = item('Peanut chutney', 3), meals = [1, 2, 3].flatMap(n => [meal(n, 'Breakfast', item('Idli')), meal(n, 'Breakfast', chutney)]);   // one meal, logged in two parts
  const [first, second] = goesWith([item('Idli')], known(meals)); assert.equal(first.code, chutney.code); assert.equal(first.g, chutney.g); assert.equal(short(second.n), 'Sambar');
  assert.deepEqual(names(goesWith([item('Idli')], known([...meals, ...[4, 5].map(n => meal(n, 'Breakfast', item('Idli'), chutney))]))), ['Peanut chutney'], 'five times, and it is known what goes with it');
  assert.equal(short(goesWith([item('Idli')], known([meal(1, 'Breakfast', item('Idli'), item('Banana'))]))[0].n), 'Sambar', 'once is no habit'); assert.equal(short(goesWith([item('Idli')], known([1, 2].flatMap(n => [meal(n, 'Breakfast', item('Idli')), meal(n, 'Dinner', item('Banana'))])))[0].n), 'Sambar', 'another meal of the same day does not count');
  const guess = { n: 'Aunt’s podi', g: 10, src: 'ai', v: F[0].v.map(() => 1) }, plain = { n: UNNAMED, g: 100, src: 'me', v: F[0].v.map(() => 0) };
  assert.deepEqual(names(goesWith([item('Idli')], known([1, 2, 3, 4, 5].map(n => meal(n, 'Breakfast', item('Idli'), guess, plain))))), ['Aunt’s podi'], 'estimates count too, plain calories do not');
  const old = known([1, 2, 3, 4, 5].map(n => meal(n, 'Lunch', item('Boiled rice'), item('Chicken curry'), guess)));
  assert.deepEqual(names(goesWith([item('Boiled rice')], old)).sort(), ['Aunt’s podi', 'Chicken curry']); assert.deepEqual(names(goesWith([item('Boiled rice')], { ...old, diet: 'veg' })), ['Aunt’s podi'], 'who eats vegetarian now is not offered the meat of before, and keeps their own foods');
  const { own } = known(Array.from({ length: 40 }, (_, n) => ({ ...meal(1, 'Lunch', item('Boiled rice'), item(n < 20 ? 'Sambar' : 'Mixed dal')), d: 'x' + n, t: -n * day }))); assert.equal(own.get(named('Boiled rice').code).times, 20); assert.ok(!own.get(named('Boiled rice').code).with.has(named('Mixed dal').code), 'only the latest twenty count');
});
test('similar foods are of the same kind, about as filling, and have clearly more', () => {
  const one = (f, i) => f.v[i] * f.ug / 100; let some = 0;
  for (const f of everyday()) for (const [k] of MIC) for (const g of alike(f, k, { least: t[k] * .05 })) {
    some++; const at_ = `${short(f.n)}: ${short(g.n)}, ${k}`; assert.ok(g !== f && g.cat === f.cat && g.diet <= f.diet && !isRaw(g), at_); assert.ok(Math.abs(one(g, 0) - one(f, 0)) <= Math.max(25, one(f, 0) * .35), at_); assert.ok(one(g, at[k]) >= one(f, at[k]) * 1.3 && one(g, at[k]) - one(f, at[k]) >= t[k] * .05 - 1e-9, at_);
  }
  assert.ok(some > 1000); assert.ok(alike(named('Chapati'), 'ca').some(f => /Ragi/.test(f.n))); assert.ok(alike(named('Egg curry'), 'fe', { diet: 'veg' }).every(f => f.diet === 0));
});
test('what the last days were low in needs a few days that say something', () => {
  const d = (n, ...items) => ({ d: `2026-01-0${n}`, sum: items.reduce((a, i) => a.map((x, j) => x + i.v[j] * i.g / 100), F[0].v.map(() => 0)), meals: [{ slot: 'Lunch', items }] }), rice = [1, 2, 3].map(n => d(n, item('Boiled rice', 4), item('Curd', 2)));
  assert.ok(lowIn(rice, t).includes('fe') && lowIn(rice, t)[0] !== 'ca'); assert.deepEqual(lowIn(rice.slice(1), t), []); const pack = { n: 'Bar', g: 100, v: F[0].v.map((x, i) => i < 4 ? 100 : 0) }; assert.deepEqual(lowIn([1, 2, 3, 4].map(n => d(n, pack)), t), [], 'packs come without vitamins, which does not mean that there are none');
});

/* ---------- what an AI is told ---------- */
test('only the foods that a meal can be go to an AI', () => {
  const size = (text, photos) => prompt(text, photos).length, codes = text => new Set(offered(text).map(f => f.code));
  assert.ok(size('', 1) < 7000 && size('2 rotis with dal, sabzi and some curd', 0) < 8000, 'the whole list made this 36,000 characters'); assert.deepEqual(offered(''), everyday().filter(f => !isRaw(f) || offered('').includes(f)));
  for (const f of F.filter((f, i) => i % 23 === 0 && !isRaw(f))) assert.ok(codes(`I had 2 ${short(f.n)} and a glass of water at home`).has(f.code), short(f.n));
  for (const [text, ...want] of [['chole bhature and a lassi', 'ASC162', 'ASC143', 'ASC021'], ['panner buter masala', 'ASC222'], ['litti with chokha', 'CT080'], ['दो रोटी और दाल', 'ASC096', 'ASC155'], ['BISI BELE BATH', 'CT057']]) for (const c of want) assert.ok(codes(text).has(c), `${text}: ${c}`);
  setCustomFoods([{ code: 'my1', n: 'Zucchini surprise', u: 'g', ug: 100, v: F[0].v }]); assert.ok(!prompt('zucchini surprise', 0).split('FOOD LIST (id|name)\n')[1].includes('surprise'), 'personal foods stay on the phone'); setCustomFoods([]);
  assert.ok(shortlist('dal '.repeat(500)).length < 200); assert.deepEqual(shortlist('!!! 123'), everyday());
});
test('a dish that was not offered is found by its name', () => {
  const read = (name, f, more = {}) => mealOf({ items: [{ name, id: null, grams: 100, sure: 'high', per100: f?.v, ...more }] }, offered('')).items[0], food = c => byCode.get(c);
  for (const [name, code] of [['Litti Chokha', 'CT080'], ['Paneer Butter Masala', 'ASC222'], ['Gobi Paratha', 'ASC100'], ['Bisi Bele Bath', 'CT057'], ['Kosha Mangsho', 'CT073'], ['Sarson Ka Saag', 'ASC217'], ['Methi Thepla', 'OSR104'], ['Veg Momos', 'CT003'], ['Khandvi', 'CT021']]) { const i = read(name, food(code)); assert.equal(i.code, code, name); assert.equal(i.src, 'db'); assert.equal(i.seen, name); }
  const far = read('Litti Chokha', { v: food('CT080').v.map(x => x * 2) }); assert.equal(far.src, 'ai'); assert.equal(far.code, '', 'twice the calories is another dish');
  const made = F.findIndex(f => f.code === 'CT080'), up = read('Something else', food('ASC096'), { id: made }); assert.equal(up.code, '', 'a number that was never offered is made up'); assert.equal(read('Dal', food('ASC155'), { id: 2 }).code, 'ASC155');
  assert.equal(read('Unknown stew of the house', food('ASC155')).src, 'ai'); assert.throws(() => read('Unknown stew of the house'), { code: 'no_food' }); assert.equal(read('Raw rajma', food('ASC165')).code === 'B020', false, 'and never a raw ingredient');
});
