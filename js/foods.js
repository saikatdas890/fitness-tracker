/* The food table: loading, names, search, and the household measures each food can be entered in. */
import { K } from './nutrition.js';
import { fmt } from './util.js';

/* Where a row's numbers come from, by its source number. The Indian recipe data had errors; tools/build_foods.py says what was put right and why. */
const INDB = 'Indian recipe data (INDB)', put = what => `${INDB}, ${what} corrected`;
export const SOURCE = [INDB, put('frying oil'), 'Indian food tables (IFCT 2017)', 'UK food tables', put('cooked weight'), 'Calculated from a typical recipe',
  put('salt'), put('frying oil and salt'), put('cooked weight and salt'), put('frying oil, cooked weight and salt'), put('chicken fat and salt'), put('chicken fat'), put('chicken fat, frying oil and salt'), put('frying oil and cooked weight'),
  put('ingredients'), put('ingredients and salt'), put('ingredients and cooked weight'), put('ingredients, frying oil and salt'), put('ingredients, frying oil and cooked weight'), put('ingredients, cooked weight and salt'), put('chicken fat, cooked weight and salt'), 'US food tables'];
export let F = [];                       // the built-in table
export let CATS = [];                    // [[key, label]]
export const byCode = new Map();         // built-in and personal foods
let mine = [];

/* A row of the file is [code, name, unit, grams in one unit, source, category, diet (0 veg, 1 egg, 2 meat or fish), other names, ...21 values per 100 g].
   In a food, u and ug are one ordinary serving and its weight: "roti" and 40 g, but "2 idlis" and 80 g. The single piece is in one and g1, and count says how many make a serving. */
function food(r, usual = {}, also = {}) {
  const [code, n, one, g1, src, cat, diet, alias] = r, count = usual[code] || 1;
  return { code, n, u: count === 1 ? one : `${amount(count)} ${count > 1 ? manyOf(one) : one}`, ug: Math.round(g1 * count * 10) / 10, src, cat, diet, alias, one, g1, count, also: also[code], v: r.slice(8) };
}
export async function loadFoods(url = 'foods.json') {
  const j = typeof url === 'string' ? await (await fetch(url)).json() : url;
  if (j.k.join() !== K.join()) throw new Error('foods.json has different nutrients');
  CATS = j.cats; F = j.f.map(r => food(r, j.usual, j.also)); F.forEach(f => byCode.set(f.code, f)); setCustomFoods(mine); tiers = j.tiers || [0, 0]; known = new Map(Object.entries(j.known || {}).map(([c, name]) => [byCode.get(c).n, name]));
  vocab = { id: new Map(), word: [], sound: [] }; index = new WeakMap(); fits = new Map(); order = new Map(F.map((f, i) => [f, i])); same = new Map();
  phrases = [];
  for (const group of j.same || []) { const single = group.filter(w => !w.includes(' ')); for (const w of single) same.set(sound(w), [...(same.get(sound(w)) || []), ...single.filter(x => x !== w)]); for (const w of group) if (w.includes(' ')) phrases.push([w, single[0]]); }
  if (globalThis.document) (globalThis.requestIdleCallback || (f => setTimeout(f, 1500)))(() => search('a'));   // build the index before the first letter is typed
  return F;
}
export function setCustomFoods(list) { for (const f of mine) byCode.delete(f.code); mine = list.map(f => ({ ...f, src: -1, cat: -1, diet: 0, alias: f.brand || '' })); for (const f of mine) byCode.set(f.code, f); }
export const myFoods = () => mine;
export const everyday = wide => F.slice(0, tiers[wide ? 1 : 0]);   // the table starts with what everybody knows. wide: and with what many know

/* ---------- browsing ---------- */
/* what people across India have at each meal, for whoever has not logged anything yet: food codes, vegetarian and not, the most common first */
export const POPULAR = {
  Breakfast: ['ASC001', 'ASC144', 'BFP044', 'ASC098', 'BFP148', 'BFP039', 'M004', 'U511', 'OSR100', 'L002', 'CT106', 'E012'],
  Lunch: ['ASC096', 'ASC113', 'ASC155', 'ASC165', 'CT090', 'L520', 'ASC240', 'ASC167', 'ASC162', 'ASC171', 'ASC246', 'ASC123'],
  Snack: ['ASC001', 'ASC361', 'E012', 'H001', 'ASC441', 'CT019', 'H012', 'CT104', 'E028', 'CT001', 'OSR114', 'ASC170'],
  Dinner: ['ASC096', 'ASC113', 'ASC155', 'ASC215', 'BFP269', 'OSR139', 'ASC240', 'BFP144', 'BFP240', 'L520', 'CT091', 'ASC191']
};

/* "Curd, plain (Dahi)" is "Curd, plain" for short and "Dahi" locally. What tells two foods apart stays in the short name: "White sauce (thin)" */
const TELLS = /^(toasted|grilled|wet|dry|curry|thin|medium|thick|steamed|baked|stirred|salted|vegetarian|with .*|(Indian|English) style)$/i;
const SHARED = /^([^/\s]+)\/(?:Lady's fingers|[^/\s]+)(?= (?:rice|chutney|curry|kofta|fry)\b)/i;   // "Eggplant/Brinjal rice" is eggplant rice
const brackets = n => [...n.replace(/\(([^()]*)\([^()]*\)\)/, '($1)').matchAll(/\(([^()]*)\)/g)].map(m => m[1].trim());
export function short(n) {
  const tells = brackets(n).find(x => TELLS.test(x)), name = n.replace(/\s*\(.*$/, '').replace(SHARED, '$1').split('/')[0].trim();
  return tells ? `${name} (${tells})` : name || n.trim();
}
let known = new Map();   // name of a food: the name most people know it by
export function local(n) {
  if (known.has(n)) return known.get(n);
  const other = SHARED.test(n) ? '' : n.replace(/\s*\(.*$/, '').match(/\/\s*([A-Z].*)$/)?.[1] || '';   // "Chapati/Roti"
  const name = (brackets(n).filter(x => !TELLS.test(x)).at(-1) || other).replace(/^([^/\s]+)\/(?:[^/\s]+\/)*[^/\s]+(?= )/, '$1').split('/')[0].trim();   // "Suji/Rava upma" is suji upma
  return name.toLowerCase() === short(n).toLowerCase() ? '' : name;
}
export const sourceOf = f => f.src === -1 ? { food: 'Your food', recipe: 'Your recipe', pack: 'From the pack' }[f.kind] || 'Your food' : SOURCE[f.src] || 'Food table';
/* where a logged item's numbers came from */
export const itemSource = it => it.src === 'ai' ? 'AI estimate' : byCode.has(it.code) ? sourceOf(byCode.get(it.code)) : it.src === 'me' ? 'Entered by you' : 'Food table';

/* ---------- search ----------
   Every name of a food (its own, the local one in brackets, and the other names) is a row of words. A food is found when each typed word matches
   one of them: whole, as it is being typed, or spelled another way. The more of a name is typed the better it fits, and of foods that fit equally
   well the one people eat more comes first. */
const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’]/g, '');
const wordsOf = text => plain(text).split(/[^a-z0-9]+/).filter(w => w && !EMPTY.has(w));
const EMPTY = new Set('a an and n aur ka ke ki kay of or the in with'.split(' '));
const LIGHT = new Set('plain curry sabzi sabji subji masala gravy dry hot boiled ripe raw fresh cooked whole mixed indian style simple steamed one two'.split(' '));   // say little about which food it is

/* Words that sound alike become the same word: paneer and panir, chapati and chapathi, dosa and dosai, ladoo and laddu */
const heard = new Map();
function sound(w) {
  let s = heard.get(w); if (s) return s; s = w;
  if (s.length > 3) s = s.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^as]|[^a]a)s$/, '$1');
  s = s.replace(/ck|q/g, 'k').replace(/ch+/g, 'C').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/x/g, 'ks').replace(/([bdgjkpst])h+/g, '$1').replace(/([aeiou])h(?![aeiou])/g, '$1')
    .replace(/ie$|ey$/, 'y').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/y/g, 'i').replace(/(.)\1+/g, '$1').replace(/^bri/, 'biri');
  if (s.length > 3) s = s.replace(/e$/, 'a'); if (s.length > 4) s = s.replace(/ai$/, 'a');
  heard.set(w, s); return s;
}
/* one letter added, dropped, changed or swapped */
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/* the index: every word any food uses has a number */
let vocab = { id: new Map(), word: [], sound: [] }, index = new WeakMap(), fits = new Map(), order = new Map(), tiers = [0, 0];
let same = new Map(), phrases = [];   // sound of a word: other words for the same thing, and ["bottle gourd", "lauki"] for those of two words
function idOf(w) {
  let i = vocab.id.get(w);
  if (i === undefined) { i = vocab.word.length; vocab.id.set(w, i); vocab.word.push(w); vocab.sound.push(sound(w)); fits.clear(); }
  return i;
}
/* "Eggplant/Brinjal rice" is one row with two words for its first place. "Uzunne vada/Medu vada" is two rows. */
const rowsOf = text => { const parts = text.split('/'); return parts.length > 1 && parts.every(x => / /.test(x.trim())) ? parts : [text.replace(/\s*\/\s*/g, '/')]; };
function placesOf(text) {
  const line = ` ${wordsOf(text).join(' ')} `, extra = phrases.filter(([two]) => line.includes(` ${two} `));
  return text.split(/[^\p{L}\p{N}\p{M}'’/]+/u).map(x => x.split('/').flatMap(wordsOf)).filter(x => x.length).map(words => {
    const more = [...new Set(words.flatMap(w => [...(same.get(sound(w)) || []), ...extra.filter(([two]) => two.startsWith(w + ' ')).flatMap(([, one]) => [one, ...(same.get(sound(one)) || [])])]))].filter(w => !words.includes(w));
    return { ids: words.map(idOf), more: more.map(idOf), weight: words.every(w => LIGHT.has(w)) ? .35 : 1 };
  });
}
/* an ingredient as it is before cooking. Somebody who types "baingan" for a meal means the dish */
export const isRaw = f => /, (raw|dry)\b|\(Kachch/.test(f.n);
function entry(f) {
  let e = index.get(f); if (e) return e;
  const inside = brackets(f.n), other = String(f.alias || '').split(/[,;|]/);
  const rows = (texts, base) => texts.flatMap(rowsOf).map(placesOf).filter(p => p.length).map(places => ({ places, base, total: places.reduce((a, p) => a + p.weight, 0) }));
  const names = [...rows([[f.n.replace(/\(.*$/, ''), ...inside.filter(x => TELLS.test(x))].join(' '), ...inside.filter(x => !TELLS.test(x)).flatMap(x => x.split(/[,;]/)), known.get(f.n) || ''], .5), ...rows(other, .1)];   // base: what one word of a longer name counts. Little in other names, or "milk" would find milk bread
  const rank = order.get(f), eaten = rank === undefined ? 12 : rank < tiers[0] ? 24 - 10 * rank / tiers[0] : rank < tiers[1] ? 10 - 5 * (rank - tiers[0]) / (tiers[1] - tiers[0]) : isRaw(f) ? -12 : 0;   // your own foods stand among the common ones
  index.set(f, e = { names, eaten }); return e;
}

/* how well a typed word fits each word of the index, from 0 to 1. Only the last word can still be unfinished */
function fitOf(w, i = 0, all = [w]) {
  const typing = i === all.length - 1, key = typing ? w : w + ' '; let q = fits.get(key); if (q) return q;
  const n = vocab.word.length, s = sound(w); let any = false; q = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = vocab.word[i], h = vocab.sound[i];
    q[i] = t === w ? 1 : h === s && s.length > 1 ? .96 : (t.startsWith(w) ? .5 + .3 * w.length / t.length : s.length > 3 && h.startsWith(s) ? .45 + .3 * s.length / h.length : 0) * (typing ? 1 : .6);
    if (q[i]) any = true;
  }
  if (!any && w.length > 4) for (let i = 0; i < n; i++) if (vocab.sound[i].length > 3 && near(s, vocab.sound[i])) { q[i] = .5; any = true; }   // a typing mistake
  q.any = any; if (fits.size > 60) fits.clear(); fits.set(key, q); return q;
}
const best = (place, q) => { let x = 0; for (const i of place.ids) if (q[i] > x) x = q[i]; for (const i of place.more) if (q[i] * .85 > x) x = q[i] * .85; return x; };
/* how well the typed words fit a food, 0 when one of them is missing */
function score(e, typed) {
  let top = 0;
  for (const { places, total, base } of e.names) {
    if (places.length < typed.length) continue;
    let sum = 0, weight = 0, used = 0, last = -1, back = 0;
    for (const q of typed) {
      let x = 0, at = -1; for (let i = 0; i < places.length; i++) if (!(used >> i & 1)) { const y = best(places[i], q); if (y > x) { x = y; at = i; } }
      if (!x) { sum = 0; break; }
      used |= 1 << at; sum += x; weight += places[at].weight; if (at < last) back = .03; last = at;
    }
    if (sum) top = Math.max(top, sum / typed.length * (base + (1 - base) * weight / total) * (base < .5 && sum < typed.length * .8 ? .7 : 1) - back);   // half a word of another name is a weak hint
  }
  if (top) return top * 100 + e.eaten;
  let sum = 0; for (const q of typed) { let x = 0; for (const n of e.names) for (const p of n.places) x = Math.max(x, best(p, q)); if (!x) return 0; sum += x; }   // the words are spread over several names
  return sum / typed.length * 45 + e.eaten;
}
/* "buttermilk" for "butter milk", "gulab jamun" for "gulabjamun", and "lauki" for "bottle gourd" */
function readings(words) {
  const known = w => vocab.id.has(w) || vocab.sound.includes(sound(w)), all = [words], line = ` ${words.join(' ')} `;
  for (const [two, one] of phrases) if (line.includes(` ${two} `)) all.push(line.replace(two, one).trim().split(' '));
  for (let i = 0; i + 1 < words.length; i++) if (known(words[i] + words[i + 1])) all.push([...words.slice(0, i), words[i] + words[i + 1], ...words.slice(i + 2)]);
  words.forEach((w, i) => { if (w.length > 5 && !known(w)) for (let k = 3; k < w.length - 2; k++) if (known(w.slice(0, k)) && known(w.slice(k))) { all.push([...words.slice(0, i), w.slice(0, k), w.slice(k), ...words.slice(i + 1)]); break; } });
  return all;
}
const typedWords = q => { const w = wordsOf(q).slice(0, 8); return w.length ? w : plain(q).match(/[a-z0-9]+/g) || []; };   // a lone "a" is the start of apple or almonds
/* true when a food goes by every word that was typed, in any spelling */
export const exact = (q, f) => { const e = entry(f), words = typedWords(q); return words.length > 0 && readings(words).some(r => score(e, r.map(fitOf)) > 0); };
/* Foods that match what was typed, best first. Everything, when nothing was typed.
   The list has close: true when even its first food lacks one of the words, as when "burger king" finds a burger. */
export function search(q, list = [...mine, ...F]) {
  if (!q.trim()) return list;
  const words = typedWords(q), found = new Map(); if (!words.length) return [];
  for (const f of list) entry(f);
  const rank = (typed, keep, less = 0) => { for (const f of list) { const s = score(index.get(f), typed); if (keep(s) && s - less > (found.get(f) || 0)) found.set(f, s - less); } };
  for (const r of readings(words)) rank(r.map(fitOf), () => true);
  if (words.length > 1 && Math.max(0, ...found.values()) < 95) for (const w of words) rank([fitOf(w)], s => s >= 95 && s < 125, 25);   // "dal chawal" is two foods, and each word is the whole name of one
  if (!found.size && words.length > 1) {   // no food has all of the words: those with most of them, such as "toned milk" or "dal chawal"
    const typed = words.filter(w => !LIGHT.has(w)).map(w => fitOf(w)).filter(q => q.any), times = new Map();
    if (typed.length * 2 >= words.length) for (const q of typed) for (const f of list) { const s = score(index.get(f), [q]); if (s) { found.set(f, (found.get(f) || 0) + s); times.set(f, (times.get(f) || 0) + 1); } }
    for (const [f, n] of times) found.set(f, found.get(f) / n + n * 200);
  }
  const at = new Map(list.map((f, i) => [f, i]));
  const out = [...found].sort((a, b) => b[1] - a[1] || at.get(a[0]) - at.get(b[0])).map(x => x[0]);
  return Object.assign(out, { close: out.length > 0 && !exact(q, out[0]) });
}

/* ---------- household measures ---------- */
const GRAMS = { id: 'g', one: 'g', many: 'g', g: 1, step: 10 }, ML = { id: 'ml', one: 'ml', many: 'ml', g: 1, step: 10 };   // a glass of any drink weighs about as much as water
/* what each holds, in ml. A plate is one full of rice */
const HOLDS = { teaspoon: 5, tablespoon: 15, katori: 150, cup: 150, glass: 200, bowl: 250, 'tall glass': 300, 'large bowl': 450, plate: 450 };
/* the others worth offering, by a food's own measure. Some kinds of food are served differently */
const BESIDE = { katori: ['bowl', 'tablespoon'], bowl: ['katori', 'tablespoon'], 'large bowl': ['bowl', 'katori'], cup: ['glass'], glass: ['cup', 'tall glass'], 'tall glass': ['glass'], tablespoon: ['teaspoon'], teaspoon: ['tablespoon'] };
const SERVED = { rice: { katori: ['bowl', 'plate', 'tablespoon'], bowl: ['katori', 'plate', 'tablespoon'], plate: ['bowl', 'katori'] }, world: { plate: ['bowl', 'katori'], katori: ['bowl'] }, fruit: { bowl: ['katori'], tablespoon: [] }, soup: { bowl: ['cup'], katori: ['bowl'] }, snack: { bowl: ['katori'], katori: ['bowl'] }, raw: { cup: [] } };
const tidy = g => g >= 40 ? Math.round(g / 5) * 5 : g >= 10 ? Math.round(g) : Math.round(g * 2) / 2;
/* what one tap on plus adds: half a katori or a large piece, one small piece, five nuts */
const stepOf = (one, g) => one === 'tablespoon' ? 1 : HOLDS[one] || one === 'handful' || g >= 60 ? .5 : g > 3 ? 1 : 5;

/* Ways to enter an amount of a food or a meal item: [{ id, one, many, g: grams in one, step }]. The most natural one is first, grams are last. */
export function measures(f) {
  const one = f.one || f.u, g1 = f.g1 || f.ug, kind = CATS[f.cat]?.[0], out = [];
  const add = (name, g, step = stepOf(name, g)) => { if (g > 0 && !out.some(m => m.one === name)) out.push({ id: name, one: name, many: manyOf(name), g, step }); };
  if (one && one !== '100 g') {
    add(one, g1);
    for (const x of f.also || []) add(...x);
    for (const x of SERVED[kind]?.[one] || BESIDE[one] || []) add(x, tidy(g1 * HOLDS[x] / HOLDS[one]));
  }
  if (kind === 'drink' && /glass|cup/.test(one)) out.push(ML);
  out.push(GRAMS); return out;
}
/* A meal item: `amount` of measure m, which is one of measures(f) or its id. Without them, one ordinary serving. */
export function itemOf(f, amount, m) {
  const ms = measures(f), u = (typeof m === 'string' ? ms.find(x => x.id === m) : m) || ms[0], own = ms[0].id === 'g' ? { one: f.u, g: f.ug } : ms[0];
  const q = amount ?? (u.id === 'g' || u.id === 'ml' ? f.ug : m ? 1 : f.count || 1);
  return { n: f.n, code: f.code, g: Math.round(q * u.g * 10) / 10, u: own.one, ug: own.g, src: f.src === -1 ? 'me' : 'db', v: f.v, ...(u.id === 'g' ? {} : { q, m: u.one }) };
}

/* ---------- amounts in words ---------- */
const FRAC = { .25: '¼', .5: '½', .75: '¾' };
export function amount(q) { const w = Math.floor(q), r = Math.round((q - w) * 100) / 100; return r === 0 ? fmt(w) : FRAC[r] ? (w || '') + FRAC[r] : fmt(q, 2); }
/* more than one of a unit: idlis, glasses, pastries, mangoes, slices of bread. Units that are plural already stay as they are, and so do g and ml */
const ODD = { chilli: 'chillies', half: 'halves', loaf: 'loaves', leaf: 'leaves', g: 'g', ml: 'ml', fish: 'fish' };
export const manyOf = (one, many) => many || String(one).replace(/^\S+(?= of )|\S+$/, w => ODD[w] || (/[^s]s$/.test(w) ? w : /(ss|x|z|ch|sh)$|(potat|tomat|mang)o$/.test(w) ? w + 'es' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's'));
/* "2 rotis", "1½ katoris" or "80 g". Meals saved by earlier versions can count in "10 almonds" */
export function portion(it) {
  const say = (q, one) => { const [, n, what] = /^(\d+) (.+)$/.exec(one) || []; return n ? `${amount(q * n)} ${what}` : `${amount(q)} ${q > 1 ? manyOf(one) : one}`; };
  if (it.q && it.m && it.m !== 'g') return say(it.q, it.m);
  const f = byCode.get(it.code), [one, g] = f?.one && f.u === it.u ? [f.one, f.g1] : [it.u, it.ug];
  if (it.m !== 'g' && one && one !== '100 g' && g) { const part = g < 15 ? 1 : 4, q = Math.round(it.g / g * part) / part; if (q >= .25 && Math.abs(q * g - it.g) < 1) return say(q, one); }   // no measure was chosen, but it comes to a whole number or a quarter
  return `${fmt(it.g)} g`;
}
