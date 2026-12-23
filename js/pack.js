/* What a pack or a pot says, as a food this app can use: barcode numbers, answers from Open Food Facts,
   labels typed in by hand, and recipes. Pure functions, so tests/pack.test.mjs can run them in Node.

   Foods hold 21 values per 100 g. A label only gives some of them, so `label` remembers how it was read:
     { per: 100 or 1 (values were given per 100 g or per serving), salt?: 1 (salt was given, not sodium), has: [keys it gave] }
   Values missing from `has` are unknown and count as 0 in the sums. */
import { K, at, sumItems } from './nutrition.js';
import { fmt } from './util.js';

const round = (x, digits = 4) => Number(x.toPrecision(digits));

/* ---------- barcode numbers ---------- */
/* the last digit of a retail barcode, worked out from the ones before it */
export const checkDigit = s => (10 - [...s].reverse().reduce((sum, d, i) => sum + d * (i % 2 ? 1 : 3), 0) % 10) % 10;
const adds = s => checkDigit(s.slice(0, -1)) === Number(s.at(-1));

/* UPC-E is a 12-digit UPC-A number with a run of zeros squeezed out */
function widen(s) {
  const [n, a, b, c, d, e, f, check] = s;
  const middle = f < '3' ? a + b + f + '0000' + c + d + e
    : f === '3' ? a + b + c + '00000' + d + e
    : f === '4' ? a + b + c + d + '00000' + e
    : a + b + c + d + e + '0000' + f;
  return n + middle + check;
}

/* any way of writing a retail barcode -> the 13 or 8 digits it is filed under, or '' when the check digit is wrong.
   Eight digits can be EAN-8 or UPC-E; `format` settles it when a scanner knows. UPC-E codes start with 0 in practice,
   and half of an Indian EAN-13 can pass for one that starts with 1, so those are refused. */
export function readBar(text, format = '') {
  const s = String(text ?? '').replace(/\D/g, '');
  if (!/[1-9]/.test(s)) return '';
  if (s.length === 13) return adds(s) ? s : '';
  if (s.length === 12) return adds(s) ? '0' + s : '';
  if (s.length !== 8) return '';
  if (!/upc.?e/i.test(format) && adds(s)) return s;
  const wide = s[0] === '0' ? widen(s) : '';
  return wide && adds(wide) ? '0' + wide : '';
}
/* what is wrong with a number someone typed: 'length', 'digit' or '' */
export function barTrouble(text) {
  const n = String(text ?? '').replace(/\D/g, '').length;
  return ![8, 12, 13].includes(n) ? 'length' : readBar(text) ? '' : 'digit';
}

/* ---------- servings ---------- */
const WEIGHT = /(\d+(?:[.,]\d+)?)\s*(kg|grammes?|grams?|gms?|gr|g|millilit(?:er|re)s?|ml|cl|dl|lit(?:er|re)s?|ltr|l)\b/g;
const TIMES = [[/^k/, 1000], [/^m/, 1], [/^c/, 10], [/^d/, 100], [/^l/, 1000], [/^g/, 1]];
/* every weight in a text, in grams. Drinks are given in ml, and 1 ml is taken as 1 g */
const weights = s => [...s.matchAll(WEIGHT)].map(([, n, unit]) => ({ g: Number(n.replace(',', '.')) * TIMES.find(([r]) => r.test(unit))[1], ml: !/^(kg|g)/.test(unit) }));

/* things a serving can be counted in. Any other word becomes "serving" */
const COUNTED = new Set(`bar biscuit bottle bowl bun burger cake can carton chapati chocolate cookie cracker cube cup cutlet date dosa egg fillet
glass idli jar katori khakhra ladoo momo muffin nugget packet papad pav piece pouch puff roll roti rusk sachet samosa sausage scoop slice spoon
stick tablespoon teaspoon toast toffee tortilla tub vada wafer waffle wrap`.split(/\s+/));
const SPELT = { __proto__: null, pack: 'packet', pkt: 'packet', pc: 'piece', pcs: 'piece', candy: 'piece', candies: 'piece', patty: 'piece', patties: 'piece', tbsp: 'tablespoon', tbs: 'tablespoon', tsp: 'teaspoon', laddu: 'ladoo', laddoo: 'ladoo', chapatti: 'chapati', chapathi: 'chapati' };
const counted = w => [w, w.replace(/s$/, ''), w.replace(/es$/, '')].map(x => SPELT[x] || x).find(x => COUNTED.has(x));
/* "Pieces" -> "piece": what one of them is called. Words it doesn't know stay as they are */
export const singular = w => counted(w.trim().toLowerCase()) || w.trim();
const COUNT = { __proto__: null, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: .5, '½': .5, '¼': .25, '¾': .75 };
const howMany = w => COUNT[w] ?? (/^\d/.test(w) ? w.split('/').map(x => Number(x.replace(',', '.'))).reduce((a, b) => a / b) : undefined);

/* "2 biscuits (15 g)" -> { u: 'biscuit', ug: 7.5 }. grams: the weight when the text doesn't give one.
   null when there is no believable weight */
export function serving(text, grams) {
  const s = String(text ?? '').slice(0, 100).toLowerCase(), all = weights(s), g = (all.find(x => !x.ml) || all[0])?.g ?? sane(grams, 2000);
  if (!(g >= 1 && g <= 2000)) return null;
  const words = s.replace(WEIGHT, ' ').match(/[a-z]+|\d+(?:[.,]\d+)?(?:\/\d+)?|[¼½¾]/g) || [], i = words.findIndex(counted);
  const n = i < 0 ? 0 : words.slice(Math.max(0, i - 3), i).map(howMany).filter(x => x > 0).at(-1) ?? 1;
  return Number.isInteger(n) && n > 0 && g / n >= 3 ? { u: counted(words[i]), ug: round(g / n) } : { u: 'serving', ug: round(g) };
}
/* "70 g" or "6 x 30 g" -> one pack, when it is small enough to finish at once */
function wholePack(quantity) {
  const { g, ml } = weights(words(quantity).toLowerCase())[0] || {};
  return g >= 1 && g <= 250 ? { u: ml ? 'pack' : 'packet', ug: round(g) } : null;
}

/* ---------- Open Food Facts ---------- */
/* Anyone can write anything there. A quantity of a hundred thousand digits kept the patterns here busy for a minute, with the app frozen */
const words = x => typeof x === 'string' || typeof x === 'number' ? String(x).slice(0, 200) : '';
/* a number typed by a stranger, or null when it is missing or can't be true */
function sane(x, max) {
  if (typeof x === 'string') x = /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(x.trim()) ? x.replace(/,/g, '') : x.trim().replace(',', '.');
  if (x === '' || !['number', 'string'].includes(typeof x)) return null;
  x = Number(x); return Number.isFinite(x) && x >= 0 && x <= max ? x : null;
}
/* our key: [their names, our units in one gram, most that 100 g of any food holds, in our units].
   They store everything in grams, and mg typed as g is a common slip, hence the limits. */
const THEIRS = {
  p: [['proteins'], 1, 100], c: [['carbohydrates', 'carbohydrates-total'], 1, 100], f: [['fat'], 1, 100],
  fib: [['fiber'], 1, 100], sug: [['sugars'], 1, 100], sfa: [['saturated-fat'], 1, 100],
  ca: [['calcium'], 1e3, 4000], fe: [['iron'], 1e3, 150], mg: [['magnesium'], 1e3, 2000], k: [['potassium'], 1e3, 20000],
  na: [['sodium'], 1e3, 40000], zn: [['zinc'], 1e3, 100], ph: [['phosphorus'], 1e3, 8000], va: [['vitamin-a'], 1e6, 30000],
  vc: [['vitamin-c'], 1e3, 5000], fol: [['folates', 'vitamin-b9'], 1e6, 5000], b1: [['vitamin-b1'], 1e3, 100], b2: [['vitamin-b2'], 1e3, 100],
  b3: [['vitamin-pp'], 1e3, 300], b6: [['vitamin-b6'], 1e3, 100]
};
const KJ = 4.184, OIL = 930;   // kJ in a kcal; kcal in 100 g of pure fat, with room for rounding

/* kcal in 100 g, from kcal or kJ. More than pure fat means the kJ figure was typed as kcal */
function energy(get) {
  const kcal = get('energy-kcal', 4000), kj = get('energy-kj', 17000) ?? get('energy', 17000);
  return [kcal || null, kj == null ? null : kj / KJ, kcal == null ? null : kcal / KJ].find(x => x != null && x <= OIL) ?? null;   // 0 kcal beside a kJ figure was only left empty
}

const ENTITY = { __proto__: null, amp: '&', quot: '"', apos: '’', lt: '<', gt: '>', nbsp: ' ' };
/* product names arrive with HTML entities, stray spaces and capital letters */
function tidy(s) {
  s = words(s).replace(/&(#39|#x27);/gi, '’').replace(/&([a-z]+);/gi, (m, e) => ENTITY[e.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim();
  if (/[a-z]/.test(s) || !/[A-Z]{4}/.test(s)) return s;
  return s.replace(/[A-Z]+/g, w => /[AEIOUY]/.test(w) ? w[0] + w.slice(1).toLowerCase() : w);   // "MTR RAVA IDLI" -> "MTR Rava Idli"
}

/* Their answer -> { food, ready, drink }, or null when they don't know the pack.
   food    ready for saveFood, with kind 'pack'
   ready   false when the name or the calories are missing, so the person has to add them
   drink   their "per 100 g" is really per 100 ml */
export function fromFacts(json, bar) {
  const p = json?.product;
  if (!p || typeof p !== 'object' || !json.status || json.status === '0' || json.status === 'failure') return null;
  const n = p.nutriments || {}, grams = weights(words(p.serving_size).toLowerCase())[0]?.g ?? sane(p.serving_quantity, 2000);
  const get = (name, max) => {
    const whole = sane(n[name + '_100g'], max), one = sane(n[name + '_serving'], 1e6);
    return whole ?? (one != null && grams > 0 ? sane(one * 100 / grams, max) : null);
  };
  const got = { kcal: energy(get) };
  for (const [k, [names, times, max]] of Object.entries(THEIRS)) got[k] = names.map(x => get(x, max / times)).find(x => x != null) ?? null;
  got.na ??= get('salt', 100) == null ? null : get('salt', 100) / 2.5;   // labels work out salt as 2.5 times sodium
  if (got.sug > got.c + .5 && got.c != null) got.sug = null;
  if (got.sfa > got.f + .5 && got.f != null) got.sfa = null;
  if (got.kcal === 0 && got.p * 4 + got.c * 4 + got.f * 9 > 20) got.kcal = null;   // a 0 that means "not filled in"

  const has = K.filter(k => got[k] != null), name = tidy(p.product_name_en) || tidy(p.product_name), brand = tidy(words(p.brands).split(',')[0]);
  if (!name && !brand && !has.length) return null;
  const v = K.map(k => got[k] == null ? 0 : round(got[k] * (THEIRS[k]?.[1] ?? 1)));
  const all = weights(`${words(p.serving_size)} ${words(p.quantity)}`.toLowerCase());
  return { food: { n: name, brand, bar: bar || readBar(p.code), ...portionOf(p), v, kind: 'pack', label: { per: 100, has } }, ready: !!name && got.kcal != null, drink: all.length > 0 && all.every(x => x.ml) };
}
/* the serving on the label, or else the whole pack. "100 g" only means that nobody filled it in */
function portionOf(p) {
  const one = serving(p.serving_size, p.serving_quantity);
  return one && !(one.u === 'serving' && one.ug === 100) ? one : wholePack(p.quantity) || { u: '100 g', ug: 100 };
}

/* ---------- a label typed in by hand ---------- */
/* the values a food label in India can carry, main ones first */
export const LABEL = ['kcal', 'p', 'c', 'f', 'fib', 'sug', 'sfa', 'na', 'ca', 'fe'];
export const MAIN = 4;

/* values: { kcal, p, ... } as typed, null where nothing was typed. per: 100, or 1 for one serving of ug grams.
   old: the food being edited, so vitamins the form doesn't show survive. Returns { v, label } */
export function fromLabel({ values, per, ug, salt }, old) {
  const to100 = per === 100 ? 1 : 100 / ug, v = old ? [...old.v] : K.map(() => 0), has = new Set(old?.label?.has);
  for (const k of LABEL) {
    const x = values[k] ?? null; x == null ? has.delete(k) : has.add(k);
    v[at[k]] = (x ?? 0) * (k === 'na' && salt ? 400 : 1) * to100;   // 1 g of salt on a label is 400 mg of sodium
  }
  return { v, label: { per: per === 100 ? 100 : 1, ...(salt ? { salt: 1 } : {}), has: K.filter(k => has.has(k)) } };
}
/* the other way round: exactly the numbers that were typed */
export function toLabel(food) {
  const per = food.label?.per === 100 ? 100 : 1, salt = !!food.label?.salt, has = food.label?.has || K.filter((k, i) => food.v[i] > 0);
  const back = k => round(food.v[at[k]] * (per === 100 ? 1 : food.ug / 100) / (k === 'na' && salt ? 400 : 1), 10);   // ten digits hide the rounding of binary fractions
  return { per, salt, values: Object.fromEntries(LABEL.map(k => [k, has.includes(k) ? back(k) : null])) };
}

/* A question to ask when numbers on a label don't fit together, or null. what: 'basis' when they look like values for 100 g.
   Never a reason to refuse them: alcohol, fibre and sweeteners all bend these rules. */
export function doubt({ v, u, ug, label }) {
  const [kcal, p, c, f, fib, sug, sfa] = v, has = k => label.has.includes(k), sum = p + c + f, one = label.per === 1 ? ug / 100 : 1, show = x => fmt(x * one, 0);
  /* labels differ on whether carbs include fibre, and whether fibre counts as energy */
  const about = p * 4 + c * 4 + f * 9, low = about - Math.min(fib, c) * 4, high = about + fib * 2, slack = Math.max(kcal * .25, 10), whole = has('p') && has('c') && has('f');
  const agrees = low <= kcal + slack && (!whole || high >= kcal - slack), small = label.per === 1 && ug < 95;
  if (small && agrees && sum > 105 && sum * one <= 105) return { what: 'basis', text: `Protein, carbs and fat weigh more than the ${fmt(ug)} g they are in. Are these values per 100 g?` };
  if (kcal > OIL) return { what: 'energy', text: `${label.per === 1 ? fmt(ug) : 100} g of food can’t hold ${show(kcal)} kcal. Is that the kJ figure${small ? ', or the value per 100 g' : ''}?` };
  if (sum > 105) return { what: 'weight', text: 'Protein, carbs and fat weigh more than the food itself. Is one of them off?' };
  if (has('c') && sug > c + .5) return { what: 'sugars', text: 'Sugars are part of carbs, but they are higher here. Is one of them off?' };
  if (has('f') && sfa > f + .5) return { what: 'fat', text: 'Saturated fat is part of fat, but it is higher here. Is one of them off?' };
  if (!agrees) return { what: 'sum', text: `Protein, carbs and fat come to about ${show(about)} kcal, but calories say ${show(kcal)}. Is one of them off?` };
  return null;
}

/* ---------- recipes ---------- */
/* A pot of food. parts: meal items; serves: servings it makes; out: grams once cooked, or 0 when nobody weighed it.
   Water that boils off changes the values per 100 g, never what is in the pot. */
export function cook(parts, serves = 1, out = 0) {
  const pot = sumItems(parts), raw = parts.reduce((g, i) => g + i.g, 0), weight = out > 0 ? out : raw;
  return { pot, raw, weight, ug: weight / serves, each: pot.map(x => x / serves), v: pot.map(x => weight ? x * 100 / weight : 0) };
}
