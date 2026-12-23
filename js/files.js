/* Backups and spreadsheet files. Everything above "in the browser" is pure, so tests can run it in Node. */
import { KINDS, CLEAN, idOf, goodId, cleanProf, cleanTrack } from './model.js';
import { K } from './nutrition.js';
import { itemSource } from './foods.js';
import { today, iso, nice, plural } from './util.js';
import { phone } from './phone.js';

const APP = 'fitness-tracker', FORMAT = 3, OLDER = { 'calorie-tracker': 2 };   // OLDER: apps whose backups can be read too, with their newest format

/* ---------- backups ---------- */
export const backupName = (d = today()) => `fitness-tracker-backup-${d}.json`;

/* Each record passes the same checks as when it is saved. Rows without a proper id, or days without a date, are dropped, and so is one that is too odd to be checked. */
const tried = (job, otherwise) => { try { return job(); } catch { return otherwise; } };
function tidy(kind, rows) {
  const out = [], one = row => { const id = row && String(idOf[kind](row) ?? ''); if (row && goodId(kind, id)) out.push(CLEAN[kind](id, row)); };
  for (const row of Array.isArray(rows) ? rows : []) tried(() => one(row)); return out;
}
const records = all => {
  const out = Object.fromEntries(KINDS.map(kind => [kind, tidy(kind, all[kind])])), known = new Set(out.runs.map(r => r.id));
  out.tracks = (Array.isArray(all.tracks) ? all.tracks : []).filter(t => known.has(t?.id)).map(t => tried(() => { const c = cleanTrack(t); return c && { id: t.id, ...c }; })).filter(Boolean); return out;
};

/* all: what everything() in store.js returns. Only known settings and records are written, so a Gemini or Claude key can't end up in the file. */
export const packBackup = all => JSON.stringify({ app: APP, version: FORMAT, saved: all.saved || new Date().toISOString(), prof: cleanProf(all.prof), ...records(all) });

/* Reads the text of a chosen file. Whatever is wrong with it is thrown as an Error whose message can be shown as it is. */
export function readBackup(text) {
  let all = null; try { all = JSON.parse(text); } catch {}
  const newest = all?.app === APP ? FORMAT : typeof all?.app === 'string' && Object.hasOwn(OLDER, all.app) ? OLDER[all.app] : 0;
  if (!newest || !Array.isArray(all.meals)) throw new Error(/^\W*date,/.test(text)
    ? 'This is a spreadsheet file, which can’t be restored. Choose a backup, a file that ends in .json.'
    : `This isn’t a backup from this app, or part of it is missing. Backups have names like ${backupName()}.`);
  if (typeof all.version === 'number' && all.version > newest) throw new Error('This backup is from a newer version of the app. Reload the app to update it, then try again.');
  return { app: APP, version: FORMAT, saved: typeof all.saved !== 'string' || Number.isNaN(Date.parse(all.saved)) ? '' : all.saved, prof: tried(() => cleanProf(all.prof), {}), ...records(all) };
}

/* "212 meals, 18 runs, 40 days of water, weight and pulse, 6 foods" */
export function contents({ meals = [], days = [], foods = [], combos = [], runs = [] }) {
  const walks = runs.filter(r => r.type === 'walk'), parts = [[meals, 'meal', 'meals'], [runs.filter(r => r.type !== 'walk'), 'run', 'runs'], [walks, 'walk', 'walks'], [days, 'day of water, weight and pulse', 'days of water, weight and pulse'], [foods, 'food', 'foods'], [combos, 'saved meal', 'saved meals']];
  return parts.filter(([list]) => list.length).map(([list, one, many]) => plural(list.length, one, many)).join(', ');
}
/* the same with its date: "..., saved on 20 December", and the year when it isn't this one */
export function describe(file) {
  const what = contents(file) || 'Settings only', on = file.saved && iso(new Date(file.saved));
  return on ? `${what}, saved on ${nice(on, { day: 'numeric', month: 'long', year: on.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' })}` : what;
}

/* ---------- spreadsheets ---------- */
const COLUMN = {
  kcal: 'energy_kcal', p: 'protein_g', c: 'carbs_g', f: 'fat_g', fib: 'fibre_g', sug: 'sugars_g', sfa: 'saturated_fat_g', ca: 'calcium_mg', fe: 'iron_mg', mg: 'magnesium_mg', k: 'potassium_mg',
  na: 'sodium_mg', zn: 'zinc_mg', ph: 'phosphorus_mg', va: 'vitamin_a_ug', vc: 'vitamin_c_mg', fol: 'folate_ug', b1: 'thiamine_mg', b2: 'riboflavin_mg', b3: 'niacin_mg', b6: 'vitamin_b6_mg'
};
/* Text in a cell. A ' in front stops a spreadsheet from running a name such as "=1+1" as a formula. Some programs skip spaces before it, some know the wide
   forms of these signs, and where lists are split at semicolons a new cell can begin in the middle of a name. */
export const cell = s => `"${String(s ?? '').replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/(^|[;\t\r\n])(?=\s*[=+\-@＝＋－＠])/g, "$1'").replace(/"/g, '""')}"`;
const lines = rows => rows.map(r => r.join(',')).join('\n');

/* one line for each food in each meal, oldest first, with the nutrients in the amount that was eaten */
export function mealsCsv(meals) {
  const sorted = [...meals].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : a.t - b.t);
  return lines([['date', 'meal', 'meal_name', 'food', 'grams', 'source', ...K.map(k => COLUMN[k])],
    ...sorted.flatMap(m => m.items.map(i => [m.d, m.slot, cell(m.name), cell(i.n), Math.round(i.g), cell(itemSource(i)), ...i.v.map(x => Math.round(x * i.g) / 100)]))]);
}
export function daysCsv(days) {
  const sorted = [...days].sort((a, b) => a.d < b.d ? -1 : 1);
  return lines([['date', 'water_ml', 'weight_kg', 'steps', 'resting_heart_rate'], ...sorted.map(x => { const rest = (x.pulse || []).filter(p => p[2] === 'rest').map(p => p[1]); return [x.d, x.water ?? '', x.weight ?? '', x.steps ?? '', rest.length ? Math.min(...rest) : x.rest ?? '']; })]);
}
/* one line for each run or walk, oldest first */
export function runsCsv(runs) {
  const two = n => String(n).padStart(2, '0');
  return lines([['date', 'start', 'type', 'name', 'distance_km', 'moving_s', 'elapsed_s', 'pace_s_per_km', 'climb_m', 'active_kcal', 'steps', 'heart_rate_avg', 'heart_rate_max', 'source'],
    ...[...runs].sort((a, b) => a.t - b.t).map(r => { const at = new Date(r.t); return [r.d, `${two(at.getHours())}:${two(at.getMinutes())}`, r.type, cell(r.name), r.m / 1000, r.s, r.total, r.m > 0 ? Math.round(r.s / r.m * 1000) : '', r.up ?? '', r.kcal, r.steps ?? '', r.hr ?? '', r.hrMax ?? '', r.src]; })]);
}

/* ---------- in the browser ---------- */
/* Offers a file to the person. Resolves to false if they said no; throws an Error with a message to show if it can't be saved.
   The type matters: Android would add .csv to a backup's name, and then not offer it when it is time to restore. */
/* the iPhone app shows its share sheet, from which a file can be saved, sent or printed */
const hand = async ({ name, data, type }) => { const bytes = new Uint8Array(await new Blob([data]).arrayBuffer()); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return phone.ask('share', { name, type, data: btoa(s) }); };
export async function saveFile({ name, data, type = 'text/plain' }) {
  if (phone) return hand({ name, data, type });
  const file = new Blob([data], { type }), a = document.createElement('a'), url = URL.createObjectURL(file);
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);   // slow phones may still be reading it
  return true;
}

/* The phone's share sheet, or a download where there is none */
export async function shareFile({ name, data, type }) {
  if (phone) return hand({ name, data, type }); const file = new File([data], name, { type }); if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return true; } return saveFile({ name, data, type });
}

/* Asks the browser not to clear this site's data when space runs low. Resolves to its answer, or null if it can't be asked. */
export async function keepData() {
  const s = globalThis.navigator?.storage; if (!s?.persist) return null;
  try { return await s.persisted() || await s.persist(); } catch { return null; }
}
export const isKept = async () => { try { return await navigator.storage.persisted(); } catch { return null; } };
