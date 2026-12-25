/* The food graph: which foods go together, which are alike, and which ones a description can mean.
   It is worked out on the phone each time, from the food list and this person's own meals. Nothing of it is saved. */
import { CATS, F, byCode, everyday, isRaw, itemOf, search, short } from './foods.js';
import { suits } from './ideas.js';
import { at } from './nutrition.js';
import { UNNAMED, again, keyOf } from './plate.js';
import { typed } from './typed.js';

/* Typical plates, written by hand: what stands before the colon is often eaten with what stands behind it, the most usual first. A name is the start of a name on the food list */
export const PLATES = [
  'Idli, Semolina idli, Plain urad dal vada, Ven pongal: Sambar, Coconut chutney, Tomato chutney, Filter coffee',
  'Plain dosa, Masala dosa, Semolina dosa, Uttapam, Onion tomato uttapam, Moong bean dosa: Coconut chutney, Sambar, Tomato chutney, Filter coffee',
  'Semolina upma, Vegetable upma, Khara bath: Coconut chutney, Filter coffee, Hot tea',
  'Poha, Vegetable poha: Hot tea, Namkeen mixture, Jalebi',
  'Rice puttu: Black channa curry, Banana',
  'Appam, Idiyappam: Vegetable stew, Egg curry, Chicken stew',
  'Neer dosa: Coconut chutney, Chicken curry, Fish curry',
  'Ragi mudde: Sambar, Chicken curry',
  'Plain parantha, Potato parantha, Cauliflower parantha, Paneer parantha, Methi parantha, Methi thepla: Curd, Mango pickle, Butter, Hot tea',
  'Chapati: Mixed dal, Mixed vegetable curry, Curd, Potato cauliflower, Ghee, Mango pickle',
  'Naan, Tandoori roti: Dal makhani, Paneer in butter sauce, Butter chicken, Cucumber raita',
  'Missi roti: Curd, Dal tadka, Mango pickle',
  'Jowar roti, Bajra roti: Brinjal bhartha, Ghee, Peanut chutney, Jaggery',
  'Makki ki roti: Sarson ka saag, Butter, Jaggery',
  'Poori: Potato curry, Chickpeas curry, Semolina halwa, Curd',
  'Bhatura, Kulcha: Chickpeas curry, Sweet Lassi, Mango pickle',
  'White bread, Brown bread: Butter, Omelette, Apple jam, Peanut butter, Hot tea',
  'Omelette, Fried Egg, Indian style egg bhujia: White bread, Hot tea, Tomato ketchup',
  'Boiled egg: White bread, Hot tea',
  'Oatmeal Porridge, Cornflakes with milk: Banana, Almonds',
  'Boiled rice: Mixed dal, Curd, Sambar, Kidney bean curry, Papad, Fish curry',
  'Cumin pulao: Dal makhani, Cucumber raita, Pea paneer curry, Papad',
  'Vegetable biryani, Chicken biryani, Mutton biryani, Mixed vegetable pulao: Cucumber raita, Onion raita, Tossed green salad, Papad',
  'Plain khichdi, Vegetable khichdi: Curd, Ghee, Papad, Mango pickle, Besan kadhi',
  'Curd rice, Lemon rice, Tamarind rice: Papad, Mango pickle',
  'Mixed dal, Dal tadka, Washed moong dal, Whole moong, Red lentil dal, Split bengal gram dal: Boiled rice, Chapati, Mixed vegetable curry, Curd, Ghee, Papad, Mango pickle',
  'Dal makhani: Naan, Tandoori roti, Cumin pulao, Cucumber raita',
  'Kidney bean curry, Besan kadhi: Boiled rice, Chapati, Tossed green salad',
  'Chickpeas curry: Bhatura, Poori, Kulcha, Boiled rice, Sweet Lassi',
  'Black channa curry: Rice puttu, Poori, Chapati',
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
  'Tandoori chicken, Chicken tikka: Green chutney, Naan, Tossed green salad',
  'Fish curry, Bengal fish curry, Prawn curry: Boiled rice, Mixed dal',
  'Potato samosa, Onion pakora, Potato pakora, Khasta kachori: Hot tea, Green chutney, Tamarind chutney, Tomato ketchup',
  'Dhokla, Khaman, Khandvi, Vada pav: Green chutney, Hot tea',
  'Litti chokha: Ghee, Green chutney',
  'Dal baati churma: Ghee, Masala buttermilk',
  'Hot tea, Masala chai, Instant coffee, Filter coffee: Glucose biscuits, Namkeen mixture, Potato samosa',
  'Vegetable chowmein, Veg fried rice: Veg manchurian, Hot and sour soup',
  'French fries, Vegetable burger, Cheese pizza, Grilled cheese sandwich: Tomato ketchup'];

/* the plates as links between foods, both ways: { food: { other food: how usual it is, up to 1 } } */
let links = null;
export const named = name => F.find(f => short(f.n).startsWith(name));
function typical() {
  if (links?.size) return links; links = new Map(); const byRank = new Map(F.map((f, i) => [f.code, i])), link = (a, b, x) => { if (!links.has(a)) links.set(a, new Map()); links.get(a).set(b, Math.max(x, links.get(a).get(b) || 0)); };
  for (const plate of PLATES) { const [these, those] = plate.split(': ').map(l => l.split(', ').map(named).filter(Boolean).map(f => f.code)); for (const a of these) those.forEach((b, i) => { link(a, b, 1 - i * .12); link(b, a, (.3 - i * .04) / (1 + byRank.get(a) / 40)); }); }   // back from curd to all that it is eaten with, everyday foods first
  return links;
}

/* What this person eats together: for each food the last twenty meals it was part of, and how many of them had each other food. Foods of one meal may have been logged one after the other */
export function together(meals) {
  const plates = new Map(), own = new Map();
  for (const m of meals) { const k = m.d + m.slot, p = plates.get(k) || { t: 0, on: new Set() }; p.t = Math.max(p.t, m.t); for (const it of m.items) p.on.add(keyOf(it)); plates.set(k, p); }
  for (const { on } of [...plates.values()].sort((a, b) => b.t - a.t)) for (const k of on) {
    const x = own.get(k) || { times: 0, with: new Map() }; if (x.times === 20) continue; x.times++; own.set(k, x); for (const o of on) if (o !== k) x.with.set(o, (x.with.get(o) || 0) + 1);
  }
  return own;
}

/* of these kinds a plate usually has one: whoever has rice there is not asked about roti as well */
const ONE = { rice: 'bread', south: 'bread', egg: 'paneer', meat: 'paneer', fish: 'paneer' }, kind = f => { const k = CATS[f.cat]?.[0]; return ONE[k] || k; }, MANY = new Set(['side', 'raw', undefined]);
const NO_NAME = 'n:' + UNNAMED.toLowerCase();   // plain calories say nothing about what was eaten

/* What usually goes with the foods of a plate, as items in the usual amount, the likeliest first. own: from together(), last: from habits() in plate.js.
   What this person had together before comes first. Typical plates help with foods that they have not logged often, and never offer meat to somebody who has not logged any */
export function goesWith(plate, { own = new Map(), last = new Map(), diet = '', n = 4 } = {}) {
  const on = new Set(plate.map(keyOf)), score = new Map(), add = (k, x) => { if (!on.has(k) && k !== NO_NAME) score.set(k, (score.get(k) || 0) + x); }, foods = [...on].map(k => byCode.get(k)).filter(Boolean);
  const has = new Set(foods.map(kind)), base = foods.filter(f => kind(f) === 'bread' && typical().has(f.code)), fits = o => !base.length || base.some(f => typical().get(f.code).has(o));   // the bread or the rice decides what fits: beans go with sambar, but not when it comes with idli
  const most = Math.max(0, ...foods.map(f => f.diet), ...[...last.keys()].map(k => byCode.get(k)?.diet || 0));
  for (const k of on) {
    const mine = own.get(k); if (mine) for (const [o, x] of mine.with) if (x > 1 && x >= mine.times / 4 && (!byCode.has(o) || suits(byCode.get(o), diet))) add(o, 1 + x / mine.times);
    if (!(mine?.times >= 5)) for (const [o, x] of typical().get(k) || []) { const f = byCode.get(o); if (f.diet <= most && suits(f, diet) && fits(o) && (MANY.has(kind(f)) || !has.has(kind(f)))) add(o, x); }
  }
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
