/* Typed meals, matched by name to the food list. No key and no network.

     typed('2 roti with ghee, 1 katori dal and 150 g rice') -> { items: [meal items], missed: ['words that matched nothing'] }

   An amount nobody has at once ('65 idli', '3 kg rice') is taken as one usual serving, and the item has odd: true so that it can be checked.

   It works in three steps: cut the text into amounts and names, find the food each name means, turn the amount into grams. */
import { F, byCode, isRaw, itemOf, measures, myFoods } from './foods.js';

const table = rows => ({ __proto__: null, ...Object.fromEntries(Object.entries(rows).flatMap(([value, words]) => words.split(' ').map(w => [w, value]))) });   // null: or "constructor" would be in every table

/* ---------- the words that carry amounts ---------- */
const NUM = table({
  .25: 'quarter', .5: 'half aadha adha aadhi adhi aadhe', .75: 'pauna paune', 1: 'a an one ek', 1.25: 'sava sawa', 1.5: 'dedh derh', 2: 'two do couple', 2.5: 'dhai adhai',
  3: 'three teen few', 4: 'four char chaar', 5: 'five panch paanch', 6: 'six chhe chhah', 7: 'seven saat', 8: 'eight aath', 9: 'nine nau', 10: 'ten das', 11: 'eleven gyarah', 12: 'twelve dozen baarah barah'
});
const UNIT = table({
  katori: 'katori katoris katora vati wati', bowl: 'bowl bowls', cup: 'cup cups mug mugs', glass: 'glass glasses gilas', plate: 'plate plates', slice: 'slice slices', piece: 'piece pieces pc pcs nos tukda tukde',
  tablespoon: 'tablespoon tablespoons tbsp tbsps tbs', teaspoon: 'teaspoon teaspoons tsp tsps', spoon: 'spoon spoons spoonful spoonfuls chamach chammach', handful: 'handful handfuls mutthi', scoop: 'scoop scoops', serving: 'serving servings portion portions helping helpings'
});
const WEIGHT = table({ 1: 'g gm gms gr gram grams ml', 1000: 'kg kgs kilo kilos l ltr litre litres liter liters' });
/* grams for a measure the food does not list itself */
const ROUGH = { katori: 150, bowl: 200, cup: 200, glass: 250, plate: 250, slice: 30, piece: 50, tablespoon: 15, teaspoon: 5, spoon: 5, handful: 30, scoop: 60 };

const JOIN = new Set('and with aur plus n saath sath then also'.split(' '));
const LESS = new Set('without no less low minus bina'.split(' '));   // "tea without sugar": skip what follows
const SKIP = new Set(`of the some my i had have ate eaten eat took drank was were for in at on just about around approx approximately roughly small medium large big little bit
  regular normal home homemade made ka ki ke ghar wala wali today yesterday morning afternoon evening night breakfast lunch dinner snack snacks supper it is only full more extra from this to`.split(/\s+/));
/* words that add little: "plain dosa" is dosa, "potato curry" is potato */
const WEAK = new Set('plain curry sabzi sabji subzi subji bhaji hot garam warm cold fresh ripe boiled dry homemade indian style typical masala gravy cooked simple white'.split(' '));

/* ---------- what everyday words mean when nothing more is said: food code, then the words ---------- */
const SAY = {
  ASC096: 'roti, chapati, phulka, fulka, wheat roti, rotli', ASC097: 'paratha, parantha, prantha', ASC142: 'naan, butter naan, plain naan, naan bread', ASC143: 'bhatura, bhature, bhatoora', ASC107: 'puri, poori', U511: 'bread, toast, white bread, bread toast', U501: 'brown bread, wheat bread, atta bread',
  ASC155: 'dal, daal, dal curry, lentils, lentil soup, dal rasa', CT092: 'dal tadka, dal fry, tadka dal, yellow dal, toor dal, arhar dal', ASC165: 'rajma, rajma masala, rajma curry, kidney beans', ASC162: 'chole, chhole, choley, chana, chana masala, chole masala, channa masala, chickpeas, chickpea', ASC168: 'kadhi, kadhi pakoda, kadhi pakora, punjabi kadhi',
  ASC113: 'rice, chawal, bhaat, bhat, white rice, steamed rice, boiled rice, plain rice, cooked rice, sadam', BFP134: 'jeera rice, zeera rice, jeera pulao', ASC115: 'pulao, pulav, pulaav, veg pulao, vegetable pulao, pilaf', ASC123: 'biryani, biriyani, briyani, veg biryani', CT120: 'fried rice, veg fried rice, vegetable fried rice', BFP144: 'khichdi, khichri, khichadi, dal khichdi, moong dal khichdi',
  BFP269: 'bhindi, okra, lady finger, ladies finger, ladyfinger, bhindi masala, bhindi fry', BFP239: 'aloo, aloo curry, aloo sabzi, potato curry', CT090: 'bhaji, sabzi, sabji, subji, subzi, vegetable curry, mix veg, mixed veg', BFP204: 'soya, soyabean, soya chunks', CT121: 'spinach', ASC179: 'beans, french beans, green beans', E518: 'juice, fruit juice, fresh juice', ASC177: 'baingan, brinjal, eggplant, baingan bharta', ASC171: 'gobi, gobhi, cauliflower, gobi sabzi', ASC173: 'cabbage, patta gobi, pattagobhi', ASC175: 'methi, methi aloo', ASC217: 'saag, sarson saag',
  L003: 'paneer, plain paneer, raw paneer, cottage cheese', ASC222: 'paneer butter masala, butter paneer, paneer makhani, paneer makhanwala', ASC215: 'saag paneer', ASC381: 'paneer tikka', ASC226: 'kadai paneer, karahi paneer', BFP240: 'egg masala, anda masala',
  M004: 'egg, eggs, anda, ande, boiled egg', M007: 'omelette, omlette, omelet, omlet, egg omelette, egg omelet, anda omelette', ASC057: 'sunny side up, egg fry, bullseye, half fry', ASC059: 'egg bhurji, anda bhurji, bhurji, scrambled eggs, egg burji',
  ASC240: 'chicken, chicken masala, chicken gravy, murgh', BFP194: 'mutton, mutton curry, lamb curry, mutton masala', ASC246: 'fish, fish curry, machli', ASC247: 'fish fry',
  BFP148: 'dosa, sada dosa, dosai', ASC144: 'idli, idly', BFP436: 'vada, medu vada, vadai', BFP039: 'upma, rava upma, suji upma, uppittu', BFP045: 'poha, kanda poha, aloo poha, pohe', ASC361: 'samosa, aloo samosa', ASC352: 'pakora, pakoda, bhajiya, pyaz pakoda, kanda bhaji, onion bhaji', ASC134: 'noodles, chowmein, chow mein, hakka noodles, veg noodles', ASC375: 'burger, veg burger, aloo tikki burger', ASC036: 'sandwich, veg sandwich, vegetable sandwich',
  L520: 'curd, dahi, yogurt, yoghurt, plain yogurt', ASC273: 'raita, kheera raita', L002: 'milk, doodh', ASC021: 'lassi', L505: 'cheese, cheese slice', BFP301: 'salad, green salad, veg salad', ASC386: 'chutney, nariyal chutney', ASC507: 'pickle, achar, achaar, aam ka achar',
  ASC001: 'tea, chai, milk tea', CT099: 'masala chai, masala tea, adrak chai, ginger tea, doodh chai, elaichi chai', ASC002: 'coffee, milk coffee', ASC282: 'kheer, payasam', ASC293: 'halwa, halva, sooji halwa, sheera', ASC348: 'gulab jamun, gulabjamun', ASC343: 'ladoo, laddu, laddoo, besan laddu', ASC441: 'biscuit, biscuits', I501: 'ice cream, icecream, vanilla ice cream', ASC335: 'burfi, barfi, khoya burfi',
  H001: 'almond, badam', H012: 'peanut, moongfali', E012: 'banana, kela', E001: 'apple, seb', E039: 'mango, aam', E047: 'orange, santra', E026: 'grapes, angoor', ASC376: 'pizza'
};
/* A vegetable's name is the vegetable when it is counted or weighed ("2 aloo", "200 g bhindi"). Otherwise it is the dish ("roti and bhindi"), except for those people eat as they are: carrot, cucumber, tomato, onion, beetroot, radish, lemon, capsicum, corn, sweet potato, green chilli */
const FRESH = new Set('F002 D043 D075 G017 F001 F010 E033 D033 A008 F013 G008'.split(' ')), PRODUCE = /^([CDEFGJ]\d{3}|A008)$/;
const DRY = { __proto__: null, oats: 'A508' };                                                    // weighed or in spoons it is the dry food, in a bowl it is the porridge
const UNSWEET = { ASC001: 'CT100', CT099: 'CT100', ASC002: 'CT118', CT102: 'CT118', BFP008: 'CT101', ASC021: 'ASC022', V503: '' };   // the same without sugar, '' where the table has none
const WATER = new Set('water pani paani jal mineral drinking filtered soda sparkling bottled'.split(' '));
const NAMED_65 = new Set('chicken gobi gobhi cauliflower paneer fish mushroom veg egg prawn prawns corn mutton'.split(' '));   // chicken 65 is a dish
/* foods often typed side by side without a comma, such as "dal chawal" or "idli sambar" */
const LOOSE = new Set('roti chapati phulka rice chawal dal daal sabzi sabji dahi curd raita sambar sambhar chutney bhature bhatura puri poori naan bread butter ghee chai tea coffee milk omelette omelet egg eggs rajma chole chhole kadhi idli vada papad salad achar pickle sugar banana'.split(' ').map(key));
const PIECES = /pakora|pakoda|tikka|momo|manchurian|nugget|fritter|65\b/i;   // listed by the plate, but counted one by one

/* ---------- spelling: "chappathi", "chapatti" and "chapati" all become "capati" ---------- */
function key(w) {
  return w.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
    .replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/(\w\w[^s])s$/, '$1')
    .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/ck|q/g, 'k').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j')
    .replace(/([bcdgjkpst])h+/g, '$1').replace(/([aeiou])h(?![aeiou])/g, '$1').replace(/y/g, 'i').replace(/(.)\1+/g, '$1').replace(/^bria/, 'biria').replace(/[ei]*i[ei]*$/, 'i').replace(/e$/, 'a');
}
const keys = text => text.split(/\s+/).map(key).filter(Boolean);
/* one letter added, dropped, changed or swapped */
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0; while (a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/* ---------- names: each one a row of words, each word with its other spellings ("parantha/paratha") ---------- */
let seen = [], book = null;
const noise = w => JOIN.has(w) || SKIP.has(w);
const cut = text => text.toLowerCase().split(/[\s,;]+/).filter(w => !noise(w)).map(w => ({ alts: w.split('/').map(key).filter(Boolean), weak: WEAK.has(w) })).filter(t => t.alts.length);
/* head: the word that says what the food is, the last one before a comma or "with". Carrot halwa is a halwa, and rasam with lemon a rasam */
function row(text) {
  const r = cut(text), n = cut(text.toLowerCase().split(/,|\b(?:with|without|in)\b/)[0]).length || r.length;
  r.head = r.slice(0, n).findLastIndex(t => !t.weak); if (r.head < 0) r.head = n - 1;
  return r;
}
function names() {
  const mine = myFoods(); if (book && seen[0] === F && seen[1] === mine) return book; seen = [F, mine];
  const foods = [...mine, ...F].filter(f => !isRaw(f)).map(f => {
    const [, out, inside = ''] = f.n.match(/^([^(]*)\(?(.*?)\)?\s*$/) || [, f.n], rows = [out, inside, ...String(f.alias || '').split(/[,;|]/)].map(row).filter(r => r.length);
    return { f, rows, own: mine.includes(f), joined: rows.map(r => r.map(t => t.alts[0]).join('')) };
  });
  const say = new Map(Object.entries(SAY).flatMap(([code, l]) => byCode.has(code) ? l.split(', ').map(p => [keys(p).join(' '), byCode.get(code)]) : []));
  const produce = new Map(F.filter(f => PRODUCE.test(f.code)).reverse().flatMap(f => [f.n.split(/[,(]/)[0], ...(f.n.match(/\(([^)]*)/)?.[1] || '').split('/'), ...String(f.alias || '').split(',')].map(n => [keys(n).join(' '), f])));
  const words = new Set([...[...produce.keys()].flatMap(k => k.split(' ')), ...foods.flatMap(x => x.rows.flatMap(r => r.flatMap(t => t.alts))), ...[...say.keys()].flatMap(p => p.split(' '))]);
  return book = { foods, say, words, produce };
}
/* how far a name is from the typed words: 0 is the same name, 1 for each word that was not typed, Infinity when a typed word is missing */
function gap(r, typed, own) {
  const used = typed.map(k => r.findIndex(t => t.alts.includes(k))); if (used.includes(-1) || new Set(used).size < used.length || (!own && !used.includes(r.head))) return Infinity;
  const extra = r.reduce((a, t, i) => a + (used.includes(i) ? 0 : t.weak ? .3 : 1), 0);
  return extra + (used.every((x, i) => !i || x === used[i - 1] + 1) ? 0 : .5);
}
/* the food a few words mean, or null. exact: only when the words are the whole name */
function find(typed, exact) {
  const { foods, say } = names(), whole = typed.join(''); let best = null;
  for (const { f, rows, joined, own } of foods) {
    let g = joined.includes(whole) ? 0 : Infinity; for (const r of rows) g = Math.min(g, gap(r, typed, own));
    if (g < (best?.gap ?? Infinity)) best = { f, gap: g };
    if (!g) return best;
  }
  if (exact) return null;
  const said = say.get(typed.join(' ')); return said ? { f: said, gap: .1 } : best;
}
/* Cover a run of words with as few foods as fit well, so "dal chawal" gives two and "chicken curry" one.
   A cut is only allowed next to an everyday food, or "chicken biryani" would become two dishes. */
function cover(typed) {
  const best = [{ cost: 0, foods: [] }];
  for (let end = 1; end <= typed.length; end++) for (let from = Math.max(0, end - 6); from < end; from++) {
    const before = best[from]; if (!before || (from && !LOOSE.has(typed[from - 1]) && !LOOSE.has(typed[from]))) continue;
    const hit = find(typed.slice(from, end)); if (!hit) continue;
    const cost = before.cost + hit.gap + (from ? .8 : 0);
    if (cost < (best[end]?.cost ?? Infinity)) best[end] = { cost, foods: [...before.foods, { f: hit.f, from, end }] };
  }
  return best[typed.length]?.foods;
}
/* fix single typing mistakes in words that no food uses */
function spell(k) { const { words } = names(); if (words.has(k) || k.length < 5) return k; const close = [...words].filter(w => near(k, w)); return close.length ? close[0] : k; }
/* { foods, words } for the words of one entry; tries again without words such as "hot" and "plain" */
function match(raw) {
  for (const words of [raw, raw.filter(w => !WEAK.has(w))]) for (const fix of [x => x, spell]) { const foods = words.length && cover(words.map(w => fix(key(w)))); if (foods) return { foods, words }; }
  return null;
}

/* the vegetable or fruit itself, when that is what was meant. any: whether or not */
const BARE = new Set('raw fresh boiled steamed ripe plain cold sliced chopped grated'.split(' '));
function market(words, a, any) {
  const k = words.filter(w => !BARE.has(w)).map(w => spell(key(w))).join(' '), f = k && names().produce.get(k); if (!f) return null;
  const counted = a && (a.g || a.unit === 'piece' || (a.q != null && !a.unit)); return any || counted || words.includes('raw') || FRESH.has(f.code) || k === 'potato' ? f : null;
}

/* ---------- cutting the text into { amount, words, plain: without sugar } ---------- */
const FRACTION = { '¼': .25, '½': .5, '¾': .75, '⅓': .33, '⅔': .67 };
const tidy = text => text.toLowerCase().replace(/[’‘`]/g, "'").replace(/\b(?:7|seven)[\s-]*up\b/g, 'sprite').replace(/\b(?:(?:without|no|zero|bina|minus)[\s-]+(?:added\s+)?(?:sugar|cheeni|chini|shakkar|meetha)|sugar[\s-]*free|sugarless|unsweetened|pheeki|phiki|feeki)\b/g, ' nosugar ')
  .replace(/(^|[^\d,])(\d{1,3})((?:,\d{3})+)(?!\d)/g, (_, x, a, b) => x + a + b.replace(/,/g, '')).replace(/(^|[,;\n+&]\s*|\b(?:and|with|had|ate|about)\s+)(\d+),(\d{1,2})(?!\d)(?=\s*[a-z])/g, '$1$2.$3')   // "1,000 ml", and "1,5 roti" with a decimal comma
  .replace(/(\d*)\s*([¼½¾⅓⅔])/g, (_, n, f) => ` ${+n + FRACTION[f]} `)
  .replace(/(?:(\d+)\s+)?(\d+)\s*\/\s*([1-9]\d*)/g, (_, n, a, b) => ` ${Math.round((+(n || 0) + a / b) * 100) / 100} `)
  .replace(/(\d+)\s*(?:-|–|to)\s*(\d+)(?!\s*\/)/g, (_, a, b) => ` ${(+a + +b) / 2} `)                       // "2-3 roti"
  .replace(/\b([\d.]+|[a-z]+)\s+(?:and|aur)\s+(?:an?\s+)?half\b/g, (all, n) => +(NUM[n] ?? n) >= 1 ? ` ${+(NUM[n] ?? n) + .5} ` : all)   // "one and a half"
  .replace(/[x×*]\s*(\d)/g, ' $1').replace(/(\d)\s*[x×*](?![a-z])/g, '$1 ')
  .replace(/\.(?!\d)/g, ',').replace(/[&+]/g, ' and ').replace(/\bw\//g, ' with ').replace(/\bke saath\b/g, ' with ')
  .replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])-(?=\w)/g, '$1 ').replace(/[^\p{L}\p{N}.,;\n']+/gu, ' ');

/* 2 / half / 2 katori / 150 g, starting at token i: { q, unit, g, next } or null */
function amountAt(t, i) {
  const a = { q: null, unit: '', g: 0 }, from = i;
  for (; i < t.length; i++) {
    if (t[i] === '65' && i && NAMED_65.has(t[i - 1]) && !WEIGHT[t[i + 1]] && UNIT[t[i + 1]] !== 'piece') break;
    const n = /^\d*\.?\d+$/.test(t[i]) ? Math.min(+t[i], 1e6) : t[i] === 'do' && /^p[iy]/.test(t[i + 1] || '') ? undefined : NUM[t[i]] && +NUM[t[i]];   // "paneer do pyaza" is a dish
    if (n !== undefined && WEIGHT[t[i + 1]]) { a.g = n * WEIGHT[t[++i]]; continue; }
    if (n !== undefined) a.q = (a.q ?? 1) * n; else if (UNIT[t[i]] && !a.unit) a.unit = UNIT[t[i]]; else if (!(i > from && t[i] === 'of')) break;
  }
  return i > from ? { ...a, next: i } : null;
}
function entries(text) {
  const out = [];
  for (const chunk of tidy(text).split(/[,;\n]+/)) {
    const t = chunk.split(/\s+/).filter(w => w && !SKIP.has(w)), lead = !!amountAt(t, 0), start = out.length;   // lead: amounts come before names, as in "2 roti 1 dal"
    let cur = { words: [] }; const push = () => { if (cur.words.length) out.push(cur); else if (cur.a && out.length && !out.at(-1).a) out.at(-1).a = cur.a; cur = { words: [] }; };
    for (let i = 0; i < t.length; i++) {
      const a = amountAt(t, i);
      if (JOIN.has(t[i])) { push(); cur.joined = out.length > 0; }
      else if (t[i] === 'nosugar') (cur.words.length || out.length === start ? cur : out.at(-1)).plain = true;
      else if (LESS.has(t[i])) { while (i + 1 < t.length && !JOIN.has(t[i + 1]) && !amountAt(t, i + 1)) i++; }
      else if (a) { if (cur.words.length && (lead || cur.a)) push(); cur.a = a; i = a.next - 1; if (!lead && cur.words.length) push(); }
      else cur.words.push(t[i]);
    }
    push();
  }
  return out;
}

/* ---------- amounts to meal items ---------- */
const vessel = m => m.id === 'g' || m.id === 'ml' || /bowl|katori|plate|glass|cup|spoon|serving|portion|handful|dish|mould|100 g/.test(m.one);
/* more than anybody has at once, so probably a slip */
const tooMuch = (f, grams, q = 0, m = null) => grams * f.v[0] / 100 > 2500 || grams > (/glass|cup/.test(f.u) ? 3000 : 1500) || (m && q > (vessel(m) ? 12 : m.g < 10 ? 100 : 24));
/* a food in the amount somebody wrote, or one usual serving. odd: true when the amount was not believable and one serving stands in for it */
export function sized(f, a) {
  const ms = measures(f), g = ms.at(-1), own = ms[0], once = () => ({ ...itemOf(f), odd: true });
  const weigh = grams => tooMuch(f, grams) ? once() : itemOf(f, Math.max(1, Math.round(grams)), g), of = (q, m) => m.id === 'g' ? weigh(q * f.ug) : tooMuch(f, q * m.g, q, m) ? once() : itemOf(f, Math.max(.25, q), m);
  if (!a) return itemOf(f);
  if (a.g) return a.g * (a.q ?? 1) <= 80 && / with milk/.test(f.n) ? itemOf(f) : weigh(a.g * (a.q ?? 1));   // "30 g cornflakes with milk" weighs only the cornflakes
  const q = a.q || 1, has = u => ms.find(m => m.one === u) || ms.find(m => m.id !== 'g' && m.one.split(' ').includes(u));
  if (a.unit && a.unit !== 'serving') {
    const m = a.unit === 'spoon' ? has('teaspoon') || has('tablespoon') : a.unit === 'piece' ? (vessel(own) ? ms.find(m => !vessel(m)) : own) : has(a.unit);
    if (!m && !vessel(own) && own.g >= 15 && /plate|bowl|katori|cup/.test(a.unit) && !PRODUCE.test(f.code)) return of(q * (f.count > 1 ? f.count : own.g < 75 ? 2 : 1), own);   // a plate of idlis or samosas is two of them
    return m ? of(q, m) : weigh(q * ROUGH[a.unit]);
  }
  if (a.unit) return own.id === 'g' ? of(q, own) : of(q * (f.count || 1), own);
  if (own.one === 'slice' && /pizza/i.test(f.n)) return of(q * 4, own);   // a whole one
  const pack = own.one.match(/^\d+/);   // "10 almonds" is one unit of ten
  if (pack) return of(Math.round(q / pack[0] * 4) / 4 || .25, own);
  if (!vessel(own)) return of(q, own);
  const each = ms.find(m => !vessel(m)); if (each) return of(q, each);
  return q > 1 && PIECES.test(f.n) ? weigh(q * 30) : q > 4 && q <= 40 ? of(1, own) : of(q, own);   // nobody means 20 handfuls by "20 peanuts"
}

export function typed(text) {
  const items = [], missed = [], list = entries(String(text || '').slice(0, 2000)), said = words => words.join(' ').slice(0, 60);
  for (let i = 0; i < list.length; i++) {
    const { a, words, plain, joined } = list[i], next = list[i + 1], core = words.filter(w => !WEAK.has(w));
    if (a?.q === 0 && !a.g) continue;                                                       // "0 roti"
    if (core.length && core.every(w => WATER.has(w)) && core.some(w => /^(water|pa+ni|jal)$/.test(w))) continue;
    if (!a && items.length && words.every(w => BARE.has(w))) continue;                      // "mango, ripe"
    const dry = DRY[core.join(' ')], weighed = dry && a && (a.g || /spoon/.test(a.unit));
    if (!weighed && next?.joined && !next.a && find([...words, ...next.words].map(key), true)) { next.words = [...words, ...next.words]; next.a = a; next.joined = false; continue; }   // "hot and sour soup"
    const one = weighed ? byCode.get(dry) : market(words, a); if (one) { items.push({ ...sized(one, a), seen: said(words) }); continue; }
    const hit = match(words), itself = !hit && market(words, a, true); if (itself) { items.push({ ...sized(itself, a), seen: said(words) }); continue; }
    if (!hit) { missed.push(words.join(' ').slice(0, 40)); continue; }
    for (const [n, { f: found, from, end }] of hit.foods.entries()) {
      const last = items.at(-1), f = plain && found.code in UNSWEET ? byCode.get(UNSWEET[found.code]) : found; if (!f) { missed.push(`${said(words)} without sugar`.slice(0, 40)); continue; }
      if (!a && joined && /^(L002|I502)$/.test(f.code) && last && /^(ASC00[12]|CT099|CT100|CT102|CT118)$/.test(last.code)) continue;   // the recipe for tea already has milk in it
      items.push({ ...sized(f, n ? null : a), seen: said(hit.words.slice(from, end)) });
    }
  }
  return { items: items.slice(0, 25), missed };
}
