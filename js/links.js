/* The food graph: which foods go together, which are alike, and which ones a description can mean.
   It is worked out on the phone each time, from the food list and this person's own meals. Nothing of it is saved. */
import { CATS, F, byCode, everyday, isRaw, itemOf, search, short } from './foods.js';
import { suits } from './ideas.js';
import { at } from './nutrition.js';
import { UNNAMED, again, keyOf } from './plate.js';
import { typed } from './typed.js';

/* Typical plates, written by hand, by the time they are eaten: what stands before the colon is often eaten with what stands behind it, the most usual first.
   A name is the start of a name on the food list. A name in brackets is a kind of food, see CATS in foods.js, and helps with each food that has too few links of its own */
export const PLATES = {
  morning: [
    'Idli, Semolina idli, Plain urad dal vada, Ven pongal: Sambar, Coconut chutney, Tomato chutney, Filter coffee',
    'Plain dosa, Masala dosa, Semolina dosa, Uttapam, Onion tomato uttapam, Moong bean dosa: Coconut chutney, Sambar, Tomato chutney, Filter coffee',
    'Semolina upma, Vegetable upma, Khara bath: Coconut chutney, Filter coffee, Hot tea, Banana',
    'Poha, Vegetable poha, Sprouted moong poha: Hot tea, Namkeen mixture, Curd, Jalebi',
    'Rice puttu: Black channa curry, Banana, Hot tea',
    'Appam, Idiyappam: Vegetable stew, Egg curry, Chicken stew, Hot tea',
    'Neer dosa: Coconut chutney, Chicken curry, Fish curry',
    'Plain parantha, Potato parantha, Cauliflower parantha, Paneer parantha, Methi parantha, Methi thepla: Curd, Mango pickle, Butter, Hot tea',
    'Gram flour chilla, Moong dal chilla: Green chutney, Curd, Hot tea, Tomato ketchup',
    'Chapati: Potato curry, Curd, Hot tea, Ghee, Omelette',
    'Poori: Potato curry, Chickpeas curry, Semolina halwa, Hot tea',
    'Bhatura, Kulcha: Chickpeas curry, Sweet Lassi, Mango pickle, Hot tea',
    'White bread, Brown bread: Butter, Omelette, Hot tea, Apple jam, Peanut butter',
    'Omelette, Fried Egg, Indian style egg bhujia: White bread, Hot tea, Chapati, Tomato ketchup',
    'Boiled egg: White bread, Hot tea, Banana, Cow milk',
    'Bread omelette: Hot tea, Tomato ketchup, Banana',
    'Paneer bhurji, Paneer, plain: Chapati, White bread, Hot tea',
    'Oatmeal Porridge, Cornflakes with milk: Banana, Almonds, Apple, Raisins',
    'Hot tea, Masala chai, Instant coffee: Poha, White bread, Plain parantha, Glucose biscuits',
    'Filter coffee: Idli, Plain dosa, Semolina upma, Glucose biscuits',
    'Green tea without sugar: Almonds, Boiled egg, Oatmeal Porridge, Apple',
    'Cow milk: Banana, Oatmeal Porridge, Almonds, Dates',
    'Curd: Potato parantha, Plain parantha, Banana, Poha',
    'Banana: Cow milk, Oatmeal Porridge, Almonds, Boiled egg',
    '(bread): Curd, Butter, Hot tea, Mango pickle', '(rice): Curd, Sambar, Papad, Hot tea', '(dal): Poori, Chapati, Idli, Boiled rice', '(side): Plain parantha, Idli, Plain dosa, Chapati', '(drink): Poha, White bread, Banana, Idli',
    '(egg): White bread, Hot tea, Chapati, Banana', '(fruit): Curd, Oatmeal Porridge, Cow milk, Almonds', '(south): Coconut chutney, Sambar, Hot tea, Filter coffee', '(veg): Poori, Plain parantha, Chapati, Curd', '(paneer): Chapati, Plain parantha, Hot tea',
    '(meat): White bread, Appam, Chapati', '(fish): Boiled rice, Neer dosa, Appam', '(raw): White bread, Chapati, Cow milk', '(snack): Hot tea, Green chutney, Filter coffee', '(world): Hot tea, Tomato ketchup, Banana', '(soup): White bread, Boiled egg', '(sweet): Poori, Hot tea, Cow milk', '(bakery): Hot tea, Cow milk, Instant coffee'],
  meal: [
    'Chapati: Mixed dal, Mixed vegetable curry, Curd, Potato cauliflower, Ghee, Mango pickle',
    'Naan, Tandoori roti: Dal makhani, Paneer in butter sauce, Butter chicken, Cucumber raita',
    'Missi roti: Curd, Dal tadka, Mango pickle',
    'Jowar roti, Bajra roti: Brinjal bhartha, Ghee, Peanut chutney, Jaggery',
    'Makki ki roti: Sarson ka saag, Butter, Jaggery',
    'Ragi mudde: Sambar, Chicken curry',
    'Plain parantha, Potato parantha: Curd, Mango pickle, Butter, Mixed dal',
    'Poori: Potato curry, Chickpeas curry, Semolina halwa, Curd',
    'Bhatura, Kulcha: Chickpeas curry, Sweet Lassi, Mango pickle',
    'Boiled rice: Mixed dal, Curd, Sambar, Kidney bean curry, Papad, Fish curry',
    'Cumin pulao: Dal makhani, Cucumber raita, Pea paneer curry, Papad',
    'Vegetable biryani, Chicken biryani, Mutton biryani, Mixed vegetable pulao: Cucumber raita, Onion raita, Tossed green salad, Papad',
    'Plain khichdi, Vegetable khichdi: Curd, Ghee, Papad, Mango pickle, Besan kadhi',
    'Curd rice, Lemon rice, Tamarind rice: Papad, Mango pickle, Beans with coconut',
    'Mixed dal, Dal tadka, Washed moong dal, Whole moong, Red lentil dal, Split bengal gram dal: Boiled rice, Chapati, Mixed vegetable curry, Curd, Ghee, Papad, Mango pickle',
    'Dal makhani: Naan, Tandoori roti, Cumin pulao, Cucumber raita',
    'Kidney bean curry, Besan kadhi: Boiled rice, Chapati, Tossed green salad, Curd',
    'Chickpeas curry: Bhatura, Poori, Kulcha, Boiled rice, Sweet Lassi',
    'Black channa curry: Poori, Chapati, Boiled rice',
    'Sambar: Boiled rice, Idli, Plain dosa, Beans with coconut, Papad',
    'Rasam with tamarind: Boiled rice, Beans with coconut, Papad, Curd',
    'Mixed vegetable curry, Potato cauliflower, Okra fry, Potato fenugreek, Pea potato curry, Dum aloo: Chapati, Curd, Mixed dal, Boiled rice',
    'Potato curry: Poori, Chapati, Curd',
    'Brinjal bhartha: Bajra roti, Chapati, Curd',
    'Beans with coconut: Boiled rice, Sambar, Curd',
    'Spinach paneer, Pea paneer curry, Paneer bhurji: Chapati, Naan, Cumin pulao, Cucumber raita',
    'Paneer in butter sauce, Shahi paneer, Kadhai Paneer: Naan, Chapati, Cumin pulao, Cucumber raita',
    'Chicken curry, Mutton korma, Egg curry: Chapati, Boiled rice, Cucumber raita, Tossed green salad',
    'Butter chicken: Naan, Tandoori roti, Cumin pulao, Tossed green salad',
    'Tandoori chicken, Chicken tikka, Paneer shaslik: Green chutney, Naan, Tossed green salad',
    'Fish curry, Bengal fish curry, Prawn curry, Fried fish: Boiled rice, Mixed dal, Tossed green salad',
    'Litti chokha: Ghee, Green chutney, Curd',
    'Dal baati churma: Ghee, Masala buttermilk',
    'Vegetable chowmein, Veg fried rice: Veg manchurian, Hot and sour soup',
    'French fries, Vegetable burger, Cheese pizza, Grilled cheese sandwich: Tomato ketchup, Tomato soup, Tossed green salad, Lemonade',
    'Curd: Boiled rice, Chapati, Mixed dal, Mixed vegetable curry',
    '(bread): Mixed dal, Mixed vegetable curry, Curd, Paneer in butter sauce', '(rice): Mixed dal, Curd, Papad, Cucumber raita', '(dal): Boiled rice, Chapati, Mixed vegetable curry, Curd', '(side): Boiled rice, Chapati, Mixed dal', '(drink): Chapati, Boiled rice, Mixed dal',
    '(egg): Chapati, Boiled rice, Tossed green salad', '(fruit): Curd, Tossed green salad, Almonds', '(south): Sambar, Coconut chutney, Curd, Tomato chutney', '(veg): Chapati, Mixed dal, Boiled rice, Curd', '(paneer): Chapati, Naan, Cumin pulao, Cucumber raita',
    '(meat): Chapati, Boiled rice, Naan, Tossed green salad', '(fish): Boiled rice, Mixed dal, Tossed green salad', '(raw): Chapati, Boiled rice, Mixed dal, Curd', '(snack): Green chutney, Masala buttermilk, Tamarind chutney', '(world): Tomato ketchup, Tomato soup, Lemonade', '(soup): Chapati, Mixed dal, White bread, Boiled rice', '(sweet): Chapati, Boiled rice, Mixed dal, Mixed vegetable curry', '(bakery): Cow milk, Banana'],
  snack: [
    'Hot tea, Masala chai, Instant coffee, Filter coffee: Glucose biscuits, Namkeen mixture, Potato samosa, Onion pakora',
    'Green tea without sugar: Almonds, Glucose biscuits, Apple',
    'Potato samosa, Onion pakora, Potato pakora, Khasta kachori: Hot tea, Green chutney, Tamarind chutney, Tomato ketchup',
    'Dhokla, Khaman, Khandvi, Vada pav: Green chutney, Hot tea, Tamarind chutney',
    'Pani puri, Bhel puri: Tamarind chutney, Masala buttermilk, Lemonade',
    'Masala buttermilk, Sweet Lassi, Lemonade, Tender coconut water: Namkeen mixture, Potato samosa, Dhokla, Banana',
    'Namkeen mixture, Potato chips: Hot tea, Masala chai, Lemonade',
    'Glucose biscuits, Sweet plain biscuit: Hot tea, Cow milk, Masala chai, Instant coffee',
    'Almonds, Cashews, Walnuts, Dates, Raisins: Banana, Cow milk, Hot tea, Apple',
    'Peanuts: Hot tea, Jaggery, Banana',
    'Apple, Mango, Orange, Guava, Papaya, Watermelon, Grapes, Pomegranate, Sweet lime, Pineapple, Chikoo, Banana: Almonds, Curd, Walnuts, Cow milk',
    'Cow milk: Banana, Glucose biscuits, Almonds, Dates',
    'Curd: Banana, Papaya, Almonds, Pomegranate',
    'Boiled egg: Hot tea, Banana, White bread',
    'Instant masala noodles: Boiled egg, Hot tea, Tomato ketchup',
    'Tomato and cucumber sandwich, Grilled cheese sandwich: Hot tea, Green chutney, Tomato ketchup, Tomato soup',
    'Vanilla ice cream: Banana, Mango, Almonds, Chocolate cake',
    '(bread): Hot tea, Butter, Apple jam', '(rice): Curd, Papad, Masala buttermilk', '(dal): Boiled rice, Chapati, Curd', '(side): Potato samosa, Dhokla, Onion pakora', '(drink): Glucose biscuits, Namkeen mixture, Banana, Almonds',
    '(egg): Hot tea, White bread, Tomato ketchup', '(fruit): Almonds, Curd, Cow milk, Walnuts', '(south): Hot tea, Filter coffee, Coconut chutney', '(veg): Chapati, Curd', '(paneer): Green chutney, Hot tea', '(meat): Green chutney, Tossed green salad', '(fish): Green chutney, Tossed green salad',
    '(raw): White bread, Curd, Cow milk', '(snack): Hot tea, Green chutney, Tamarind chutney, Masala chai', '(world): Tomato ketchup, Hot tea, Lemonade', '(soup): White bread, Boiled egg', '(sweet): Namkeen mixture, Hot tea, Cow milk, Almonds', '(bakery): Hot tea, Cow milk, Masala chai, Instant coffee']
};
const TIMES = Object.keys(PLATES), WHEN = { Breakfast: 0, Lunch: 1, Dinner: 1, Snack: 2 };

/* the plates as links between foods, both ways: { food or kind: { other food: how usual it is at each of the three times, up to 1 } } */
let links = null;
export const named = name => F.find(f => short(f.n).startsWith(name));
const kindOf = f => `(${CATS[f.cat]?.[0]})`;
function typical() {
  if (links?.size) return links; links = new Map(); const byRank = new Map(F.map((f, i) => [f.code, i]));
  const link = (a, b, i, x) => { if (a === b) return; if (!links.has(a)) links.set(a, new Map()); const l = links.get(a); if (!l.has(b)) l.set(b, [0, 0, 0]); l.get(b)[i] = Math.max(x, l.get(b)[i]); };
  TIMES.forEach((time, t) => { for (const plate of PLATES[time]) {
    const [these, those] = plate.split(': ').map(l => l.split(/, (?!plain)/).map(n => n[0] === '(' ? n : named(n)?.code).filter(Boolean));
    for (const a of these) those.forEach((b, i) => { link(a, b, t, 1 - i * .12); if (a[0] !== '(') link(b, a, t, (.3 - i * .04) / (1 + byRank.get(a) / 40)); });   // back from curd to all that it is eaten with, everyday foods first
  } });
  return links;
}
/* what typically goes with one food at a time of day, or at any: { other food: up to 1 }. Its own links come first, those of its kind fill up, and those of another time come last */
function typicalFor(f, time) {
  const out = new Map(), at = w => time === undefined ? Math.max(...w) : w[time] || Math.max(...w) * .3;
  for (const [key, part] of [[f.code, 1], [kindOf(f), .25]]) for (const [o, w] of typical().get(key) || []) if (o !== f.code) out.set(o, Math.max(out.get(o) || 0, at(w) * part));
  return out;
}

/* What this person eats together: for each food the last twenty meals it was part of, and how many of them had each other food. Once for all meals, and once for each: "Breakfast:ASC001".
   Foods of one meal may have been logged one after the other */
export function together(meals) {
  const plates = new Map(), own = new Map();
  for (const m of meals) { const k = m.d + m.slot, p = plates.get(k) || { t: 0, slot: m.slot, on: new Set() }; p.t = Math.max(p.t, m.t); for (const it of m.items) p.on.add(keyOf(it)); plates.set(k, p); }
  for (const { slot, on } of [...plates.values()].sort((a, b) => b.t - a.t)) for (const k of on) for (const at of [k, `${slot}:${k}`]) {
    const x = own.get(at) || { times: 0, with: new Map() }; if (x.times === 20) continue; x.times++; own.set(at, x); for (const o of on) if (o !== k) x.with.set(o, (x.with.get(o) || 0) + 1);
  }
  return own;
}

/* of these kinds a plate usually has one: whoever has rice there is not asked about roti as well */
const ONE = { rice: 'bread', south: 'bread', egg: 'paneer', meat: 'paneer', fish: 'paneer' }, kind = f => { const k = CATS[f.cat]?.[0]; return ONE[k] || k; }, MANY = new Set(['side', 'raw', 'fruit', undefined]);
const NO_NAME = 'n:' + UNNAMED.toLowerCase();   // plain calories say nothing about what was eaten
/* the food on the list that an item is. An own food or an estimate is taken for what its last words say: "Mum’s dal" goes with what dal goes with */
const meant = new Map(), inWords = name => { const w = name.split(/\s+/).slice(-4); for (let i = 0; i < w.length; i++) { const f = byCode.get(typed(w.slice(i).join(' ')).items[0]?.code); if (f?.cat >= 0) return f; } return null; };
const foodOf = it => { const f = byCode.get(it.code); if (f?.cat >= 0) return f; if (it.n === UNNAMED) return null; if (!meant.has(it.n)) meant.set(it.n, inWords(it.n)); return meant.get(it.n); };

/* What usually goes with the foods of a plate at this meal, as items in the usual amount, the likeliest first. own: from together(), last: from habits() in plate.js.
   What this person had together before comes first, at this meal and then at any. Typical plates fill up what is left, so that there is something to offer at each time of day. They never offer meat to somebody who has not logged any */
export function goesWith(plate, { slot, own = new Map(), last = new Map(), diet = '', n = 4 } = {}) {
  const on = new Set(plate.map(keyOf)), score = new Map(), add = (k, x) => { if (!on.has(k) && k !== NO_NAME) score.set(k, (score.get(k) || 0) + x); }, foods = [...new Set(plate.map(foodOf).filter(Boolean))], time = WHEN[slot];
  const has = new Set(foods.map(kind)), goes = new Map(foods.map(f => [f, typicalFor(f, time)])), base = foods.filter(f => kind(f) === 'bread'), fits = o => !base.length || base.some(f => goes.get(f).has(o));   // the bread or the rice decides what fits: beans go with sambar, but not when it comes with idli
  const most = Math.max(0, ...plate.map(it => byCode.get(it.code)?.diet || 0), ...[...last.keys()].map(k => byCode.get(k)?.diet || 0));
  for (const k of on) for (const [mine, first] of [[own.get(`${slot}:${k}`), 200], [own.get(k), 100]]) for (const [o, x] of mine?.with || []) if (x > 1 && x >= mine.times / 4 && (!byCode.has(o) || suits(byCode.get(o), diet))) add(o, first + x / mine.times);
  for (const f of foods) for (const [o, x] of goes.get(f)) { const g = byCode.get(o); if (g.diet <= most && suits(g, diet) && fits(o) && (MANY.has(kind(g)) || !has.has(kind(g)))) add(o, x); }
  return [...score].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => last.has(k) ? again(last.get(k)) : itemOf(byCode.get(k)));
}

/* Foods of the same kind as f, with about as many calories in one serving and clearly more of nutrient k, the most first. least: how much more is worth a mention */
export function alike(f, k, { diet = '', least = 0, n = 3 } = {}) {
  const kcal = x => x.v[0] * x.ug / 100, much = x => x.v[at[k]] * x.ug / 100;
  return everyday(true).filter(x => x !== f && x.cat === f.cat && x.diet <= f.diet && suits(x, diet) && !isRaw(x) && Math.abs(kcal(x) - kcal(f)) <= Math.max(kcal(f) * .35, 25) && much(x) >= Math.max(much(f) * 1.3, much(f) + least)).sort((a, b) => much(b) - much(a)).slice(0, n);
}

/* The part of the food list that an AI needs to read one meal: the everyday foods, and whatever the words of a description can mean. This person's own meals are left out of it on purpose, because the list goes to Google or Anthropic.
   Any other dish is matched by its name when the answer comes back, see mealOf() in reader.js */
export function shortlist(text = '') {
  const on = new Set(everyday()), words = (text.toLowerCase().match(/[\p{L}\p{M}]+/gu) || []).filter(w => w.length > 2).slice(0, 120), hits = new Map();   // a or of say nothing
  const look = (q, most) => { if (!hits.has(q)) { const l = search(q, F); hits.set(q, !l.close && l.length > 0); if (hits.get(q)) l.slice(0, most).forEach(f => on.add(f)); } return hits.get(q); };
  const food = words.map(w => look(w, 8)); words.forEach((w, i) => { if (food[i] && food[i + 1]) { look(`${w} ${words[i + 1]}`, 5); if (food[i + 2]) look(`${w} ${words[i + 1]} ${words[i + 2]}`, 3); } });
  for (const it of typed(text).items) on.add(byCode.get(it.code));
  return F.filter(f => on.has(f));
}
