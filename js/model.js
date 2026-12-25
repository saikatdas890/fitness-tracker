/* The shape of everything that is saved, and the checks each record passes on the way in.
   Records come from this browser, from older versions, from files and from the iPhone app, so nothing is trusted.

   meal   { id, d: 'YYYY-MM-DD', t: ms, slot, name, thumb: small JPEG data URL or '', items: [item] }
   item   { n: name, code: food code or '', g: grams, u: unit name, ug: grams in one unit, src: 'db' | 'ai' | 'me', v: [21 values per 100 g],
            q?, m?: amount and measure the person chose, such as 2 and 'katori'
            e?: the AI's own values, db?: the table's values, seen?: what the AI saw, sure?: 'high' | 'medium' | 'low' }
   day    { d, water?: ml, weight?: kg, steps?, rest?: heart rate at rest, pulse?: [[ms, beats a minute, 'rest' | 'after' | '']] }
   food   { code: 'my-...', n, u, ug, v, kind: 'food' | 'recipe' | 'pack', bar?: barcode, brand?, parts?: [item], out?: cooked grams, serves?, t,
            label?: { per: 100 | 1, salt?: 1, has: [keys] } how its label was typed and which values it gave, see pack.js }
   combo  { id, name, items: [item], t }
   run    { id, d, t: ms, type: 'run' | 'walk', name: '' until someone names it, note?, m: metres, s: seconds moving, total: seconds, kcal: on top of resting,
            up?, down?: metres climbed, steps?, hr?, hrMax?, src: 'gps' | 'indoor' | 'auto' | 'health' | 'file' | 'typed', ext?: its id elsewhere, lost?: seconds without a position, foot?: metres that were counted from steps because the position was too weak,
            unit, splits?: [[metres, seconds, climb, heart rate]], best?: { metres: seconds }, line?: small drawing of the route, track?: 1 when its points are kept }
   track  every point of a run: see pack() in track.js. Kept apart, and read when the run is opened
   prof   { sex, age, wt, ht, act, goal, kcal, diet, goalWt, water: ml a day, glass: ml, fav: [codes], theme, accent, seen: version of the last welcome,
            unit: 'mi', week: metres to cover in a week, hrMax, kind: the last thing recorded; on or off: say (speak while recording), still (pause when standing),
            burn (add activity to the day's calories), map, arm (start once the person moves), auto (record walks and runs by themselves, iPhone app), least: minutes such a recording must last,
            reach: { run, walk } how long someone's steps are compared with most people's, measured outdoors,
            routes: [{ way: its points, see packWay() in ways.js, type, name, t }] that somebody sent } */
import { num, isDate, iso } from './util.js';
import { K, SLOTS } from './nutrition.js';
import { EFFORTS } from './track.js';

export const KINDS = ['meals', 'days', 'foods', 'combos', 'runs'];
const text = (x, n) => typeof x === 'object' ? '' : String(x ?? '').slice(0, n);   // null, lists and objects have no place where a text belongs
const vals = v => K.map((_, i) => num(v?.[i]));
const list = x => Array.isArray(x) ? x : [];

export function cleanItem(i) {
  if (!i || typeof i !== 'object') return null;
  const o = { n: text(i.n || 'Food', 120), code: text(i.code, 60), g: num(i.g, 0, 5000), u: text(i.u, 40), ug: num(i.ug, 0, 5000) || 100, src: ['db', 'ai', 'me'].includes(i.src) ? i.src : 'db', v: vals(i.v) };
  if (i.q > 0 && i.m) { o.q = num(i.q, 0, 5000); o.m = text(i.m, 40); }
  if (Array.isArray(i.e)) o.e = vals(i.e);
  if (Array.isArray(i.db)) o.db = vals(i.db);
  if (i.seen) o.seen = text(i.seen, 60);
  if (['high', 'medium', 'low'].includes(i.sure)) o.sure = i.sure;
  return o;
}
const items = x => list(x).slice(0, 60).map(cleanItem).filter(Boolean);
const THUMB = /^data:image\/(jpeg|webp|png);base64,[\w+/=]+$/;

export const cleanMeal = (id, b = {}) => ({ id: String(id), d: isDate(b.d) ? b.d : '1970-01-01', t: num(b.t, 0, 1e14), slot: SLOTS.includes(b.slot) ? b.slot : 'Snack', name: text(b.name || 'Meal', 80), thumb: typeof b.thumb === 'string' && b.thumb.length < 6e4 && THUMB.test(b.thumb) ? b.thumb : '', items: items(b.items) });
export function cleanDay(id, b = {}) {
  const o = { d: id }; if (b.water > 0) o.water = num(b.water, 0, 2e4); if (b.weight > 0) o.weight = Math.round(num(b.weight, 20, 400) * 10) / 10;
  if (b.steps > 0) o.steps = Math.round(num(b.steps, 0, 2e5)); if (b.rest > 0) o.rest = Math.round(num(b.rest, 25, 220));
  const pulse = list(b.pulse).filter(x => x?.[0] > 0 && x[1] >= 25 && x[1] <= 240).slice(-60).map(x => [Math.round(num(x[0], 0, 1e14)), Math.round(x[1]), ['rest', 'after'].includes(x[2]) ? x[2] : '']); if (pulse.length) o.pulse = pulse;
  return o;
}
const ROUTE = /^[\d M]*$/, COLUMN = /^[?-~]*$/, MOST = { up: 2e4, down: 2e4, steps: 5e5, hr: 240, hrMax: 240, lost: 1e6, foot: 1e6 };
export function cleanRun(id, b = {}) {
  const t = num(b.t, 0, 1e14), s = Math.round(num(b.s, 0, 1e6)), o = { id: String(id), d: isDate(b.d) ? b.d : iso(new Date(t)), t, type: b.type === 'walk' ? 'walk' : 'run', name: text(b.name, 80), m: Math.round(num(b.m, 0, 1e6)), s, total: Math.max(s, Math.round(num(b.total, 0, 2e6))), kcal: Math.round(num(b.kcal, 0, 2e4)), src: ['gps', 'indoor', 'auto', 'health', 'file'].includes(b.src) ? b.src : 'typed', unit: b.unit === 'mi' ? 'mi' : 'km' };
  for (const [k, most] of Object.entries(MOST)) if (b[k] > 0) o[k] = Math.round(num(b[k], 0, most));
  if (b.note) o.note = text(b.note, 2000); if (b.ext) o.ext = text(b.ext, 120);
  const splits = list(b.splits).slice(0, 1000).map(x => [Math.round(num(x?.[0])), Math.round(num(x?.[1]) * 10) / 10, Math.round(num(x?.[2])), Math.round(num(x?.[3], 0, 240))]); if (splits.length) o.splits = splits;
  const best = Object.fromEntries(EFFORTS.map(([m]) => [Math.round(m), num(b.best?.[Math.round(m)])]).filter(x => x[1] > 0)); if (Object.keys(best).length) o.best = best;
  if (typeof b.line === 'string' && b.line.length <= 1500 && ROUTE.test(b.line)) o.line = b.line; if (b.track) o.track = 1; return o;
}
export function cleanTrack(b) {
  const n = Math.round(num(b?.n, 0, 2e5)), o = { n }; if (!n) return null;
  for (const k of ['s', 'lat', 'lng', 'alt', 'm', 'hr', 'cad', 'gap', 't']) if (typeof b[k] === 'string' && b[k].length < 3e6 && COLUMN.test(b[k])) o[k] = b[k]; return o;
}
export function cleanFood(id, b = {}) {
  const o = { code: String(id), n: text(b.n || 'My food', 120), u: text(b.u || 'serving', 40), ug: num(b.ug, 0, 5000) || 100, v: vals(b.v), kind: ['food', 'recipe', 'pack'].includes(b.kind) ? b.kind : 'food', t: num(b.t, 0, 1e14) };
  if (b.bar) o.bar = text(b.bar, 20).replace(/\D/g, '');
  if (b.brand) o.brand = text(b.brand, 80);
  if (b.label) o.label = { per: b.label.per === 100 ? 100 : 1, ...(b.label.salt ? { salt: 1 } : {}), has: list(b.label.has).filter(k => K.includes(k)) };
  if (b.kind === 'recipe') { o.parts = items(b.parts); o.out = num(b.out, 0, 1e5); o.serves = num(b.serves, 1, 100); }
  return o;
}
export const cleanCombo = (id, b = {}) => ({ id: String(id), name: text(b.name || 'Saved meal', 80), items: items(b.items), t: num(b.t, 0, 1e14) });

export function cleanProf(b) {
  b = b && typeof b === 'object' ? b : {}; const o = {};
  if (['m', 'f'].includes(b.sex)) o.sex = b.sex;
  if (b.age >= 18) o.age = Math.round(num(b.age, 18, 100));
  if (b.wt > 0) o.wt = num(b.wt, 25, 300);
  if (b.ht > 0) o.ht = num(b.ht, 100, 230);
  if (b.act !== undefined) o.act = Math.round(num(b.act, 0, 2));
  if (['keep', 'lose', 'gain'].includes(b.goal)) o.goal = b.goal;
  if (b.kcal >= 1200) o.kcal = Math.round(num(b.kcal, 1200, 6000));
  if (['egg', 'veg'].includes(b.diet)) o.diet = b.diet;
  if (b.goalWt > 0) o.goalWt = num(b.goalWt, 30, 300);
  if (b.water > 0) o.water = Math.round(num(b.water, 500, 6000));
  if (b.glass > 0) o.glass = Math.round(num(b.glass, 50, 1000));
  if (Array.isArray(b.fav)) o.fav = [...new Set(b.fav.filter(x => typeof x === 'string' && x.length <= 200))].slice(0, 300);
  if (['light', 'dark'].includes(b.theme)) o.theme = b.theme;
  if (['blue', 'teal', 'graphite'].includes(b.accent)) o.accent = b.accent;
  if (b.seen) o.seen = num(b.seen, 0, 1e4);
  if (b.unit === 'mi') o.unit = 'mi';
  if (b.week > 0) o.week = Math.round(num(b.week, 1000, 5e5));
  if (b.hrMax > 0) o.hrMax = Math.round(num(b.hrMax, 120, 230));
  if (b.least > 0) o.least = Math.round(num(b.least, 1, 120));
  if (['run', 'walk'].includes(b.kind)) o.kind = b.kind;
  const routes = list(b.routes).filter(r => typeof r?.way === 'string' && /^[\w~-]{4,12000}$/.test(r.way)).filter((r, i, l) => l.findIndex(x => x.way === r.way) === i).slice(0, 100).map(r => ({ way: r.way, type: r.type === 'walk' ? 'walk' : 'run', name: text(r.name, 60), t: num(r.t, 0, 1e14) })); if (routes.length) o.routes = routes;
  const reach = Object.fromEntries(['run', 'walk'].filter(k => b.reach?.[k] > 0).map(k => [k, num(b.reach[k], .6, 1.6)])); if (Object.keys(reach).length) o.reach = reach;
  for (const k of ['say', 'still', 'burn', 'map', 'auto', 'arm']) if (b[k] != null) o[k] = b[k] ? 1 : 0;
  return o;
}
export const CLEAN = { meals: cleanMeal, days: cleanDay, foods: cleanFood, combos: cleanCombo, runs: cleanRun };
export const idOf = { meals: m => m.id, days: x => x.d, foods: f => f.code, combos: c => c.id, runs: x => x.id };
/* Ids the app could have made itself. A food with the code of a built-in one would take its place. */
export const goodId = (kind, id) => kind === 'days' ? isDate(id) : /^[\w.~:@+-]{1,200}$/.test(id) && (kind !== 'foods' || id.startsWith('my-'));
