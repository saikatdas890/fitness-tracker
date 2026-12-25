/* All app state and every way to change it. Screens call useStore() to redraw on change, read S and the selectors below,
   and write only through the functions here. Writes show at once. One that fails stays on screen, is counted in S.unsaved, and is offered again. */
import { useState, useEffect } from './vendor/preact.js';
import { today, iso, newId, clamp, plural } from './util.js';
import { SLOTS, sumItems, zero, targets } from './nutrition.js';
import { KINDS, CLEAN, idOf, goodId, cleanProf, cleanTrack } from './model.js';
import { browserDisk } from './disk.js';
import { setCustomFoods, short } from './foods.js';
import { again } from './plate.js';
import { toast } from './notify.js';

export const S = {
  ready: false, trouble: '',                                   // trouble: why saved data can't be reached, shown as a banner
  brought: 0,                                                  // meals copied from Calorie Tracker at the first start
  unsaved: 0,                                                  // changes that could not be saved so far
  meals: new Map(), days: new Map(), foods: new Map(), combos: new Map(), runs: new Map(), prof: {},
  demo: false,                                                 // showing example data
  date: today(), tab: 'today',
  where: '',                                                   // 'browser' | 'memory'
};

let disk = null, index = null, real = null, applied = false, version = 0, arrived;
const loaded = new Promise(ok => { arrived = ok; });   // nothing is written before what is saved has been read, or it could be overwritten
const watchers = new Set();
export function emit() { index = null; version++; for (const f of [...watchers]) f(); }
export function useStore() {
  const [, turn] = useState(0), drawn = version;
  useEffect(() => { const f = () => turn(n => n + 1); watchers.add(f); if (version !== drawn) f(); return () => watchers.delete(f); }, []);   // catch a change made between drawing and subscribing
  return S;
}
export const goTo = d => { S.date = d > today() ? today() : d; emit(); };
export const setTab = t => { S.tab = t; emit(); };

/* ---------- loading ---------- */
const pending = new Map();   // writes that are not confirmed yet, or have failed: { kind, id, rec, failed }. They stay on screen through a refresh
const take = data => {
  const into = real || S;
  for (const k of KINDS) {
    into[k] = new Map(); for (const [id, row] of data[k]) try { into[k].set(String(id), CLEAN[k](id, row)); } catch (e) { console.error(`One of ${k} is damaged`, e); }   // which should not keep someone from all the others
    for (const [key, w] of pending) if (w.kind === k) w.rec ? into[k].set(w.id, w.rec) : into[k].delete(w.id);
  }
  const p = cleanProf(pending.has('prof') ? pending.get('prof').rec : data.prof);
  into.prof = p; if (real) S.prof = p;
  setCustomFoods([...(real || S).foods.values()]);
  S.ready = applied = true; S.trouble = ''; S.brought ||= data.brought || 0; arrived(); emit();
};
/* Resolves once saved data is on screen */
export async function start() {
  const say = text => { S.trouble = text; emit(); };
  const slow = setTimeout(() => { if (!applied) say('What you saved can’t be reached yet. Still trying.'); }, 6000);
  try { disk = await browserDisk(); S.where = disk.kind; await disk.load(d => { clearTimeout(slow); take(d); }); }
  catch (e) { console.error(e); clearTimeout(slow); say('What you saved can’t be reached. Close the app and open it again.'); }
  return loaded;
}
/* ---------- reading ---------- */
function byDay() {
  if (index) return index; index = new Map();
  for (const m of S.meals.values()) { if (!index.has(m.d)) index.set(m.d, { meals: [] }); index.get(m.d).meals.push(m); }
  index.runs = [...S.runs.values()].sort((a, b) => b.t - a.t);
  for (const x of index.values()) { x.meals.sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.t - b.t); x.sum = sumItems(x.meals.flatMap(m => m.items)); }
  return index;
}
export const dayMeals = d => byDay().get(d)?.meals || [];
export const daySum = d => byDay().get(d)?.sum || zero();
export const hasMeals = d => byDay().has(d);
export const loggedDays = () => [...byDay().keys()].sort();
export const water = d => S.days.get(d)?.water || 0;
export const weights = () => [...S.days.values()].filter(x => x.weight).map(x => [x.d, x.weight]).sort((a, b) => a[0] < b[0] ? -1 : 1);
export const lastWeight = () => weights().at(-1)?.[1] ?? S.prof.wt ?? null;
/* The day's targets. With a day, what was burned in runs and walks on it is added to its calories, see burns(). */
export function goals(d) { const t = targets(S.prof); t.moved = d && burns() ? moved(d) : 0; t.kcal += t.moved; return t; }
/* The target of someone with an active day already has their activity in it, so it is only added for those who mostly sit, unless they choose */
export const burns = () => !!(S.prof.burn ?? !S.prof.act);
export const isFav = code => (S.prof.fav || []).includes(code);
/* runs and walks, newest first */
export const runs = () => byDay().runs;
export const dayRuns = d => runs().filter(x => x.d === d);
export const moved = d => dayRuns(d).reduce((a, x) => a + x.kcal, 0);
/* the same activity, already here: from another app, a file that was read before, or a second phone */
export const twin = r => runs().find(x => x.id !== r.id && ((r.ext && x.ext === r.ext) || Math.min(x.t + x.total * 1000, r.t + r.total * 1000) - Math.max(x.t, r.t) > Math.min(x.total, r.total) * 500));
/* readings of the pulse, oldest first: [ms, beats a minute, when] */
export const pulses = () => [...S.days.values()].sort((a, b) => a.d < b.d ? -1 : 1).flatMap(x => x.pulse || []);
/* the heart rate at rest on a day: the lowest reading taken at rest, or what a watch says */
export const restOf = d => { const x = S.days.get(d), l = (x?.pulse || []).filter(p => p[2] === 'rest').map(p => p[1]); return l.length ? Math.min(...l) : x?.rest || null; };
/* the meal to log next: the current one if it's empty, otherwise the next empty one */
export function openSlot(d, now) {
  const used = new Set(dayMeals(d).map(m => m.slot)), free = SLOTS.filter(x => !used.has(x));
  if (d !== today()) return free[0] || 'Snack';
  return free.find(x => SLOTS.indexOf(x) >= SLOTS.indexOf(now)) || now;
}
/* distinct earlier meals, newest first */
export function recentMeals(slot, n = 6) {
  const seen = new Set(), out = [];
  for (const m of [...S.meals.values()].sort((a, b) => (b.slot === slot) - (a.slot === slot) || b.t - a.t)) { const k = m.items.map(i => i.code || i.n).sort().join(); if (!k || seen.has(k)) continue; seen.add(k); out.push(m); if (out.length === n) break; }
  return out;
}

/* ---------- writing ---------- */
const body = (kind, rec) => { const { id, code, ...rest } = rec; return kind === 'days' ? rec : rest; };
const show = (kind, id, rec) => { rec ? S[kind].set(id, rec) : S[kind].delete(id); if (kind === 'foods') setCustomFoods([...S.foods.values()]); emit(); };
/* writes to one record go out one after another, so an older one never lands last */
const lines = new Map();
function inTurn(key, job) {
  const p = (lines.get(key) || Promise.resolve()).then(job, job), over = () => { if (lines.get(key) === p) lines.delete(key); };
  lines.set(key, p); p.then(over, over); return p;
}
const count = () => { const n = [...pending.values()].filter(w => w.failed).length; if (n !== S.unsaved) { S.unsaved = n; emit(); } };
/* Sends one change to where it is kept. A newer change to the same record takes its place. Resolves to whether it was saved. */
async function send(key, w) {
  w.failed = false; pending.set(key, w); count();
  try {
    await inTurn(key, () => pending.get(key) === w && (w.kind === 'prof' ? disk.setProf(w.rec) : w.rec ? disk.put(w.kind, w.id, body(w.kind, w.rec), w.track) : disk.del(w.kind, w.id)));
    if (pending.get(key) === w) pending.delete(key); count(); return true;
  } catch (e) {
    if (pending.get(key) !== w) return false;
    if (!w.rec && w.was) { pending.delete(key); count(); show(w.kind, w.id, w.was); toast('That could not be deleted.', 'Retry', () => commit(w.kind, w.id, null)); return false; }
    w.failed = true; count(); toast(/quota/i.test(e?.name + e?.code) ? 'Storage is full. Delete some old meals, then try again.' : 'That isn’t saved yet.', 'Retry', retry); return false;
  }
}
/* offer everything that failed once more */
export const retry = () => { for (const [key, w] of [...pending]) if (w.failed) send(key, w); };
/* track: the points of a run, saved with it */
async function commit(kind, id, rec, track) {
  if (!applied) await loaded;
  /* The example is a place to play: what is changed or deleted in it stays in it. Logging something new leaves it, and is kept. */
  if (S.demo && ['meals', 'runs'].includes(kind) && S[kind].has(id)) { show(kind, id, rec); return true; }
  if (S.demo && ['meals', 'days', 'runs'].includes(kind)) leaveDemo();
  const was = S[kind].get(id), w = { kind, id, rec, was, track }; pending.set(kind + ':' + id, w); show(kind, id, rec); return send(kind + ':' + id, w);
}
/* create or change a meal. Missing id, time or name are filled in. */
export function saveMeal(m) {
  const id = m.id || newId(), t = m.t || (m.d === today() ? Date.now() : +new Date(m.d + 'T12:00')), name = m.name || autoName(m.items);
  const rec = CLEAN.meals(id, { ...m, t, name }); return commit('meals', id, rec).then(ok => ok && rec);
}
/* "Idli, Sambar, Coconut chutney": what a meal is called until someone names it */
export const autoName = items => items.map(i => short(i.n)).filter((n, i, l) => l.indexOf(n) === i).slice(0, 4).join(', ').slice(0, 80);
/* Add items to a meal of the day. A meal that is already there grows, so each day keeps one breakfast, one lunch and so on.
   Shows "Added to lunch" with Undo unless quiet. Resolves to the saved meal. */
export async function logItems({ d, slot, items, name, thumb, quiet }) {
  if (S.demo) leaveDemo();
  const was = dayMeals(d).filter(m => m.slot === slot).at(-1), all = [...(was?.items || []), ...items], named = was && was.name !== autoName(was.items);
  const rec = await saveMeal({ ...(was || { d, slot }), items: all, name: named ? was.name : was ? autoName(all) : name || autoName(all), thumb: was?.thumb || thumb || '' });
  if (rec && !quiet) toast(`Added to ${slot.toLowerCase()}`, 'Undo', () => was ? commit('meals', was.id, was) : commit('meals', rec.id, null));
  return rec;
}
export async function removeMeal(m, quiet) { const played = S.demo; if (await commit('meals', m.id, null) && !quiet) toast('Meal deleted', 'Undo', () => played ? S.demo && show('meals', m.id, m) : commit('meals', m.id, m)); }
/* everything from one day once more on another */
export async function copyDay(from, to) {
  const ids = []; for (const m of dayMeals(from)) { const rec = await saveMeal({ d: to, slot: m.slot, name: m.name, thumb: m.thumb, items: m.items.map(again) }); if (rec) ids.push(rec.id); }
  if (ids.length) toast(`${plural(ids.length, 'meal')} added`, 'Undo', () => ids.forEach(id => commit('meals', id, null)));
}
/* Water, weight, steps or readings of the pulse for a day; pass 0 to clear a value. Taking something away from the example only changes the example. */
export async function patchDay(d, patch) {
  if (!applied) await loaded; const less = Object.values(patch).some(x => !x); if (S.demo && !less) leaveDemo();
  const x = CLEAN.days(d, { ...S.days.get(d), ...patch }), rec = Object.keys(x).length > 1 ? x : null; if (S.demo) { show('days', d, rec); return true; }
  return commit('days', d, rec);
}
/* more water, or less when ml is negative. Counts from what is saved, not from what a screen last showed */
export async function addWater(d, ml) { if (!applied) await loaded; if (S.demo && ml > 0) leaveDemo(); return patchDay(d, { water: clamp(water(d) + ml, 0, 20000) }); }
export async function saveWeight(d, kg) { await patchDay(d, { weight: kg }); const w = weights().at(-1); if (!S.demo && w && w[1] !== S.prof.wt) await saveProf({ wt: w[1] }); }   // targets follow the latest weight
/* one more reading of the pulse, or without one of them */
export const addPulse = (bpm, how, t = Date.now()) => { const d = iso(new Date(t)); return patchDay(d, { pulse: [...(S.days.get(d)?.pulse || []), [t, bpm, how]] }); };
export async function removePulse(p) { const d = iso(new Date(p[0])), had = S.days.get(d)?.pulse || [], left = had.filter(x => x[0] !== p[0]); await patchDay(d, { pulse: left.length && left }); toast('Reading deleted', 'Undo', () => patchDay(d, { pulse: had })); }
/* Create or change a run or a walk. track: its points, only needed when they are new. Resolves to the saved record */
export function saveRun(run, track) { const id = run.id || newId(), pts = track && cleanTrack(track), rec = CLEAN.runs(id, { ...run, track: pts || run.track }); return commit('runs', id, rec, pts || undefined).then(ok => ok && rec); }
export async function trackOf(run) { if (!run.track) return null; if (S.demo) return demoTracks?.(run) || null; const w = pending.get('runs:' + run.id); return cleanTrack(w?.track || await disk.track(run.id)); }
export async function removeRun(run) {
  const played = S.demo, track = await trackOf(run).catch(() => null);
  if (await commit('runs', run.id, null)) toast(run.type === 'walk' ? 'Walk deleted' : 'Run deleted', 'Undo', () => played ? S.demo && show('runs', run.id, run) : commit('runs', run.id, run, track || undefined));
}
export const log = { add: x => disk.log.add(x), read: () => disk.log.read(), clear: () => disk.log.clear() };   // of a recording in progress, see live.js
export function saveFood(f) { const code = f.code || 'my-' + newId(), rec = CLEAN.foods(code, { ...f, t: f.t || Date.now() }); return commit('foods', code, rec).then(ok => ok && rec); }
export async function removeFood(f) { if (await commit('foods', f.code, null)) toast('Food deleted', 'Undo', () => commit('foods', f.code, CLEAN.foods(f.code, f))); }
export function saveCombo(c) { const id = c.id || newId(), rec = CLEAN.combos(id, { ...c, t: c.t || Date.now() }); return commit('combos', id, rec).then(ok => ok && rec); }
export async function removeCombo(c) { if (await commit('combos', c.id, null)) toast('Saved meal deleted', 'Undo', () => commit('combos', c.id, c)); }
export async function saveProf(patch) {
  if (!applied) await loaded; const rec = cleanProf({ ...S.prof, ...patch }); S.prof = rec; if (real) real.prof = rec;   // settings are the person's own, also while the example shows
  const w = { kind: 'prof', rec }; pending.set('prof', w); emit(); return send('prof', w);
}
/* routes that somebody sent, see ways.js */
export const saveRoute = ({ way, type, name = '' }) => saveProf({ routes: [{ way, type, name, t: Date.now() }, ...(S.prof.routes || []).filter(r => r.way !== way)] });
export async function removeRoute({ way }) { const had = S.prof.routes || []; await saveProf({ routes: had.filter(r => r.way !== way) }); toast('Route removed', 'Undo', () => saveProf({ routes: had })); }
export const toggleFav = code => saveProf({ fav: isFav(code) ? S.prof.fav.filter(c => c !== code) : [code, ...(S.prof.fav || [])] });

/* ---------- example data: look around in a filled-in month. None of it is ever saved ---------- */
let demoTracks = null;
export function enterDemo(data) { if (S.demo) return; real = { meals: S.meals, days: S.days, foods: S.foods, combos: S.combos, runs: S.runs, prof: S.prof }; S.meals = data.meals; S.days = data.days; S.runs = data.runs; demoTracks = data.track; S.demo = true; S.date = today(); emit(); }
export function leaveDemo() { if (!S.demo) return; Object.assign(S, real); real = null; S.demo = false; emit(); }

/* ---------- backup ---------- */
export async function everything() {
  if (S.demo) leaveDemo();
  const all = new Map((await disk.everyTrack()).map(([id, t]) => [String(id), t])); for (const w of pending.values()) if (w.track) all.set(w.id, w.track);   // what isn't saved yet belongs in the backup too
  const tracks = [...all].filter(([id]) => S.runs.has(id)).map(([id, t]) => ({ id, ...cleanTrack(t) }));
  return { app: 'fitness-tracker', version: 3, saved: new Date().toISOString(), prof: S.prof, meals: [...S.meals.values()].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.t - b.t), days: [...S.days.values()], foods: [...S.foods.values()], combos: [...S.combos.values()], runs: runs().slice().reverse(), tracks };
}
/* mode 'merge' adds what is in the file, and the file's entry is kept where both have the same one. Settings stay as they are here, and favourites and routes are put together.
   'replace' empties everything first. */
export async function restore(file, mode = 'merge') {
  if (!['fitness-tracker', 'calorie-tracker'].includes(file?.app) || !Array.isArray(file.meals)) throw new Error('not-a-backup');
  if (!applied) await loaded; if (S.demo) leaveDemo();
  const fresh = mode === 'replace', add = {}, next = {};
  for (const k of KINDS) {
    next[k] = new Map(fresh ? [] : S[k]); add[k] = [];
    for (const r of file[k] || []) { const id = r && String(idOf[k](r) ?? ''); if (r && goodId(k, id)) { const rec = CLEAN[k](id, r); next[k].set(id, rec); add[k].push([id, body(k, rec)]); } }
  }
  add.tracks = (file.tracks || []).filter(t => next.runs.has(t?.id)).map(({ id, ...t }) => [id, cleanTrack(t)]).filter(t => t[1]);
  const prof = cleanProf(fresh ? file.prof : { ...file.prof, ...S.prof, fav: [...(S.prof.fav || []), ...(file.prof?.fav || [])], routes: [...(S.prof.routes || []), ...(Array.isArray(file.prof?.routes) ? file.prof.routes : [])] });
  await disk.restore(add, prof, fresh);
  for (const [key, w] of [...pending]) if (fresh || add[w.kind]?.some(([id]) => id === w.id)) pending.delete(key);
  Object.assign(S, next, { prof }); setCustomFoods([...S.foods.values()]); count(); emit();
  return { meals: add.meals.length, days: add.days.length, foods: add.foods.length };
}
