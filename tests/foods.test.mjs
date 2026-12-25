import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { K } from '../js/nutrition.js';
import { F, CATS, POPULAR, SOURCE, amount, byCode, exact, isRaw, itemOf, loadFoods, local, manyOf, measures, portion, search, setCustomFoods, short, sourceOf } from '../js/foods.js';
import { find } from '../js/plate.js';
import { prompt, served } from '../js/reader.js';
import { typed } from '../js/typed.js';
import { suits } from '../js/ideas.js';
import { demoData } from '../js/demo.js';

const file = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url)));
await loadFoods(file);
const val = (f, k) => f.v[K.indexOf(k)], browse = key => F.filter(f => CATS[f.cat][0] === key), first = (q, n = 1) => search(q).slice(0, n).map(f => f.code), name = c => byCode.get(c)?.n || c;

/* ---------- the file ---------- */
test('every row is complete and plausible', () => {
  assert.ok(F.length > 1100); assert.equal(new Set(F.map(f => f.code)).size, F.length); assert.equal(new Set(F.map(f => f.n.toLowerCase())).size, F.length);
  for (const f of F) {
    assert.equal(f.v.length, 21, f.n); assert.ok(f.v.every(x => Number.isFinite(x) && x >= 0), f.n);
    assert.ok(f.ug > 0 && f.u, f.n); assert.ok(CATS[f.cat], f.n); assert.ok([0, 1, 2].includes(f.diet), f.n); assert.ok(SOURCE[f.src], `${f.n}: source ${f.src}`);
    assert.ok(val(f, 'sfa') <= val(f, 'f') + .01, `${f.n}: more saturated fat than fat`);
  }
});
test('calories fit protein, carbs and fat', () => {
  for (const f of F) { if (['E033', 'G532'].includes(f.code)) continue;   // the acid of lemon juice and vinegar has energy too
    const sum = 4 * val(f, 'p') + 4 * val(f, 'c') + 9 * val(f, 'f'); assert.ok(Math.abs(sum - val(f, 'kcal')) <= Math.max(8, .25 * val(f, 'kcal')), `${f.n}: ${val(f, 'kcal')} kcal, ${sum.toFixed(0)} from its parts`); }
});
test('categories: a short list, everyday kinds first, ingredients last', () => {
  assert.ok(CATS.length >= 14 && CATS.length <= 18); assert.equal(CATS[0][0], 'bread'); assert.equal(CATS.at(-1)[0], 'raw');
  for (const [i, [, label]] of CATS.entries()) assert.ok(F.filter(f => f.cat === i).length >= 10, label);
  const kind = { ASC096: 'bread', ASC113: 'rice', ASC155: 'dal', ASC171: 'veg', ASC215: 'paneer', M004: 'egg', ASC240: 'meat', ASC246: 'fish', ASC144: 'south', ASC361: 'snack', L520: 'side', E012: 'fruit', H001: 'fruit', L002: 'drink', ASC348: 'sweet', ASC420: 'bakery', ASC376: 'world', CT108: 'soup', T506: 'raw' };
  for (const [c, k] of Object.entries(kind)) assert.equal(CATS[byCode.get(c).cat][0], k, name(c));
});
test('meat, fish and egg are marked', () => {
  for (const f of F) {
    if (/chicken|mutton|\bfish\b|prawn|keema|\bmeat\b|\bham\b|bacon|salami/i.test(f.n)) assert.equal(f.diet, 2, f.n);
    else if (/\beggs?\b(?!plant)|omelette/i.test(f.n) && !/eggless|without egg|vegetarian egg/i.test(f.n)) assert.ok(f.diet >= 1, f.n);
  }
  for (const c of ['ASC096', 'ASC113', 'ASC155', 'L003', 'ASC215', 'L520', 'L002', 'ASC348', 'I501', 'BFP312', 'ASC427']) assert.equal(byCode.get(c).diet, 0, name(c));
  for (const c of ['ASC092', 'BFP346', 'BFP516']) assert.equal(byCode.get(c).diet, 2, `${name(c)} has meat stock or gelatine`);
});
test('corrected dishes say so', () => {
  assert.match(sourceOf(byCode.get('ASC240')), /chicken fat and salt corrected/); assert.match(sourceOf(byCode.get('ASC361')), /frying oil/); assert.equal(sourceOf(byCode.get('E012')), 'Indian food tables (IFCT 2017)');
  assert.ok(val(byCode.get('ASC361'), 'f') > 10 && val(byCode.get('ASC361'), 'f') < 15, 'samosa');   // a laboratory found 10.9 g, a pack says 12.4 g
  assert.ok(val(byCode.get('ASC241'), 'p') > 22, 'tandoori chicken');
});

/* ---------- names ---------- */
test('short and local names', () => {
  const names = { L520: ['Curd, plain', 'Dahi'], ASC096: ['Chapati', 'Roti'], BFP269: ['Okra fry', 'Bhindi sabzi'], BFP132: ['Eggplant rice', 'Vangi bhat'], ASC205: ['Ghiya Kofta Curry', 'Lauki kofta'], BFP039: ['Semolina upma', 'Suji upma'], ASC272: ['Bottle gourd raita', 'Ghiya ka raita'], ASC222: ['Paneer in butter sauce', 'Paneer butter masala'], ASC165: ['Kidney bean curry', 'Rajma'], BFP144: ['Plain khichdi', ''], BFP447: ['Saunth chutney with ginger', ''], ASC039: ['Mushroom and cheese sandwich (toasted)', ''],
    ASC040: ['Cheese and tomato sandwich (toasted)', 'Cheese aur tamatar ke sandwich'], ASC071: ['White sauce (thin)', ''], BFP604: ['Stuffed bittergourd (dry)', 'Bharwa karela'], ASC098: ['Potato parantha', 'Aloo ka parantha'], ASC144: ['Idli', ''] };
  for (const [c, [s, l]] of Object.entries(names)) { assert.equal(short(byCode.get(c).n), s); assert.equal(local(byCode.get(c).n), l); }
  assert.equal(new Set(F.map(f => short(f.n).toLowerCase())).size, F.length, 'two foods look the same in a list');
});

/* ---------- search ---------- */
const FINDS = {   // typed: the first food
  rice: 'ASC113', chawal: 'ASC113', bhaat: 'ASC113', 'boiled rice': 'ASC113', roti: 'ASC096', chapati: 'ASC096', chapathi: 'ASC096', phulka: 'ASC096', dal: 'ASC155', dhal: 'ASC155', milk: 'L002', doodh: 'L002', egg: 'M004', anda: 'M004', tea: 'ASC001', chai: 'ASC001', coffee: 'ASC002', kaapi: 'CT102',
  curd: 'L520', dahi: 'L520', thayir: 'L520', yoghurt: 'L520', paneer: 'L003', panner: 'L003', panir: 'L003', dosa: 'BFP148', dosai: 'BFP148', idli: 'ASC144', idly: 'ASC144', sabji: 'CT090', sabzi: 'CT090', paratha: 'ASC097', parota: 'ASC097', parotta: 'CT066', naan: 'ASC142', puri: 'ASC107', bread: 'U511',
  'aloo paratha': 'ASC098', 'aloo gobi': 'ASC171', 'gobi aloo': 'ASC171', bhindi: 'BFP269', 'ladies finger': 'BFP269', baingan: 'ASC177', vankaya: 'ASC177', palak: 'CT121', 'palak paneer': 'ASC215', 'matar paneer': 'ASC191', 'paneer butter masala': 'ASC222', rajma: 'ASC165', chole: 'ASC162', 'chana masala': 'ASC162',
  'dal makhani': 'OSR139', kadhi: 'ASC168', sambhar: 'ASC167', khichdi: 'BFP144', pulao: 'ASC114', 'jeera rice': 'BFP134', biriyani: 'ASC123', biryani: 'CT091', 'veg biryani': 'ASC123', 'curd rice': 'ASC126', murgh: 'ASC240', chicken: 'ASC240', 'butter chicken': 'ASC242', mutton: 'BFP194', fish: 'ASC246', omelet: 'M007', 'egg curry': 'BFP240', bhurji: 'CT097',
  poha: 'BFP044', upma: 'BFP039', vada: 'BFP436', 'medu vada': 'BFP436', uttapam: 'BFP152', samosa: 'ASC361', pakora: 'ASC352', dhokla: 'ASC474', 'pani puri': 'CT002', panipuri: 'CT002', golgappe: 'CT002', momos: 'CT003', maggi: 'CT105', noodles: 'ASC134', pizza: 'ASC376', burger: 'ASC375', sandwich: 'BFP455',
  banana: 'E012', kela: 'E012', apple: 'E001', mango: 'E039', orange: 'E047', badam: 'H001', groundnut: 'H012', ghee: 'T506', butter: 'T500', sugar: 'I502', oil: 'T508', cheese: 'L505', lassi: 'ASC021', chaas: 'CT104', 'butter milk': 'CT104', 'nimbu pani': 'ASC008', 'green tea': 'V511', coke: 'V503',
  'gulab jamun': 'ASC348', gulabjamun: 'ASC348', rasgulla: 'BFP392', jalebi: 'CT025', laddu: 'ASC343', kheer: 'ASC282', halwa: 'ASC293', barfi: 'ASC335', 'ice cream': 'I501', biscuit: 'ASC441', salad: 'BFP301', papad: 'CT023', pickle: 'ASC507', sprouts: 'ASC170',
  'chiken curry': 'ASC240', manchuran: 'OSR111', stawberry: 'E063', 'bottle gourd raita': 'ASC272', 'ragi dosa': 'CT112', 'ragi roti': 'CT113', 'ragi mudde': 'CT058', 'double toned milk': 'L002D', turai: 'CT114', 'turai sabzi': 'CT114', 'parle g': 'CT116', 'parle-g': 'CT116', 'glucose biscuit': 'CT116', marie: 'CT117', 'brown rice': 'CT119', 'fried rice': 'CT120', 'moong dal chilla': 'CT111', makhana: 'H503', 'toned milk': 'L002T'
};
test('the food people mean comes first', () => { assert.deepEqual(Object.entries(FINDS).filter(([q, code]) => first(q)[0] !== code).map(([q, code]) => `"${q}" finds ${name(first(q)[0])} before ${name(code)}`), []); });
test('related foods follow', () => {
  assert.deepEqual(first('dosa', 2), ['BFP148', 'ASC146']);
  assert.ok(search('paneer').slice(0, 8).every(f => /paneer/i.test(f.n))); assert.ok(first('chai', 2).includes('CT099')); assert.ok(first('aloo', 6).includes('ASC171') && first('batata', 6).includes('ASC171'));
  assert.deepEqual(first('dal chawal', 2).sort(), ['ASC113', 'ASC155']); assert.ok(search('gobi').slice(0, 10).every(f => /gob|cauli/i.test(f.n)));
});
test('while a word is being typed', () => {
  for (const [q, code] of Object.entries({ ch: 'ASC096', chap: 'ASC096', sam: 'ASC167', samo: 'ASC361', pane: 'L003', 'masala do': 'ASC146', 'chicken bir': 'CT091', 'aloo go': 'ASC171', 'gulab ja': 'ASC348', bana: 'E012' })) assert.ok(first(q, 3).includes(code), `"${q}" finds ${first(q, 3).map(name)}`);
});
test('nothing typed, and nothing found', () => { assert.equal(search('').length, F.length); assert.equal(search('  ').length, F.length); assert.equal(search('xyzzy').length, 0); assert.deepEqual(search('?!'), []); assert.ok(search('a').length > 50); assert.equal(search('rice', [byCode.get('E012')]).length, 0); });
test('your own foods are found', () => {
  setCustomFoods([{ code: 'my-1', n: 'Mum’s rajma', brand: '', u: 'bowl', ug: 200, v: F[0].v, kind: 'recipe' }, { code: 'my-2', n: 'Protein bar', brand: 'Acme', u: 'bar', ug: 60, v: F[0].v, kind: 'pack' }]);
  assert.ok(first('rajma', 3).includes('my-1')); assert.equal(first('protein')[0], 'my-2'); assert.equal(first('acme bar')[0], 'my-2'); setCustomFoods([]); assert.equal(search('acme').length, 0);
});
test('search is quick', () => {
  const queries = [...Object.keys(FINDS), 'p', 'pa', 'pan', 'xqzzt', 'chicken tikka masala with rice']; for (const q of queries) search(q);
  const times = queries.map(q => { const t = performance.now(); search(q + (q.endsWith('a') ? '' : ' ')); return performance.now() - t; }).sort((a, b) => a - b);
  assert.ok(times[Math.floor(times.length * .9)] < 5, `nine of ten take ${times[Math.floor(times.length * .9)].toFixed(1)} ms`);
});

/* ---------- household measures ---------- */
const usual = c => portion(itemOf(byCode.get(c)));
test('one serving is what people have', () => {
  const says = { ASC096: '1 roti', ASC113: '1 katori', ASC123: '1 plate', ASC155: '1 katori', CT092: '1 katori', ASC171: '1 katori', ASC240: '1 katori', L003: '3 cubes', M004: '1 egg', ASC144: '2 idlis', BFP148: '1 dosa', BFP044: '1 bowl', ASC361: '1 samosa', ASC352: '4 pakoras', CT002: '6 puris', CT008: '1 plate',
    L520: '1 katori', ASC386: '1 tablespoon', ASC507: '1 teaspoon', E012: '1 banana', E049: '1 bowl', E007: '½ avocado', E063: '8 strawberries', H001: '10 almonds', H018: '15 pistachios', H021: '2 walnuts', H012: '1 handful', L002: '1 glass', ASC001: '1 cup', ASC021: '1 glass', OSR024: '½ katori',
    ASC348: '1 gulab jamun', CT025: '1 jalebi', ASC343: '1 ladoo', ASC441: '2 biscuits', ASC376: '2 slices', CT105: '1 packet', CT108: '1 bowl', T506: '1 teaspoon', I502: '1 teaspoon', ASC024: '1 sandwich' };
  assert.deepEqual(Object.fromEntries(Object.keys(says).map(c => [c, usual(c)])), says);
  for (const f of F) { const it = itemOf(f); assert.ok(Math.abs(it.g - f.ug) < .1, `${f.n}: ${it.g} g, but u and ug say ${f.ug} g`); const kcal = val(f, 'kcal') * it.g / 100; assert.ok(kcal <= 900, `${f.n}: ${kcal.toFixed(0)} kcal`); }
});
test('measures: the natural one first, grams last', () => {
  for (const f of F) {
    const ms = measures(f); assert.equal(ms.at(-1).id, 'g'); assert.equal(new Set(ms.map(m => m.id)).size, ms.length, f.n);
    for (const m of ms) assert.ok(m.one && m.many && m.g > 0 && m.g <= 1000 && m.step > 0 && !/^\d/.test(m.one), `${f.n}: ${JSON.stringify(m)}`);
  }
  const has = c => measures(byCode.get(c)).map(m => m.one);
  assert.deepEqual(has('ASC096'), ['roti', 'small roti', 'large roti', 'g']); assert.deepEqual(has('ASC155'), ['katori', 'bowl', 'tablespoon', 'g']); assert.deepEqual(has('ASC113').slice(0, 3), ['katori', 'bowl', 'plate']); assert.deepEqual(has('ASC123').slice(0, 3), ['plate', 'bowl', 'katori']);
  assert.ok(has('L002').includes('ml') && has('E518').includes('ml') && !has('CT108').includes('ml')); assert.deepEqual(has('T506'), ['teaspoon', 'tablespoon', 'g']); assert.ok(has('H001').includes('handful')); assert.deepEqual(has('BFP521'), ['g']);
  assert.deepEqual(measures({ u: 'bar', ug: 60 }).map(m => [m.one, m.many, m.g]), [['bar', 'bars', 60], ['g', 'g', 1]]);   // your own food, or an item whose food is gone
});
test('amounts of an item', () => {
  const roti = byCode.get('ASC096'), dal = byCode.get('ASC155'), milk = byCode.get('L002');
  assert.deepEqual([itemOf(roti, 3).g, itemOf(roti, 3).q, itemOf(roti, 3).m], [120, 3, 'roti']); assert.deepEqual([itemOf(dal, 2, 'bowl').g, portion(itemOf(dal, 2, 'bowl'))], [500, '2 bowls']); assert.equal(itemOf(dal, undefined, 'tablespoon').g, 15);
  const g = itemOf(dal, 80, measures(dal).at(-1)); assert.deepEqual([g.g, g.q, portion(g)], [80, undefined, '80 g']); assert.equal(portion(itemOf(milk, 250, 'ml')), '250 ml');
});
test('more than one of anything', () => {
  const many = { idli: 'idlis', roti: 'rotis', glass: 'glasses', 'tall glass': 'tall glasses', katori: 'katoris', half: 'halves', pastry: 'pastries', patty: 'patties', strawberry: 'strawberries', mango: 'mangoes', potato: 'potatoes', sandwich: 'sandwiches', 'gulab jamun': 'gulab jamuns', 'egg white': 'egg whites', 'slice of bread': 'slices of bread', biscuits: 'biscuits', chikoo: 'chikoos', g: 'g', ml: 'ml', box: 'boxes' };
  for (const [one, m] of Object.entries(many)) assert.equal(manyOf(one), m); assert.equal(manyOf('serving', 'helpings'), 'helpings');
  assert.deepEqual([amount(.5), amount(1.5), amount(2), amount(.25), amount(2.4)], ['½', '1½', '2', '¼', '2.4']);
});
test('portions in words', () => {
  const p = o => portion({ code: '', u: '', ug: 100, ...o });
  assert.equal(p({ q: .5, m: 'katori', g: 75 }), '½ katori'); assert.equal(p({ q: 1, m: 'katori', g: 150 }), '1 katori'); assert.equal(p({ q: 1.5, m: 'glass', g: 300 }), '1½ glasses');
  assert.equal(p({ q: 2, m: '10 almonds', g: 24 }), '20 almonds'); assert.equal(p({ q: 1, m: '4 halves', g: 10 }), '4 halves');   // saved by earlier versions
  const almonds = byCode.get('H001'), idli = byCode.get('ASC144'); assert.equal(p({ code: 'H001', u: almonds.u, ug: almonds.ug, g: 18 }), '15 almonds'); assert.equal(p({ code: 'ASC144', u: idli.u, ug: idli.ug, g: 40 }), '1 idli');   // items from a photo carry the food’s u and ug
  assert.equal(p({ u: 'katori', ug: 150, g: 187.5 }), '1¼ katoris'); assert.equal(p({ u: 'katori', ug: 150, g: 170 }), '170 g'); assert.equal(p({ u: 'handful', ug: 30, g: 30, m: 'g' }), '30 g'); assert.equal(p({ u: '100 g', ug: 100, g: 250 }), '250 g');
});
test('typed meals use the same measures', () => {
  const said = t => typed(t).items.map(i => `${portion(i)} ${i.code}`).join(', ');
  assert.equal(said('almonds'), '10 almonds H001'); assert.equal(said('idli and 2 roti'), '2 idlis ASC144, 2 rotis ASC096'); assert.equal(said('3 almonds'), '3 almonds H001'); assert.equal(said('1 plate poha, 2 milk'), '1 plate BFP044, 2 glasses L002'); assert.equal(said('1 bowl curd'), '1 bowl L520'); assert.equal(said('1 serving idli'), '2 idlis ASC144');
});

/* ---------- browsing ---------- */
test('browsing a category starts with what people eat every day', () => {
  const start = { bread: 'ASC096', rice: 'ASC113', dal: 'ASC155', veg: 'CT090', paneer: 'L003', egg: 'M004', meat: 'ASC240', fish: 'ASC246', south: 'ASC144', snack: 'ASC361', side: 'L520', fruit: 'E012', drink: 'L002', sweet: 'ASC348', bakery: 'ASC441', world: 'CT105', soup: 'BFP301', raw: 'T506' };
  assert.deepEqual(Object.fromEntries(CATS.map(([k]) => [k, browse(k)[0].code])), start);
  assert.equal(CATS.reduce((a, [k]) => a + browse(k).length, 0), F.length);
});
test('popular foods for each meal', () => {
  assert.deepEqual(Object.keys(POPULAR), ['Breakfast', 'Lunch', 'Snack', 'Dinner']);
  for (const [slot, codes] of Object.entries(POPULAR)) {
    assert.equal(new Set(codes).size, 12, slot); const foods = codes.map(c => byCode.get(c)); assert.ok(foods.every(Boolean), slot);
    assert.ok(foods.filter(f => suits(f, 'veg')).length >= 8, `${slot}: enough for vegetarians`); if (slot !== 'Snack') assert.ok(foods.some(f => f.diet), `${slot}: something else for the rest`);
  }
});
test('the example data and the ideas find their foods', () => {
  const items = [...demoData(30).meals.values()].flatMap(m => m.items); assert.ok(items.length > 200); assert.ok(items.every(i => byCode.has(i.code)));
  const plain = { Banana: 'E012', Orange: 'E047', Guava: 'E028', Papaya: 'E049', Dates: 'E017', Amla: 'E021', Pomegranate: 'E055', Almonds: 'H001', Peanuts: 'H012', Walnuts: 'H021', Idli: 'ASC144', 'Masala dosa': 'ASC146', 'Boiled egg (': 'M004', 'Curd, plain': 'L520', 'Cow milk': 'L002', 'Spinach paneer (': 'ASC215', 'Mango, ripe': 'E039',
    'Chapati/Roti': 'ASC096', 'Mixed dal': 'ASC155', 'Boiled rice': 'ASC113', 'Chicken curry': 'ASC240', 'Fish curry': 'ASC246', 'Egg curry': 'BFP240', Sambar: 'ASC167', 'Potato samosa': 'ASC361', 'Vegetable biryani': 'ASC123' };   // these files look a food up by the start of its name
  for (const [n, c] of Object.entries(plain)) assert.equal(F.find(f => f.n.toLowerCase().startsWith(n.toLowerCase())).code, c, n);
});

/* ---------- ingredients ---------- */
test('recipes can be built from raw ingredients', () => {
  const need = `atta besan maida sooji|raw rice|poha|toor dal raw|moong dal raw|masoor dal raw|chana dal raw|urad dal raw|rajma raw|kabuli chana raw|kala chana raw|onion|tomato|potato raw|carrot raw|cucumber raw|beetroot|capsicum raw|cauliflower raw|cabbage raw|spinach raw|french beans|peas raw|okra raw|brinjal raw|bottle gourd raw|turai|
    bitter gourd raw|green chilli|ginger|garlic|coriander leaves|lemon juice|fresh coconut|cashews|chicken breast raw|chicken leg raw|chicken with skin|raw mutton|raw fish|cream|khoya|ghee|mustard oil|cooking oil|sugar|jaggery|honey|salt|turmeric|jeera powder|garam masala`.split('|').flatMap(x => x === 'atta besan maida sooji' ? x.split(' ') : [x.trim()]);
  const raw = browse('raw').concat(byCode.get('H007'), byCode.get('H005')); assert.deepEqual(need.filter(q => !search(q).slice(0, 6).some(f => raw.includes(f))), []);
  const says = { G017: ['onion', 100], D075: ['tomato', 90], F006: ['potato', 100], A019: ['cup', 120], B021: ['cup', 200], G012: ['clove', 3], G528: ['teaspoon', 5], N003: ['piece', 150] };
  for (const [c, [one, g]] of Object.entries(says)) { const m = measures(byCode.get(c))[0]; assert.deepEqual([m.one, m.g], [one, g]); }
  assert.deepEqual(measures(byCode.get('A019')).map(m => m.one), ['cup', 'tablespoon', 'g']); assert.equal(portion(itemOf(byCode.get('G008'), 2)), '2 chillies');
  assert.equal(val(byCode.get('N003'), 'f'), 2.3); assert.ok(val(byCode.get('G528'), 'na') > 38000); assert.ok(val(byCode.get('S006'), 'b6') < 2, 'the source has b6 of fish in another unit');
  for (const c of ['N003', 'N500', 'O003', 'S006', 'S008']) assert.equal(byCode.get(c).diet, 2, name(c)); assert.equal(byCode.get('M001').diet, 1);
});
test('cooked dishes come before the raw ingredient', () => {
  for (const [q, code] of Object.entries({ potato: 'F006', aloo: 'F006', spinach: 'C033', cauliflower: 'D036', chicken: 'N003', rice: 'A015', mutton: 'O003', fish: 'S006' })) { const at = search(q).findIndex(f => f.code === code); assert.ok(at > 0 && at < 40, `${q}: ${name(code)} at ${at}`); }
});

/* ---------- values that testers questioned ---------- */
test('one serving of everyday dishes is in the usual range', () => {
  const serving = (c, k) => val(byCode.get(c), k) * byCode.get(c).ug / 100, range = {   // [kcal from, to, protein from, to]
    M007: [85, 125, 6, 8], ASC061: [220, 290, 12, 15], BFP046: [150, 200, 7, 10], CT111: [190, 250, 11, 14], ASC170: [50, 90, 3.5, 6], ASC259: [55, 110, 4.5, 8], OSR002: [110, 170, 3.5, 7], ASC242: [200, 260, 18, 26], ASC215: [160, 220, 8, 12],
    ASC151: [100, 140, 5.5, 7.5], ASC155: [100, 145, 4.5, 7], ASC156: [100, 140, 4.5, 7], CT092: [100, 140, 5, 7], CT119: [100, 135, 2.5, 4], L002T: [110, 130, 6, 7], L002D: [85, 105, 6, 7], CT116: [85, 110, 1, 2.5] };
  assert.deepEqual(Object.entries(range).filter(([c, [a, b, p, q]]) => !(serving(c, 'kcal') >= a && serving(c, 'kcal') <= b && serving(c, 'p') >= p && serving(c, 'p') <= q)).map(([c]) => `${name(c)}: ${serving(c, 'kcal').toFixed(0)} kcal, ${serving(c, 'p').toFixed(1)} g protein`), []);
  const kcal = c => serving(c, 'kcal'); assert.ok(kcal('OSR139') > Math.max(...['ASC151', 'ASC155', 'ASC156', 'ASC157', 'CT092', 'CT093'].map(kcal)), 'dal makhani is the richest'); assert.ok(kcal('ASC167') < Math.min(...['ASC151', 'ASC155', 'ASC156', 'CT092'].map(kcal)), 'sambar is the lightest');
});

test('search says when nothing has all of the words', () => {
  for (const q of ['burger king', 'mango lassi special', 'kiwi milkshake', 'dal chawal', 'quinoa dosa']) assert.equal(search(q).close, true, `${q}: ${name(first(q)[0])}`);
  for (const q of ['dosa', 'ragi dosa', 'toned milk', 'panner', 'choclate cake', 'gulabjamun', 'butter milk', 'bottle gourd', 'gobi aloo', 'chicken bir']) assert.equal(search(q).close, false, `${q}: ${name(first(q)[0])}`);
  assert.equal(search('xyzzy').close, false); assert.ok(exact('palak paneer', byCode.get('ASC215')) && !exact('ragi dosa', byCode.get('BFP148')) && !exact('', byCode.get('BFP148')));
});
test('dal is one food everywhere', () => {
  const dal = first('dal')[0]; assert.equal(dal, 'ASC155'); assert.equal(typed('1 katori dal').items[0].code, dal); assert.ok(POPULAR.Lunch.includes(dal) && POPULAR.Dinner.includes(dal) && !POPULAR.Lunch.includes('CT092'));
});

/* ---------- typed meals: what testers wrote ---------- */
test('typed meals mean what people wrote', () => {
  const read = t => { const { items, missed } = typed(t); return [...items.map(i => `${portion(i)} ${i.code}${i.odd ? ' odd' : ''}`), ...missed.map(w => `? ${w}`)].join(', '); };
  const says = {
    'a glass of water': '', pani: '', '2 roti and 1 glass water': '2 rotis ASC096', 'coconut water': '1 coconut CT103', '1 nariyal pani': '1 coconut CT103', 'pani puri': '6 puris CT002', '0 roti': '', '0 roti, 1 dal': '1 katori ASC155',
    'chicken 65': '1 plate CT070', 'gobi 65': '1 plate OSR076', 'paneer 65': '1 plate CT115', 'chicken 65 g': '65 g ASC240', '7up': '1 glass V503', '1 glass sprite': '1 glass V503', pepsi: '1 glass V503', coke: '1 glass V503', 'cold drink': '1 glass V503', 'zero sugar coke': '? coke without sugar', 'diet coke': '? diet coke',
    '1,000 ml milk': '5 glasses L002', '1,5 roti': '1½ rotis ASC096', '2 roti,1 dal': '2 rotis ASC096, 1 katori ASC155', '1 plate idli': '2 idlis ASC144', '1 plate samosa': '2 samosas ASC361', '2 plates samosa': '4 samosas ASC361', '1 pizza': '4 slices ASC376', pizza: '2 slices ASC376', '1 slice pizza': '1 slice ASC376', 'half pizza': '2 slices ASC376',
    'brown rice': '1 katori CT119', '1 carrot, 1 cucumber, 2 tomatoes': '1 carrot F002, 1 cucumber D043, 2 tomatoes D075', '2 aloo': '2 potatoes F006', '1 katori aloo': '1 katori BFP239', '200 g bhindi': '2 cups D056', 'roti and bhindi': '1 roti ASC096, 1 katori BFP269', 'boiled potato': '1 potato F006', 'potato curry': '1 katori BFP239', palak: '1 katori CT121',
    'oats 40g with milk': '4 tablespoons A508, 1 glass L002', 'oats with milk': '1 bowl ASC050', '1 bowl oats': '1 bowl ASC050', '30 g cornflakes with milk': '1 bowl ASC051',
    'tea without sugar': '1 cup CT100', 'sugar free tea': '1 cup CT100', 'tea 1 cup without sugar, 2 biscuits': '1 cup CT100, 2 biscuits ASC441', 'coffee no sugar': '1 cup CT118', 'black tea': '1 cup V510', 'tea with milk and sugar': '1 cup ASC001',
    '65 idli': '2 idlis ASC144 odd', '3 kg rice': '1 katori ASC113 odd', '30 almonds': '30 almonds H001', '12 roti': '12 rotis ASC096', '20 peanuts': '1 handful H012', '4 parle g': '4 biscuits CT116', 'dal chawal': '1 katori ASC155, 1 katori ASC113', 'idli sambar': '2 idlis ASC144, 1 katori ASC167'
  };
  assert.deepEqual(Object.fromEntries(Object.keys(says).map(t => [t, read(t)])), says);
  for (const [t, want] of [['Mango, ripe', '1 mango E039'], ['curd, plain and 2 roti', '1 katori L520, 2 rotis ASC096'], ['raw', '? raw']]) assert.equal(read(t), want, t);   // a word that only describes is not another food
  assert.deepEqual(typed('blarg').items, []); assert.equal(typed('2 roti').items[0].odd, undefined);
});
test('similar foods are marked, unless this person has eaten the food', () => {
  assert.equal(find('burger king', new Map()).close, true); assert.equal(find('dosa', new Map()).close, false); assert.equal(find('xyzzy', new Map()).close, false);
});
test('the photo reader is not offered dry and raw ingredients', () => {
  const all = prompt('', 1, F.filter(served)).split('FOOD LIST (id|name)\n')[1].split('\n'), list = all.map(x => F[Number(x.split('|')[0])]);
  assert.ok(list.length > 1150 && list.every(Boolean)); assert.ok(all.every(x => F[x.split('|')[0]].n === x.slice(x.indexOf('|') + 1)), 'the numbers point at the right rows');
  assert.deepEqual(list.filter(isRaw).map(f => f.n.split(/[,(]/)[0].trim()).sort(), ['Beetroot', 'Cabbage', 'Capsicum', 'Carrot', 'Cucumber', 'Lettuce', 'Onion', 'Radish', 'Spring onion', 'Sweet corn', 'Tomato']);
});
test('words that every object knows are not amounts, and no number is too large', () => {
  for (const text of ['constructor', 'constructor roti', 'constructor kg rice', '2 constructor idli', '9'.repeat(400) + ' roti', '9'.repeat(400) + ' kg rice', '0 0 rice']) for (const i of typed(text).items) assert.ok(Number.isFinite(i.g) && i.g > 0 && i.g <= 5000, `${text.slice(0, 30)}: ${i.g}`);
});
