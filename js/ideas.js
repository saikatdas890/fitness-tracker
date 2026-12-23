/* Which everyday foods would help today. Pure logic over the food table. */
import { F, short } from './foods.js';
import { SLOTS, MIC, at } from './nutrition.js';

const COMMON = ['Kidney bean curry', 'Spinach paneer (', 'Cow milk', 'Curd, plain', 'Paneer, plain', 'Guava', 'Orange', 'Amla', 'Papaya', 'Banana', 'Almonds', 'Peanuts', 'Walnuts', 'Boiled egg (', 'Fish curry', 'Chicken curry', 'Tandoori chicken', 'Sambar', 'Chapati/Roti', 'Mixed dal', 'Whole moong', 'Sprouted moong poha', 'Vegetable poha', 'Dal makhani', 'Pea paneer curry', 'Mango, ripe', 'Pomegranate', 'Flax seeds', 'Sesame ladoo', 'Dates', 'Potato fenugreek', 'Jackfruit, ripe', 'Muskmelon', 'Watermelon', 'Mutton korma', 'Maa chaane ki dal', 'Soya seekh'];
const LUNCH = ['Kidney bean curry', 'Chickpeas curry', 'Spinach paneer (', 'Pea paneer curry', 'Mixed dal', 'Whole moong', 'Dal makhani', 'Maa chaane ki dal', 'Potato fenugreek', 'Sambar', 'Fish curry', 'Chicken curry', 'Tandoori chicken', 'Lobia curry', 'Khatta channa', 'Egg curry', 'Curd, plain'];
const IDEAS = {
  Breakfast: ['Idli', 'Vegetable poha', 'Sprouted moong poha', 'Masala dosa', 'Moong bean dosa', 'Vegetable upma', 'Boiled egg (', 'Cow milk', 'Banana', 'Curd, plain', 'Papaya'],
  Snack: ['Guava', 'Orange', 'Banana', 'Papaya', 'Pomegranate', 'Almonds', 'Peanuts', 'Walnuts', 'Curd, plain', 'Boiled egg (', 'Cow milk', 'Dates', 'Pistachios'],
  Lunch: LUNCH, Dinner: LUNCH
};
const SHARE = { Breakfast: .25, Lunch: .35, Snack: .1, Dinner: .3 };   // usual share of the day's calories

const cache = new Map();
const named = names => { if (!cache.has(names)) cache.set(names, names.map(n => F.find(f => f.n.toLowerCase().startsWith(n.toLowerCase()))).filter(Boolean)); return cache.get(names); };
/* diet: '' anything, 'egg' vegetarian and egg, 'veg' vegetarian only */
export const suits = (f, diet) => diet === 'veg' ? f.diet === 0 : diet === 'egg' ? f.diet < 2 : true;

/* everyday foods richest in one nutrient: [[food, amount in one serving]] */
export const sources = (k, diet, n = 4) => named(COMMON).filter(f => suits(f, diet) && f.v[0] * f.ug / 100 <= 420).map(f => [f, f.v[at[k]] * f.ug / 100]).sort((a, b) => b[1] - a[1]).slice(0, n);

/* dishes that fit the calories left for this meal, ranked by how much of the day's shortfall one serving covers.
   Returns { room: kcal, list: [{ f, g: { k, n, u, v: amount, need, r: share so far } }] } */
export function suggest(slot, sum, t, meals, diet) {
  const rest = SLOTS.filter(x => SLOTS.indexOf(x) >= SLOTS.indexOf(slot) && !meals.some(m => m.slot === x)), left = t.kcal - sum[0];
  const share = left * SHARE[slot] / (rest.reduce((a, x) => a + SHARE[x], 0) || SHARE[slot]), room = Math.max(0, Math.min(share, t.kcal * SHARE[slot] * 1.5));   // capped, since a skipped log is not a skipped meal
  if (room < 60) return { room, list: [] };
  const gaps = [['p', 'protein', 'g'], ...MIC.map(([k, n, u]) => [k, n.replace(/ \(.*/, '').replace(/^./, c => c.toLowerCase()), u])].map(([k, n, u]) => ({ k, n, u, need: t[k] - sum[at[k]], r: sum[at[k]] / t[k] })).filter(g => g.need > 0).sort((a, b) => a.r - b.r);
  const focus = gaps.slice(0, 5), eaten = new Set(meals.flatMap(m => m.items.map(i => i.code))), used = {}, list = [];
  const pool = named(IDEAS[slot]).filter(f => suits(f, diet) && !eaten.has(f.code) && f.v[0] * f.ug / 100 <= room * 1.1).map(f => {
    const gain = focus.map(g => { const v = f.v[at[g.k]] * f.ug / 100; return { ...g, v, share: Math.min(1, v / g.need) }; }).sort((a, b) => b.share - a.share);
    return { f, gain, score: gain.reduce((a, g) => a + g.share, 0) };
  }).sort((a, b) => b.score - a.score);
  for (const x of pool) { const g = x.gain.find(g => !used[g.k] && g.share > .04) || x.gain[0]; if (!g || g.share < .04) continue; used[g.k] = 1; list.push({ f: x.f, g }); if (list.length === 3) break; }
  return { room, list };
}
/* foods that supplied most of a nutrient: [[name, amount]] */
export function topSources(items, k, days = 1, n = 5) {
  const by = {}; for (const i of items) { const q = short(i.n); by[q] = (by[q] || 0) + i.v[at[k]] * i.g / 100 / days; }
  return Object.entries(by).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
}
