/* The recording in progress, from getting ready until it is saved.

     live.phase   'off'
                  'ready'  finding the position before the start
                  'wait'   starts by itself once the person moves
                  'on'     recording; live.st has the numbers, see state() in track.js
     live.trouble 'denied' | 'none' | '' why there is no position
     live.route   a route to follow, { type, name, pts, m }, see ways.js; kept beside the recording, so that it is still there after a break
     live.motion  'on'  steps are counted from the shaking of the phone; 'denied' it was not allowed; 'ask' it takes a tap; '' not tried, or there is none

   In a browser this page listens to the phone's position and counts its steps itself, which only works while it is on screen: the screen is kept on, and every few seconds
   what was seen is put on disk, so a recording survives a closed browser. In the iPhone app the phone records, see phone.js, and this only shows it. */
import { useEffect, useState } from './vendor/preact.js';
import { S, saveRun, saveProf, patchDay, trackOf, lastWeight, log, twin } from './store.js';
import { recorder, sketch } from './track.js';
import { stepCounter } from './steps.js';
import { phone } from './phone.js';
import { toast } from './notify.js';
import { timeOf, spell } from './move.js';
import { clamp } from './util.js';
import { fromHealth, fromSteps, withBeats } from './health.js';

export const live = { phase: 'off', kind: 'run', indoor: false, goal: null, route: null, fix: null, trouble: '', motion: '', st: null, away: 0, awake: null, strap: '' };   // away: seconds the page was out of sight; awake: whether the screen stays on
const watchers = new Set(), tell = () => { for (const f of [...watchers]) f(); };
export function useLive() { const [, turn] = useState(0); useEffect(() => { const f = () => turn(n => n + 1); watchers.add(f); return () => watchers.delete(f); }, []); return live; }
const ROUTE = 'ft-route';
export function follow(route) { live.route = route || null; try { route ? localStorage.setItem(ROUTE, JSON.stringify(route)) : localStorage.removeItem(ROUTE); } catch {} tell(); }
const followed = () => { try { const r = JSON.parse(localStorage.getItem(ROUTE)); if (Array.isArray(r?.pts)) live.route = r; } catch {} };
export const busy = () => live.phase === 'on' || live.phase === 'wait';

const IDLE = 15 * 60, MOVES = { run: 1.2, walk: .7 };   // seconds of standing after which a recording ends by itself; m/s that count as setting off
const speaks = () => S.prof.say !== 0, options = () => ({ type: live.kind, kg: lastWeight() || 70, unit: S.prof.unit || 'km', autoPause: S.prof.still !== 0, goal: live.goal, indoor: live.indoor, say: speaks(), reach: reachOf(live.kind) });
/* how long someone's steps are compared with most people's: as measured on the way outdoors, or else as long as they are tall */
const reachOf = kind => S.prof.reach?.[kind] || (S.prof.ht ? clamp(S.prof.ht / 170, .8, 1.25) : 1);

/* ---------- in the browser ---------- */
let engine = null, line = '', drawn = 0, fresh = [], saved = 0, watch = 0, timer = 0, screen_ = null, hidden = 0, free = null, wake = [], counter = null, shaken = 0, zero = 0;   // zero: steps on the counter when the recording began
/* everything that happens is a small list, [what, ms, ...], so that it can be saved and played again */
const DO = { b: t => engine.begin(t), f: (t, lat, lng, acc, alt, altAcc, speed) => engine.fix({ t, lat, lng, acc, alt, altAcc, speed }), s: (t, n, m, rate) => engine.steps(n, t, m ?? undefined, rate), h: (t, bpm) => engine.heart(bpm, t), p: t => engine.pause(t), r: t => engine.resume(t) };
const act = e => { DO[e[0]](...e.slice(1)); fresh.push(e); };
const flush = () => { if (!fresh.length) return; const part = fresh; fresh = []; saved = Date.now(); log.add(part).catch(e => { console.error(e); fresh = [...part, ...fresh]; }); };

function speak(list) {
  const v = globalThis.speechSynthesis; if (!v || !speaks() || !list.length) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'transient'; } catch {}   // music gets quieter for a moment and doesn't stop
  for (const { text } of list) { const u = new SpeechSynthesisUtterance(text); u.lang = /^en/.test(navigator.language) ? navigator.language : 'en-GB'; v.speak(u); }
}
async function stayOn() {
  if (document.hidden || screen_) return; try { screen_ = await navigator.wakeLock.request('screen'); live.awake = true; screen_.addEventListener('release', () => { screen_ = null; }); if (live.phase === 'off') letGo(); } catch { live.awake = false; } tell();
}
const letGo = () => { screen_?.release().catch(() => {}); screen_ = null; };

function heard({ coords: c, timestamp }) {
  const now = Date.now(), t = Math.abs(timestamp - now) < 1e4 ? Math.round(timestamp) : now, f = ['f', t, c.latitude, c.longitude, c.accuracy, c.altitude, c.altitudeAccuracy, c.speed >= 0 ? c.speed : null];
  live.trouble = ''; live.fix = { acc: c.accuracy, t: now, at: [c.latitude, c.longitude] };
  if (live.phase === 'wait') setOff(f); else if (live.phase === 'on') act(f); if (live.phase !== 'on') tell();
}
/* Armed: three positions in a row with a walking speed start it, and it counts from the first of them */
function setOff(f) {
  wake.push(f); if (wake.length > 30) wake.shift(); if (f[4] > 35) return;
  const moving = x => x[7] != null ? x[7] > MOVES[live.kind] * .8 : false, l = wake.slice(-3), a = wake[0], gone = Math.hypot((f[2] - a[2]) * 111195, (f[3] - a[3]) * 111195 * Math.cos(f[2] * Math.PI / 180));
  if ((l.length === 3 && l.every(moving)) || gone > Math.max(25, f[4] * 2)) { const from = l.every(moving) ? wake.slice(-3) : wake; go(from[0][1], from); }
}
function lost(e) { live.trouble = e.code === 1 ? 'denied' : live.fix && Date.now() - live.fix.t < 2e4 ? '' : 'none'; tell(); }
function look() { if (watch || live.indoor) return; if (!navigator.geolocation) { live.trouble = 'none'; return; } watch = navigator.geolocation.watchPosition(heard, lost, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }); }
const unlook = () => { if (watch) navigator.geolocation.clearWatch(watch); watch = 0; };

/* The phone is shaken by each step. Every two seconds the recording hears how many there were, also when there were none */
function shake(e) {
  const a = e.accelerationIncludingGravity; if (a?.x == null) return; const n = counter.add(a.x, a.y, a.z, performance.now()), now = Date.now(); if (now - shaken < 2000) return; shaken = now;
  if (live.phase === 'on') act(['s', now, n - zero, null, counter.rate]);
  else if (live.phase === 'wait' && n - zero >= 8 && counter.rate) { const from = zero; go(now - (n - zero) / counter.rate * 60000); zero = from; act(['s', now, n - zero, null, counter.rate]); tick(); }   // where no position can tell that someone set off
}
/* Starts counting steps. iPhones ask whether a website may feel the motion, and only when it follows a tap; until Safari is closed they remember the answer. Resolves to whether it works */
export async function feel() {
  if (counter) return true; if (!globalThis.DeviceMotionEvent) return false;
  try { live.motion = DeviceMotionEvent.requestPermission && await DeviceMotionEvent.requestPermission() !== 'granted' ? 'denied' : 'on'; } catch { live.motion = 'ask'; }
  if (live.motion === 'on' && !counter && live.phase !== 'off') { counter = stepCounter(); addEventListener('devicemotion', shake); } tell(); return !!counter;
}
/* true where people will be asked: on iPhones and iPads. Other browsers have the question too, and answer it themselves */
export const asksMotion = () => !phone && live.motion !== 'on' && !!globalThis.DeviceMotionEvent?.requestPermission && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/* one window records at a time; another one leaves it alone */
const claim = () => new Promise(ok => { if (!navigator.locks) return ok(true); navigator.locks.request('fitness-recording', { ifAvailable: true }, l => { ok(!!l); return l && new Promise(done => { free = done; }); }).catch(() => ok(true)); });

function run() { clearInterval(timer); timer = setInterval(tick, 1000); addEventListener('pagehide', flush); document.addEventListener('visibilitychange', seen); }
function tick() {
  const now = Date.now(); if (now - drawn > 4000) { drawn = now; line = sketch(engine.points()); } live.st = { ...engine.state(now), line }; speak(engine.take()); if (now - saved > 5000) flush();
  if (live.st.mode === 'auto' && live.st.still > IDLE) { finish(now - live.st.still * 1000).then(r => r && toast('Finished by itself, after 15 minutes without moving')); return; }
  tell();
}
function seen() {
  if (document.hidden) { hidden = Date.now(); flush(); return; }
  stayOn(); if (hidden && live.phase === 'on') { const s = (Date.now() - hidden) / 1000; if (s > 15 && live.st?.mode === 'on') live.away += s; } hidden = 0; unlook(); look(); tick();   // iPhones sometimes stop sending positions after a break, until asked again
}
function stop() {
  clearInterval(timer); removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', seen); removeEventListener('devicemotion', shake); unlook(); letGo(); free?.(); free = null;
  engine = counter = null; line = ''; drawn = 0; fresh = []; wake = []; hidden = zero = 0; Object.assign(live, { phase: 'off', st: null, fix: null, away: 0, trouble: '', motion: '', goal: null }); tell();
}
/* from: positions that were heard before it was clear that this is the start */
function go(t, from = []) {
  const o = options(); engine = recorder(o); zero = counter?.count || 0; fresh = [['o', o]]; wake = []; live.phase = 'on'; live.away = 0; saved = 0; act(['b', t]); from.forEach(act); saveProf({ kind: live.kind }); run(); tick();
}

const web = {
  async ready() { live.phase = 'ready'; live.trouble = ''; look(); stayOn(); tell(); },
  async arm() {
    const felt = feel(); if (!await claim()) return toast('Another window of this app is recording.'); live.phase = 'wait'; wake = []; speak([{ text: 'Ready. Recording starts when you move.' }]); look(); await felt; zero = counter?.count || 0; stayOn(); document.addEventListener('visibilitychange', seenArmed); tell();
  },
  async begin() {
    speak([{ text: ' ' }]);   // iPhones only let a page speak later if it spoke during the tap
    if (!await feel() && live.indoor) { toast(live.motion === 'denied' ? 'Motion was not allowed, so steps can’t be counted. Close Safari completely, open this again and tap Allow.' : 'Steps can’t be counted on this device.'); return false; }   // outdoors they help where the position is weak
    if (!free && navigator.locks && !await claim()) { toast('Another window of this app is recording.'); return false; } go(Date.now()); return true;
  },
  async pause() { act(['p', Date.now()]); tick(); }, async resume() { act(['r', Date.now()]); tick(); },
  async finish(at = Date.now()) {
    flush(); const o = engine.end(at), said = engine.take(), kind = live.kind; clearInterval(timer); if (o.reach) saveProf({ reach: { ...S.prof.reach, [kind]: o.reach } }); const lost_ = live.away; stop(); speak(said); return keep(o, { lost: Math.max(o.run.lost, Math.round(lost_)) });
  },
  async drop() { stop(); await log.clear().catch(() => {}); },
  /* A recording that was cut off, because the browser was closed or ran out of memory, goes on where it was. After a longer break it is saved as it stood. */
  async recover() {
    const parts = await log.read().catch(() => []), list = parts.flat(), o = list.find(e => e[0] === 'o')?.[1]; if (!o) return; if (!await claim()) return;
    engine = recorder(o); let end = 0, had = 0; for (const e of list) if (DO[e[0]]) { DO[e[0]](...e.slice(1)); end = Math.max(end, e[1]); if (e[0] === 's') had = Math.max(had, e[2]); } engine.take(); const away = (Date.now() - end) / 1000;
    if (away > 1200 || !end) { const r = end && engine.end(end); stop(); if (r && await keep(r, {}, true)) toast(`Your last recording was saved. It stopped at ${timeOf(end)}, when the app was closed.`); return; }
    Object.assign(live, { phase: 'on', kind: o.type, indoor: o.indoor, goal: o.goal, away }); zero = -had; look(); stayOn(); if (!await feel()) addEventListener('click', feel, { once: true }); run(); tick(); if (away > 30) toast(`Still recording. ${spell(away)} are missing, while the app was closed.`); return true;
  }
};
const seenArmed = () => { if (live.phase !== 'wait') return document.removeEventListener('visibilitychange', seenArmed); if (!document.hidden) { stayOn(); unlook(); look(); } };

/* Saves what was recorded, unless hardly anything was. Resolves to the saved run, or null */
async function keep(o, more, quiet) {
  if (!o || (o.run.m < 30 && o.run.s < 60)) { await log.clear().catch(() => {}); if (!quiet) toast('Too short to save'); return null; }
  const rec = await saveRun({ ...o.run, ...more }, o.track); if (rec) await log.clear().catch(() => {}); return rec || null;
}

/* ---------- in the iPhone app ---------- */
/* what is chosen before the start is only known here */
const took = ({ kind, indoor, goal, ...s }) => { Object.assign(live, s, s.phase === 'on' || s.phase === 'wait' ? { kind, indoor, goal } : {}); tell(); };
/* What the phone has recorded since this page last looked, also by itself, and what other apps left in Apple Health. Resolves to the runs that are new */
let line_ = Promise.resolve([]);
export const collect = () => phone ? line_ = line_.catch(() => {}).then(bring) : Promise.resolve([]);   // one after another, or a run could be saved twice
async function bring() {
  const out = [];
  for (let some = true; some;) {   // a few at a time, for as long as any can be taken
    some = false; for (const x of await phone.ask('inbox')) { const rec = await keepOne(x); if (!rec) continue; some = true; await phone.ask('taken', { file: x.file }); if (rec.id) out.push(rec); }
  }
  return out;
}
/* Resolves to the new run, to true when it was here already, or to null when it could not be saved */
async function keepOne(x) {
  const own = { kg: lastWeight() || 70, unit: S.prof.unit || 'km' }; let made = x.health ? fromHealth(x.health, own) : x.steps ? fromSteps(x.steps, own) : { run: x.run, track: x.track }; if (x.beats?.length) made = withBeats(made, x.beats);
  const had = twin(made.run); if (!had) return await saveRun(made.run, made.track) || null; if (had.hr || !made.run.hr) return true;
  /* a watch measured the heart during a run that was recorded here */
  const both = withBeats({ run: had, track: await trackOf(had) }, x.health?.beats || x.beats || []); return await saveRun({ ...both.run, hr: both.run.hr || made.run.hr, hrMax: both.run.hrMax || made.run.hrMax }, both.track) ? true : null;
}
/* steps and the heart rate at rest for each day, from Apple Health or the phone itself: [{ d, steps, rest }] */
export async function takeDays(list) { for (const { d, steps, rest } of list) { const had = S.days.get(d) || {}, patch = {}; if (steps > (had.steps || 0)) patch.steps = steps; if (rest && rest !== had.rest) patch.rest = rest; if (Object.keys(patch).length && !S.demo) await patchDay(d, patch); } }
const app = phone && {
  ready: () => phone.ask('ready', { indoor: live.indoor }).then(took), arm: () => phone.ask('arm', options()).then(took),
  async begin() { const s = await phone.ask('begin', options()); took(s); saveProf({ kind: live.kind }); return s.phase === 'on'; },
  pause: () => phone.ask('pause').then(took), resume: () => phone.ask('resume').then(took), drop: () => phone.ask('drop').then(took),
  async finish() { took(await phone.ask('finish')); const l = await collect(); if (!l.length) toast('Too short to save'); return l.at(-1) || null; },
  async recover() { phone.on('live', took); phone.on('days', takeDays); took(await phone.ask('state')); return live.phase === 'on'; }
};

/* ---------- for the screens ---------- */
const now = app || web;
export const ready = kind => { if (kind) live.kind = kind; return now.ready(); };
export const change = patch => { Object.assign(live, patch); if (live.phase === 'ready' && 'indoor' in patch) app ? app.ready() : patch.indoor ? unlook() : look(); tell(); };
export const arm = () => now.arm(), begin = () => now.begin(), pause = () => now.pause(), resume = () => now.resume(), drop = () => now.drop(), recover = async () => { const going = await now.recover(); going ? followed() : follow(null); return going; };
let ending = null; export const finish = at => ending ||= now.finish(at).finally(() => { ending = null; follow(null); });
/* a heart rate from a strap */
export const beat = bpm => { if (engine && live.phase === 'on') act(['h', Date.now(), bpm]); };
