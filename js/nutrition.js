/* Targets, allowances and totals. Pure functions: everything they need is passed in. */
import { num } from './util.js';

export const SLOTS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

/* order of the 21 values stored for every food, per 100 g */
export const K = ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'ca', 'fe', 'mg', 'k', 'na', 'zn', 'ph', 'va', 'vc', 'fol', 'b1', 'b2', 'b3', 'b6'];
export const at = Object.fromEntries(K.map((k, i) => [k, i]));

/* ICMR-NIN 2020 allowances: [man, woman]; an inner array varies by activity (sitting, moderate, heavy) */
export const MIC = [
  ['fib', 'Fibre', 'g', [[30, 40, 50], [25, 30, 40]]], ['fe', 'Iron', 'mg', [19, 29]], ['ca', 'Calcium', 'mg', [1000, 1000]], ['zn', 'Zinc', 'mg', [17, 13.2]],
  ['mg', 'Magnesium', 'mg', [440, 370]], ['k', 'Potassium', 'mg', [3500, 3500]], ['ph', 'Phosphorus', 'mg', [1000, 1000]], ['va', 'Vitamin A', 'µg', [1000, 840]],
  ['vc', 'Vitamin C', 'mg', [80, 65]], ['fol', 'Folate', 'µg', [300, 220]], ['b1', 'Thiamine (B1)', 'mg', [[1.4, 1.8, 2.3], [1.4, 1.7, 2.2]]],
  ['b2', 'Riboflavin (B2)', 'mg', [[2, 2.5, 3.2], [1.9, 2.4, 3.1]]], ['b3', 'Niacin (B3)', 'mg', [[14, 18, 23], [11, 14, 18]]], ['b6', 'Vitamin B6', 'mg', [[1.9, 2.4, 3.1], [1.9, 1.9, 2.4]]]];
export const CAP = [['na', 'Sodium', 'mg'], ['sfa', 'Saturated fat', 'g']];
export const MACRO = [['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']];
export const UNIT = { kcal: 'kcal', p: 'g', c: 'g', f: 'g', sug: 'g', ...Object.fromEntries([...MIC, ...CAP].map(m => [m[0], m[2]])) };
export const NAME = { kcal: 'Calories', p: 'Protein', c: 'Carbs', f: 'Fat', sug: 'Sugars', ...Object.fromEntries([...MIC, ...CAP].map(m => [m[0], m[1]])) };
export const plain = k => NAME[k].replace(/ \(.*/, '').replace(/^./, c => c.toLowerCase());   // "vitamin B6", "thiamine"

export const MIN_KCAL = 1200;

/* daily targets from the profile. p: { sex, age, wt, ht, act, goal, kcal } */
export function targets(p = {}) {
  const act = num(p.act ?? 0, 0, 2), sx = p.sex === 'm' ? 0 : p.sex === 'f' ? 1 : -1;
  const pick = a => { const v = i => Array.isArray(a[i]) ? a[i][act] : a[i]; return sx < 0 ? Math.max(v(0), v(1)) : v(sx); };
  const t = {}; for (const m of MIC) t[m[0]] = pick(m[3]);
  let kcal = 2000, pro = 54, how = 'a general 2,000 kcal day';
  const miss = [['sex', 'sex'], ['age', 'age'], ['wt', 'weight'], ['ht', 'height']].filter(([k]) => !p[k]).map(x => x[1]);
  if (miss.length && miss.length < 4) how += `, because your ${miss.join(' and ')} ${miss.length > 1 ? 'are' : 'is'} missing`;
  if (sx >= 0 && p.age >= 18 && p.wt > 0 && p.ht > 0) {
    const rest = 10 * p.wt + 6.25 * p.ht - 5 * p.age + (sx ? -161 : 5), burn = rest * [1.375, 1.55, 1.725][act], bmi = p.wt / (p.ht / 100) ** 2;   // Mifflin-St Jeor
    let adj = 0;
    if (p.goal === 'lose' && bmi >= 18.5) adj = -Math.min(500, Math.max(250, burn * .15));
    if (p.goal === 'gain') adj = Math.min(300, Math.max(150, burn * .08));
    kcal = Math.round(Math.max(sx ? 1200 : 1500, burn + adj) / 10) * 10; pro = p.wt * (p.goal && p.goal !== 'keep' ? 1.2 : .83); how = 'your details';
  }
  if (p.kcal >= MIN_KCAL) { kcal = num(p.kcal, MIN_KCAL, 6000); how = 'the number you set'; }
  t.kcal = kcal; t.how = how;
  t.p = Math.round(Math.min(pro, kcal * .3 / 4)); t.f = Math.round(kcal * .28 / 9); t.c = Math.round((kcal - t.p * 4 - t.f * 9) / 4);
  t.na = 2000; t.sfa = Math.round(kcal * .1 / 9); t.sug = Math.round(kcal * .1 / 4);
  t.water = num(p.water ?? 2000, 500, 6000);
  return t;
}

export const zero = () => K.map(() => 0);
/* items: [{ g, v }] with v per 100 g */
/* calories are rounded for each food, so the foods of a meal and the meals of a day add up to the totals on screen */
export const sumItems = items => items.reduce((a, it) => { for (let i = 0; i < a.length; i++) a[i] += i ? (it.v[i] || 0) * it.g / 100 : Math.round((it.v[0] || 0) * it.g / 100); return a; }, zero());
/* share of energy from protein, carbs and fat, 0 to 1 */
export const split = s => { const e = [s[1] * 4, s[2] * 4, s[3] * 9], q = e[0] + e[1] + e[2] || 1; return e.map(x => x / q); };

/* the meal someone is most likely logging at this hour; after midnight that is a snack, not breakfast */
export const nowSlot = (d = new Date()) => { const h = d.getHours(); return h < 4 ? 'Snack' : h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 19 ? 'Snack' : 'Dinner'; };
