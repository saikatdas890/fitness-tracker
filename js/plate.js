/* What is about to be logged: repeating earlier foods, adding helpings, swapping a dish, typing in calories.
   Pure functions over meal items (their shape is in model.js), shared by the add, meal, food and quick sheets. */
import { byCode, itemOf, measures, search } from './foods.js';
import { sumItems, at } from './nutrition.js';
import { num, fmt } from './util.js';

export const MOST = 5000;                                   // grams one item can weigh, as in model.js
const GRAMS = { id: 'g', one: 'g', many: 'g', g: 1 };
const round = (x, places = 1) => Math.round(x * 10 ** places) / 10 ** places;

export const kcalOf = items => sumItems(items)[0];
/* one food however it was logged: its code, or its name when it was estimated or typed in */
export const keyOf = x => x.code || 'n:' + x.n.toLowerCase();

/* food f in the amount of item it: by measure ("2 katoris") when f has that measure too, otherwise by weight */
export function sized(f, it) {
  const m = it.q && measures(f).find(x => x.one === it.m), o = m ? itemOf(f, it.q, m) : itemOf(f, it.g, GRAMS);
  return { ...o, g: num(o.g, 1, MOST) };
}

/* An item from an earlier meal, ready to log again in the same amount. Foods take today's values from the table.
   Estimates keep their own values. What the photo reader said about that one photo is dropped. */
export function again({ e, db, seen, sure, odd, ...it }) {
  const f = it.src !== 'ai' && byCode.get(it.code);
  return f ? sized(f, it) : it;
}

/* one more helping on the same line */
export function more(it, by) {
  const same = it.q && by.q && it.m === by.m, g = round(Math.min(MOST, it.g + by.g));
  return same && it.g + by.g <= MOST ? { ...it, g, q: round(it.q + by.q, 2) } : { ...it, g, q: undefined, m: it.q ? undefined : it.m };
}

/* What this person eats, from their meals.
     last    { food key: the item as it was last eaten }, so one tap adds the usual amount
     likely  foods to offer for a meal, best first: usual at this meal counts most, then how often and how lately */
export function habits(meals, now = Date.now()) {
  const last = new Map(), eaten = new Map();   // eaten: { food key: { slot: score } }
  for (const m of meals) for (const it of m.items) {
    const k = keyOf(it), s = eaten.get(k) || {}, was = last.get(k);
    s[m.slot] = (s[m.slot] || 0) + Math.exp(-Math.max(0, now - m.t) / 864e5 / 14); eaten.set(k, s);
    if (!was || m.t >= was.t) last.set(k, { t: m.t, it });
  }
  for (const [k, x] of last) last.set(k, x.it);
  const score = (k, slot) => { const s = eaten.get(k); return Object.values(s).reduce((a, x) => a + x, 0) + 7 * (s[slot] || 0); };
  return { last, likely: (slot, n = 10) => [...last].filter(([k]) => k !== 'n:' + UNNAMED.toLowerCase()).map(([k, it]) => [score(k, slot), it]).sort((a, b) => b[0] - a[0]).slice(0, n).map(x => again(x[1])) };
}

/* takes a change from Portion. Grams are kept as the chosen measure, or 28 g of peanuts would turn back into "1 handful" */
export const changed = ({ odd, ...it }, p) => ({ ...it, ...p, m: p.m || 'g' });   // odd: an amount that made no sense. Now somebody has looked at it

/* ---------- photo readings: an item can carry the reader's own estimate (e) and the food table's values (db), per 100 g ---------- */
export const twoSources = it => !!(it.e && it.db);
/* more than 40% apart, so the dish was probably cooked differently, or it is another dish */
export const farApart = it => twoSources(it) && Math.abs(it.db[0] - it.e[0]) / Math.max(it.e[0], 30) > .4;
export const switchSource = it => it.src === 'ai' ? { ...it, src: 'db', v: it.db } : { ...it, src: 'ai', v: it.e };

/* ---------- calories typed in by hand ---------- */
export const UNNAMED = 'Quick entry';
/* An item whose totals are exactly what was typed: { item }, or { error, field } when the numbers can't be right */
export function quickItem({ kcal, name, p, c, f }) {
  const [P, C, A] = [p, c, f].map(x => x || 0), energy = 4 * P + 4 * C + 9 * A;
  if (!(kcal > 0)) return { field: 'kcal', error: 'Enter the calories.' };
  if (kcal > MOST) return { field: 'kcal', error: `One entry goes up to ${fmt(MOST)} kcal. Check the number.` };
  const low = [['p', P, 'Protein'], ['c', C, 'Carbs'], ['f', A, 'Fat']].find(x => x[1] < 0);
  if (low) return { field: low[0], error: `${low[2]} can’t be below zero.` };
  if (energy > kcal * 1.6 + 25) return { field: 'kcal', error: `That much protein, carbs and fat has about ${fmt(energy, 0)} kcal, not ${fmt(kcal, 0)}. Check the numbers.` };   // fibre and rounding on packs explain smaller gaps
  const v = sumItems([]); v[at.kcal] = kcal; v[at.p] = P; v[at.c] = C; v[at.f] = A;
  return { item: { n: (name || '').trim() || UNNAMED, code: '', g: 100, u: 'serving', ug: 100, q: 1, m: 'serving', src: 'me', v } };
}

/* ---------- finding foods ---------- */
const plain = s => ' ' + s.toLowerCase().replace(/[(),/-]+/g, ' ');
/* search results, with foods this person has eaten (known) ahead of the rest when the typed words start words in their name.
   close: none of them has every word that was typed */
export function find(q, known, n = 40) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hits = search(q);
  const mine = hits.filter(f => { if (!known.has(f.code)) return false; const name = plain(f.n + ' ' + f.alias); return words.every(w => name.includes(' ' + w)); });
  return { list: [...mine, ...hits.filter(f => !mine.includes(f))].slice(0, n), total: hits.length, close: !!hits.close && !mine.length };
}
