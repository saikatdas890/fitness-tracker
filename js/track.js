/* Turns raw positions into a run or a walk: distance, time, pace, climb, calories and splits.
   Pure and without imports, because it runs in three places: in the browser, in the tests, and inside the iPhone app, where Swift feeds it while the phone is locked.

     const e = recorder({ type: 'run', kg: 70 });   e.begin(t);
     e.fix({ t, lat, lng, acc, alt, altAcc, speed });   each position, t in ms
     e.steps(n, t); e.heart(bpm, t);                    steps since the start, also when there are no new ones; a heart rate
     e.pause(t); e.resume(t);
     e.state(t)                                         the numbers to show now
     e.take()                                           sentences to say out loud since the last time
     e.end(t)                                           { run, track, reach? }: a summary to keep in memory, every point, and how long this person's steps were

   Distances are metres, times seconds, pace seconds per km. */

/* ---------- on the ground ---------- */
const R = 6371008.8, rad = x => x * Math.PI / 180;
export const onEarth = (lat, lng) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;   // also false for what isn't a number
/* metres between two positions. Exact enough up to a few km, which is all that is ever asked */
export function apart(a, b) { const x = rad(b.lng - a.lng) * Math.cos(rad((a.lat + b.lat) / 2)), y = rad(b.lat - a.lat); return Math.hypot(x, y) * R; }

/* ---------- energy ----------
   Oxygen above rest per kg and metre on the flat, from the ACSM equations: 0.1 ml walking, 0.2 ml running, and 5 kcal for each litre.
   Slopes change that by the ratio Minetti measured (J Appl Physiol 2002) between -45% and +45%. */
const WALK = [280.5, -58.7, -76.8, 51.9, 19.6, 2.5], RUN = [155.4, -30.4, -43.3, 46.3, 19.5, 3.6], poly = (c, x) => c.reduce((a, k) => a * x + k, 0);
export const slopeCost = (running, grade) => { const c = running ? RUN : WALK, g = Math.max(-.45, Math.min(.45, grade)); return poly(c, g) / c[5]; };
/* kcal burned on top of resting, for m metres in s seconds */
export function energy({ m, s, kg = 70, running, grade = 0 }) { if (!(m > 0 && s > 0)) return 0; return m * (running && m / s > 1.7 ? .2 : .1) * slopeCost(running, grade) * kg / 1000 * 5; }

/* ---------- words ---------- */
const word = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export const spokenTime = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return [h && word(h, 'hour'), m && word(m, 'minute'), (x || !s) && word(x, 'second')].filter(Boolean).join(' '); };
export const UNITS = { km: { m: 1000, one: 'kilometre', many: 'kilometres' }, mi: { m: 1609.344, one: 'mile', many: 'miles' } };

/* ---------- smoothing ----------
   A filter that expects someone to keep moving the way they were. It steadies the position by as much as the phone says it may be off. */
function glide(q) {   // one direction; q: how hard a person changes speed, (m/s²)²
  let x = 0, v = 0, a = 0, b = 0, c = 0;   // position, speed, and how unsure each is
  return {
    set(p, r) { x = p; v = 0; a = r; b = 0; c = 4; },
    step(p, r, dt) {
      const a1 = a + dt * (2 * b + dt * c) + q * dt ** 4 / 4, b1 = b + dt * c + q * dt ** 3 / 2, c1 = c + q * dt * dt, k = a1 / (a1 + r), j = b1 / (a1 + r), off = p - (x + v * dt);
      x += v * dt + k * off; v += j * off; a = (1 - k) * a1; b = (1 - k) * b1; c = c1 - j * b1; return x;
    },
    get v() { return v; }, get x() { return x; }
  };
}

/* ---------- recording ---------- */
const LIMIT = { run: 9, walk: 4.5 };                 // m/s. Faster than this is a jump of the signal, or a car
const STILL = { run: [.7, 1.2], walk: [.35, .7] };   // m/s: slower than the first is standing, faster than the second is moving again
const GOOD = 20, USABLE = 40;                        // m of accuracy
const GAP = 12, ACROSS = { run: 6, walk: 2.5 };      // s without a position before the time in between is looked at on its own, and the fastest it can have been in m/s
const JOG = 2.05;                                    // m/s, about 8 min per km: from here on hardly anyone still walks
const FASTEST = 15, MOST_SPLITS = 1000;              // m/s that nobody has ever run, whatever a file says, and splits that are counted
const DARK = 6000, SPOKE = 10000;                    // ms without a good position before steps give the distance; a step counter that said something within this time is working
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const NEW = 12000;                                   // ms after the start in which nobody is told that they stand: it takes a few steps until they are recognised
const NAME = { run: 'Run', walk: 'Walk', auto: 'Recording' };

/* How long a step is in m at c steps a minute. Walking: from 7300 steps of people whose way was measured at the foot (StrideLengthEstimation). A run on the spot or on a treadmill can only be guessed */
export const stepLength = (running, c) => running && !(c > 0 && c < 130) ? .95 : Math.max(.56, Math.min(.74, .33 + .0038 * (c || 100)));

/* type 'auto' finds out by itself whether it is a run or a walk. indoor: distance comes from steps only. goal: { m } or { s }. reach: how long this person's steps are compared with most people's, or with what the step counter says. past: from a file, not happening now */
export function recorder({ type = 'run', kg = 70, unit = 'km', autoPause = true, goal = null, indoor = false, reach = 1, past = false } = {}) {
  const U = UNITS[unit] || UNITS.km, still = STILL[type] || STILL.walk, top = LIMIT[type] || LIMIT.run, across = ACROSS[type] || ACROSS.run, q = type === 'walk' ? .3 : .8;
  const pts = [], splits = [], said = [], gx = glide(q), gy = glide(q);
  let mode = 'idle', t0 = 0, now = 0, since = 0, halted = 0;                      // mode: idle, on, pause (by the person), auto (standing still), done; since: when this pause began; halted: ms of pauses so far
  let home = null, last = null, anchor = null, odd = 0, gps = 'none', lost = 0;   // anchor: where distance was last counted from; odd: jumps in a row; lost: seconds that were bridged
  let ran = 0, blind = false, all = [0, 0];                                       // ran: metres since the anchor by the phone's own speed; blind: part of them had none; all: the total by position and by speed where positions were good
  let m = 0, kcal = 0, up = 0, down = 0, alt = null, turn = null, counted = 0, jogged = 0;   // turn: the last height that counted; counted: moving seconds when distance last grew; jogged: metres run
  let speed = 0, pulse = 0, slow = 0, quick = 0, joined = false;                  // speed: calm enough to show; pulse: quick enough to notice a stop
  let steps = 0, stepSeen = 0, stepT = 0, cadence = 0, base = 0, bpm = 0, bpmT = 0, bpmMax = 0, bpmSum = 0, bpmN = 0;
  /* Outdoors the position gives the distance, and steps do where it is missing, too rough, or doesn't notice that someone walks, as in a building.
     feet: steps are in charge; foot: metres they made since distance last grew; onFoot: all that counted; spoke: when the counter last said something, woke: again after a silence; seen: the last good position;
     left: where and when positions were last in charge; back: what positions and steps have said since good ones returned; even: metres by position and by steps while both were good */
  let feet = false, foot = 0, onFoot = 0, spoke = -Infinity, woke = 0, seen = 0, left = null, back = null, even = [0, 0], trail = [], nudge = 0, fit = reach > 0 ? reach : 1;   // trail: where someone was in the last seconds of a stop; nudge: steps made while setting off again; fit: the reach that is used
  let mark = { m: 0, s: 0, up: 0, hr: 0, n: 0 }, slab = { m: 0, s: 0, alt: null }, told = {};

  const moving = t => mode === 'idle' ? 0 : Math.max(0, ((mode === 'pause' || mode === 'auto' || mode === 'done' ? since : t) - t0 - halted) / 1000);
  const tell = (k, text) => said.push({ k, text });
  const apartFrom = p => Math.hypot(gx.x - p.x, gy.x - p.y);
  const place = f => ({ x: rad(f.lng - home.lng) * Math.cos(rad(home.lat)) * R, y: rad(f.lat - home.lat) * R });
  const far = x => { const n = Math.round(x / U.m * 100) / 100; return `${n} ${n === 1 ? U.one : U.many}`; };

  /* distance has grown by d metres, up to time t: calories, splits and the goal follow from it */
  function gain(d, t) {
    const was = m, s1 = moving(t), s0 = Math.min(counted, s1); m += d; counted = s1;
    slab.m += d; slab.s += s1 - s0; if (slab.alt == null) slab.alt = alt; if (slab.m >= 50) burn();
    while (Math.floor(m / U.m + 1e-9) > splits.length && splits.length < MOST_SPLITS) {
      const at = (splits.length + 1) * U.m, s = s0 + (s1 - s0) * (d ? (at - was) / d : 1), took = s - mark.s;
      splits.push({ m: U.m, s: took, up: up - mark.up, hr: bpmN > mark.n ? Math.round((bpmSum - mark.hr) / (bpmN - mark.n)) : 0 }); mark = { m: at, s, up, hr: bpmSum, n: bpmN };
      const n = splits.length; tell('split', `${word(n, U.one)} in ${spokenTime(s)}.${n > 1 ? ` The last ${U.one} took ${spokenTime(took)}.` : ''}`);
    }
    if (goal?.m) { if (!told.half && m >= goal.m / 2 && goal.m >= 2000) { told.half = 1; tell('goal', 'Halfway there.'); } if (!told.goal && m >= goal.m) { told.goal = 1; tell('goal', `You have reached ${far(goal.m)}.`); } }
  }
  /* energy, in stretches of 50 m: long enough for the slope to mean something */
  function burn() {
    const v = slab.s ? slab.m / slab.s : 0, jog = type === 'auto' ? v > JOG || (cadence >= 145 && v > 1.7) : type === 'run', grade = slab.alt != null && alt != null && slab.m > 30 ? (alt - slab.alt) / slab.m : 0;
    kcal += energy({ m: slab.m, s: slab.s, kg, running: jog, grade: Math.abs(grade) < .015 ? 0 : grade }); if (jog) jogged += slab.m; slab = { m: 0, s: 0, alt };
  }
  /* height counts as climb once it has changed by more than the signal wobbles. off: how unsure it is in m; a phone with a barometer knows it to within 1 */
  function climb(a, off) {
    alt = alt == null ? a : alt + (a - alt) * (off <= 1 ? .5 : .15); if (turn == null) turn = alt;
    const need = !(off > 0) ? 6 : off <= 1 ? 1.5 : off <= 4 ? 3 : 6;
    if (alt - turn >= need) { up += alt - turn; turn = alt; } else if (turn - alt >= need) { down += turn - alt; turn = alt; }
  }
  /* how much further someone gets than the phone's own speed says */
  const low = () => all[0] > 200 ? clamp(all[0] / all[1], 1, 1.3) : 1;
  /* at a stop and at the end the metres since distance last grew count too */
  const settle = t => {
    if (mode !== 'on' || !anchor || feet || indoor || last.acc > GOOD || last.m != null) return;
    const d = apartFrom(anchor); if (d >= 2 && (blind || ran > d / 3)) { gain(d, t); if (pts.length) pts.at(-1)[4] = m; } anchor = { x: gx.x, y: gy.x, acc: last.acc, t: last.t }; ran = 0; blind = false;
  };
  const hold = (kind, t) => { settle(t); mode = kind; since = t; speed = quick = foot = nudge = 0; };
  const go = t => { halted += Math.max(0, t - since); mode = 'on'; since = slow = quick = 0; anchor = null; joined = false; ran = foot = 0; blind = false; };
  /* m/s so far, or what most people do */
  const usual = t => m > 100 ? m / Math.max(1, moving(t)) : type === 'run' ? 2.2 : 1.2;
  /* Someone who stood goes on, since t at the latest. The phone's own speed says so many seconds late, so the way counts from where they were before, and the time that it usually takes them */
  const leave = t => {
    const from = trail[0], way = from ? apartFrom(from) : 0; go(Math.max(since, Math.min(t, (last?.t ?? t) - way / usual(now) * 1000)));
    if (from && !indoor) { anchor = from; blind = true; } trail = [];
  };
  const bySteps = (d, t) => { gain(d, t); onFoot += d; foot = 0; };
  /* positions are no use here: what the steps have made since distance last grew counts, and from now on all that they make */
  const toSteps = (t, why) => { feet = true; left = why === 'dark' && anchor ? { x: anchor.x, y: anchor.y, t: seen, m } : null; back = null; if (mode === 'on' && foot) bySteps(foot, t); anchor = null; ran = 0; blind = false; slow = quick = 0; };
  function count(more, n, t, metres, rate) {
    const dt = (t - stepT) / 1000; if (more) { if (rate > 0) cadence = Math.round(rate); else if (stepT && dt > .5 && dt < 30) { const c = more / dt * 60; cadence = Math.round(cadence ? cadence * .6 + c * .4 : c); } stepT = t; stepSeen = n; } else if (t - stepT > 6000) cadence = 0;
    if (metres != null) base = Math.max(base, metres); if (mode !== 'pause') steps += more;
  }
  /* one point for the map and the charts: [seconds moving, lat, lng, height, metres, heart rate, cadence, 1 where a new line begins, seconds since the start] */
  function keep(t, p) {
    const lat = p ? home.lat + p.y / R * 180 / Math.PI : 0, lng = p ? home.lng + p.x / (R * Math.cos(rad(home.lat))) * 180 / Math.PI : 0;
    pts.push([Math.round(moving(t) * 10) / 10, lat, lng, alt == null ? null : Math.round(alt * 10) / 10, m, t - bpmT < 15000 ? bpm : 0, cadence, joined ? 0 : 1, Math.round((t - t0) / 100) / 10]); joined = true;
  }

  return {
    begin(t) { t0 = now = t; mode = 'on'; tell('start', type === 'auto' ? 'Recording.' : `${NAME[type]} started.`); },

    /* f: { t, lat, lng, acc: m, alt, altAcc, speed: m/s, m: metres so far when whoever recorded it has measured them } */
    fix(f) {
      if (mode === 'idle' || mode === 'done' || !(f.t >= Math.max(t0, now - 15000) - 1000) || !onEarth(f.lat, f.lng)) return; const acc = f.acc > 0 ? f.acc : 10, heard = !past && f.t - spoke < SPOKE; now = Math.max(now, f.t);   // positions come late, steps at once
      gps = acc <= GOOD ? 'good' : acc <= USABLE ? 'weak' : 'poor'; if (acc > USABLE * (last && f.t - last.t > 20000 ? 1.6 : 1)) return;
      const own = f.speed != null && f.speed >= 0 ? Math.min(f.speed, top) : null; if (own == null && f.m == null && !indoor && (heard || acc > GOOD)) { if (acc > GOOD) gps = 'poor'; return; }   // without a speed it is a guess from the wifi around, and steps know better
      if (!home) home = { lat: f.lat, lng: f.lng };
      const p = place(f), r = Math.max(3, acc) ** 2 * .25, dt = last ? (f.t - last.t) / 1000 : 0; if (last && dt <= 0) return;
      /* a jump that nobody could run is left out, unless the signal insists */
      if (last && Math.hypot(p.x - last.x, p.y - last.y) > top * dt + acc + last.acc && ++odd < 4) return;
      const leapt = odd >= 4, gap = !!last && dt > GAP, fresh = !last || leapt || gap; odd = 0;
      if (fresh) { gx.set(p.x, r); gy.set(p.y, r); } else { gx.step(p.x, r, dt); gy.step(p.y, r, dt); }
      const was = last, at = { x: gx.x, y: gy.x, acc, t: f.t }, by = !was || fresh || own == null || was.own == null ? null : (own + was.own) / 2 * dt; last = { ...p, t: f.t, acc, own, m: f.m }; seen = f.t;   // by: metres since the last one by the phone's own speed
      if (!was && !indoor) for (const q of pts) if (!q[1] && !q[2]) { q[1] = f.lat; q[2] = f.lng; }   // steps from before there was a position
      if (was && !fresh) { if (by == null) blind = true; else ran += by; }
      const v = f.m != null && was?.m != null ? (f.m - was.m) / dt : own ?? Math.hypot(gx.v, gy.v), real = own == null || f.m != null ? v : v * low(); if (!feet) speed = fresh ? real : speed + (real - speed) * Math.min(1, dt * .2); pulse = fresh ? v : pulse + (v - pulse) * Math.min(1, dt * .45);
      if (f.alt != null && Number.isFinite(f.alt) && !(f.altAcc > 20) && mode !== 'pause') climb(f.alt, f.altAcc);
      if (mode === 'pause') return;

      /* Good positions are back. They take over again once they move along with the steps, or have plainly moved without any */
      if (feet) {
        if (!back || fresh || f.t - back.t > 30000) back = { ...at, t: f.t, sky: 0, foot: 0 }; else back.sky += by || 0; const gone = Math.hypot(at.x - back.x, at.y - back.y);
        if (back.foot >= 4 ? back.sky < back.foot * .5 || gone < back.foot * .25 : back.sky < 12 || gone < 12) return;
        if (left && mode === 'on') { const d = Math.hypot(at.x - left.x, at.y - left.y), had = m - left.m, s = (f.t - left.t) / 1000; if (d > had * 1.15 + acc && d / s <= across) { gain(d - had, f.t); if (d > had * 1.5) lost += s; } }   // the straight line is longer than the steps say
        feet = false; back = left = null; foot = 0; if (mode === 'on') { anchor = at; ran = 0; blind = false; keep(f.t, at); return; }
      }
      /* after a gap, such as a tunnel or a phone that was busy, the straight line counts. If that was hardly any way, someone stood still */
      if (gap && mode === 'on' && anchor && !leapt) {
        const d = f.m != null && was.m != null ? f.m - was.m : Math.hypot(at.x - anchor.x, at.y - anchor.y);
        if (dt >= 1800 || d / dt < still[0] || d / dt > across) { halted += f.t - was.t; joined = false; } else { gain(d, f.t); if (dt > 20) lost += dt; }
        anchor = indoor ? null : at; ran = foot = 0; blind = false; slow = 0; if (!indoor) keep(f.t, at); return;
      }
      if (autoPause) {
        /* a rough position without a speed can't tell walking from standing */
        if (mode === 'on') { if (pulse < still[0] && (own != null || f.m != null || acc <= 12)) { slow ||= f.t - 2000; if (f.t - slow >= 7000 && f.t - stepT > 4000 && !(heard && f.t - t0 < NEW)) { hold('auto', slow); trail = [at]; tell('auto', 'Paused.'); } } else slow = 0; }
        else {
          trail.push(at); while (trail.length > 1 && f.t - trail[0].t > 15000) trail.shift();
          if (!(pulse > still[1])) quick = 0; else if (++quick >= 2) { leave(f.t - 3000); tell('auto', 'Resumed.'); }
        }
      }
      if (mode !== 'on' || indoor) return;
      if (!anchor || leapt) { if (leapt) joined = false; anchor = at; ran = 0; blind = false; if (acc <= GOOD * 1.5) keep(f.t, at); return; }   // where the signal jumped to is not where anyone ran
      if (f.m != null && was.m != null) { if (f.m > was.m) gain(Math.min(f.m - was.m, dt * FASTEST), f.t); anchor = at; keep(f.t, at); return; }
      /* Distance is measured from position to position, over stretches as long as a position is unsure: over shorter ones its wobble adds up, and longer ones cut the corners.
         The phone also reads its speed from the satellites' signal. That wobbles less, but on many phones it is too low, by up to a quarter. So it only says who stands and
         which position jumped, and decides where positions are poor. */
      const d = apartFrom(anchor), least = clamp(acc, 6, 12);
      if (d >= least || ran >= least * 2) {
        const s = (f.t - anchor.t) / 1000, sure = blind ? 1 : clamp((22 - Math.max(acc, anchor.acc)) / 10, 0, 1); if (!blind && sure === 1) { all[0] += d; all[1] += ran; }
        const sound = !blind && (all[0] < 80 || all[1] > all[0] * .45), sky = ran * low(), stands = ran < d / 3 && d / s < still[1],
          good = blind ? d : stands || d < least ? ran : Math.min(d, Math.max(sky, s * usual(f.t)) * 1.5),
          poor = !sound ? d : d > sky * 3 ? sky : sky > d * 2.5 ? d : sky * .8 + d * .2, way = good * sure + poor * (1 - sure);
        gain(way, f.t); anchor = at; ran = 0; blind = false;
        if (foot && acc <= GOOD) { even[0] += way; even[1] += foot / fit; if (even[1] > 150) fit = Math.max(.6, Math.min(1.6, even[0] / even[1])); } foot = 0;   // how long this person's steps really are
      }
      if (acc <= GOOD * 1.5) keep(f.t, at);
    },

    /* n: steps since the start; metres: how far they went, when the phone knows; rate: how many a minute, when the counter knows.
       Some phones only report new steps, some in batches, and none while they sleep. So a gap says nothing until it is clear how many steps fell into it */
    steps(n, t, metres, rate) {
      if (mode === 'idle' || mode === 'done') return; if (rate != null && t - spoke > SPOKE && spoke > 0) { woke = stepT = t; cadence = 0; }   // a counter in a page that was out of sight doesn't know what happened meanwhile
      now = Math.max(now, t); spoke = t; const more = Math.max(0, n - stepSeen), c = rate > 0 ? rate : cadence, running = type === 'run' || (type === 'auto' && c > 135), way = (metres != null ? Math.max(0, metres - base) : more * stepLength(running, c)) * fit;
      const quiet = t - (stepT || t0), busy = more / (c > 60 ? c / 60 : running ? 2.6 : 1.7) * 1000;   // ms without news, and how much of that these steps took
      if (!indoor && !past && !feet && mode !== 'pause' && t - Math.max(seen, t0, woke) > DARK) toSteps(t, 'dark');
      if (autoPause && (indoor || feet)) {
        const waited = mode === 'auto', calm = rate == null ? 6000 : stepT ? 8000 : NEW;
        if (mode === 'on' && quiet > calm && quiet - busy > calm - 2000) { hold('auto', stepT || t0); if (!more) tell('auto', 'Paused.'); }
        if (mode === 'auto' && more) { go(Math.max(since, t - busy)); if (waited) tell('auto', 'Resumed.'); }
      } else if (autoPause && !past && mode === 'auto' && more) {   // the position says that someone stands, the steps that they walk
        foot += way; nudge += more; if (nudge < 8) return count(more, n, t, metres, rate); const had = foot - way; leave(t - nudge / more * busy); foot = had; tell('auto', 'Resumed.');
      }
      count(more, n, t, metres, rate); if (mode !== 'on' || !way || past) return;
      if (indoor || feet) {
        if (indoor) gain(way, t); else { if (back) back.foot += way; bySteps(way, t); }
        speed += (cadence / 60 * way / Math.max(1, more) - speed) * .4; if (!pts.length || t - t0 - pts.at(-1)[8] * 1000 >= 4000) keep(t, home && !indoor ? { x: gx.x, y: gy.x } : null); return;
      }
      /* the position hardly moves while someone clearly walks: a room, or a treadmill by the window. Under an open sky it is right, and they are only jogging on the spot */
      foot += way; const saw = anchor ? Math.max(ran, Math.hypot(gx.x - anchor.x, gy.x - anchor.y)) : 0; if (foot >= 12 && foot > saw * 2.5 && (last?.acc > 8 || m - onFoot < 30)) toSteps(t, 'still');
    },
    heart(b, t) { if (mode === 'idle' || mode === 'done' || !(b >= 30 && b <= 240)) return; now = Math.max(now, t); bpm = Math.round(b); bpmT = t; if (mode === 'on') { bpmSum += b; bpmN++; bpmMax = Math.max(bpmMax, bpm); } },

    pause(t) { if (mode === 'on') hold('pause', t); else if (mode === 'auto') mode = 'pause'; else return; now = Math.max(now, t); tell('pause', 'Paused.'); },
    resume(t) { if (mode !== 'pause' && mode !== 'auto') return; go(t); last = null; now = Math.max(now, t); tell('resume', 'Resumed.'); },

    take: () => said.splice(0),
    state(t = now) {
      const s = moving(t), here = t - (indoor || feet ? stepT : last ? last.t : 0) < 8000, place = pts.at(-1);
      if (goal?.s && mode === 'on') { if (!told.half && s >= goal.s / 2 && goal.s >= 600) { told.half = 1; tell('goal', 'Halfway there.'); } if (!told.goal && s >= goal.s) { told.goal = 1; tell('goal', `You have reached ${spokenTime(goal.s)}.`); } }
      return {
        type, mode, indoor, t0, m, s, total: mode === 'idle' ? 0 : (t - t0) / 1000, still: mode === 'pause' || mode === 'auto' ? (t - since) / 1000 : 0, up, down, steps, splits: splits.length, lost, feet, counts: t - spoke < SPOKE,
        pace: mode === 'on' && here && speed > .4 && m > 20 ? 1000 / speed : 0, avg: m > 20 ? s / m * 1000 : 0, kcal: kcal + energy({ m: slab.m, s: slab.s, kg, running: type === 'run' || jogged > m / 2 }),
        cadence: t - stepT < 8000 ? cadence : 0, hr: t - bpmT < 15000 ? bpm : 0, gps: last && t - last.t > 15000 ? 'none' : gps, part: goal?.m ? m / goal.m : goal?.s ? s / goal.s : 0, at: place && place[1] ? [place[1], place[2]] : null
      };
    },
    points: () => pts,

    end(t) {
      if (mode === 'done' || mode === 'idle') return null; now = Math.max(now, t); settle(t); burn(); if (mode === 'on') since = t; mode = 'done';
      const s = moving(t), kind = type !== 'auto' ? type : jogged > m / 2 ? 'run' : 'walk'; tell('end', `${NAME[kind]} finished. ${far(m)} in ${spokenTime(s)}.`);
      const mostly = onFoot > m * .8 && onFoot > 0, rest = { m: m - mark.m, s: s - mark.s, up: up - mark.up, hr: bpmN > mark.n ? Math.round((bpmSum - mark.hr) / (bpmN - mark.n)) : 0 };
      return {
        run: {
          t: t0, type: kind, m: Math.round(m), s: Math.round(s), total: Math.round((t - t0) / 1000), up: Math.round(up), down: Math.round(down), kcal: Math.round(kcal), steps, hr: bpmN ? Math.round(bpmSum / bpmN) : 0, hrMax: bpmMax, lost: Math.round(lost), foot: mostly ? 0 : Math.round(onFoot), src: type === 'auto' ? 'auto' : indoor || mostly ? 'indoor' : 'gps',
          unit: U === UNITS.mi ? 'mi' : 'km', splits: [...splits, ...rest.m >= 50 ? [rest] : []].map(x => [Math.round(x.m), Math.round(x.s * 10) / 10, Math.round(x.up), x.hr]), best: kind === 'run' ? fastest(pts.map(p => [p[0], p[4]])) : {}, line: sketch(pts)
        }, track: pts.length > 1 ? pack(pts) : null, ...(even[1] > 400 && { reach: Math.round(fit * 1000) / 1000 })
      };
    }
  };
}

/* A finished activity from the points of a file or another app, by the same rules as one recorded here. rows: [{ t, lat, lng, alt, m, hr, cad, steps }] */
export function replay(rows, options) {
  const e = recorder({ ...options, past: true }); let n = 0, begun = false;
  for (const r of rows) { if (!begun) { e.begin(r.t); begun = true; } if (r.hr) e.heart(r.hr, r.t); if (r.lat != null) e.fix({ acc: 5, ...r }); if (r.steps != null) e.steps(n = Math.max(n, r.steps), r.t, r.lat == null ? r.m : undefined); }
  return begun ? e.end(rows.at(-1).t) : null;
}

/* ---------- a finished activity ---------- */
export const EFFORTS = [[400, '400 m'], [1000, '1 km'], [1609.344, '1 mile'], [5000, '5 km'], [10000, '10 km'], [21097.5, 'Half marathon'], [42195, 'Marathon']];
/* The fastest stretch of each length: { metres: seconds }. rows: [[seconds, metres]] in order */
export function fastest(rows, lengths = EFFORTS.map(e => e[0])) {
  const out = {};
  rows = rows.filter((r, i) => !i || r[1] > rows[i - 1][1]);
  for (const want of lengths) {
    let best = Infinity, j = 0; if (!rows.length || rows.at(-1)[1] - rows[0][1] < want) continue;
    for (let i = 0; i < rows.length; i++) {   // the stretch that ends at row i, beginning between two rows
      while (j + 1 < i && rows[i][1] - rows[j + 1][1] >= want) j++;
      const d = rows[i][1] - rows[j][1]; if (d < want) continue; const [sa, ma] = rows[j], [sb, mb] = rows[j + 1], from = mb > ma ? sa + (sb - sa) * (d - want) / (mb - ma) : sa; best = Math.min(best, rows[i][0] - from);
    }
    if (best < Infinity && best > 0) out[Math.round(want)] = Math.round(best * 10) / 10;
  }
  return out;
}
/* The route as a drawing: up to 60 corners in a box of 100 by 100, north up, "x y x y ..." with M where a new line begins.
   A walk with many stops is made of as many lines. Those that all but touch are joined, more of them each time round, or it could never get down to 60 */
const joined = (p, e) => p.map((q, i) => i && q[2] && Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) < e ? [q[0], q[1], 0] : q);
export function sketch(pts, most = 60) {
  const at = onSketch(pts); if (!at) return ''; const all = pts.filter(real).map(p => [...at(p), p[7]]); let tight = .6, out;
  for (let round = 0; round < 16; round++) { out = thin(joined(all, tight * 3), tight); if (out.length <= most) break; tight *= 1.5; }
  return out.map((p, i) => (p[2] && i ? 'M' : '') + Math.round(p[0]) + ' ' + Math.round(p[1])).join(' ');
}
const real = p => p[1] && onEarth(p[1], p[2]);
/* where a point is on the drawing of a route. Null when the route leads nowhere to speak of */
export function onSketch(pts) {
  pts = pts.filter(real); if (pts.length < 2) return null; const k = Math.cos(rad(pts[0][1])), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], flat = p => [p[2] * k, -p[1]];
  for (const p of pts) for (const i of [0, 1]) { const v = flat(p)[i]; lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); } const size = Math.max(hi[0] - lo[0], hi[1] - lo[1]); return size * 111000 < 25 ? null : p => flat(p).map((v, i) => (v - (lo[i] + hi[i]) / 2) / size * 100 + 50);
}
/* leaves out points that lie within e of the line without them (Ramer, Douglas and Peucker). It stops refining after a while: a route made up to be awkward could keep it busy for minutes */
export function thin(p, e) {
  const keep = new Uint8Array(p.length), todo = []; let from = 0, left = 3e7; keep[0] = keep[p.length - 1] = 1;
  for (let i = 1; i <= p.length; i++) if (i === p.length || p[i][2]) { if (i - 1 > from) todo.push([from, i - 1]); keep[from] = keep[i - 1] = 1; from = i; }
  while (todo.length && left > 0) {
    const [a, b] = todo.pop(), [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, l = Math.hypot(dx, dy); let far = 0, at = 0; left -= b - a;
    for (let i = a + 1; i < b; i++) { const d = l ? Math.abs(dy * (p[i][0] - ax) - dx * (p[i][1] - ay)) / l : Math.hypot(p[i][0] - ax, p[i][1] - ay); if (d > far) { far = d; at = i; } }
    if (far > e) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

/* ---------- keeping every point ----------
   One short string for each column: the difference to the row before, in the text form that Google uses for routes. An hour takes about 25 KB. */
const COLS = [['s', 10, 0, 1e6], ['lat', 1e6, -90, 90], ['lng', 1e6, -180, 180], ['alt', 10, -1e3, 2e4], ['m', 10, 0, 1e6], ['hr', 1, 0, 250], ['cad', 1, 0, 500], ['gap', 1, 0, 1], ['t', 10, 0, 1e7]];   // name, parts of one, least and most that can be true
export function pack(pts) {
  const out = { n: pts.length };
  COLS.forEach(([name, scale], c) => {
    if (c > 2 && c < 8 && c !== 4 && !pts.some(p => p[c])) return; let was = 0, s = '';
    for (const p of pts) { const v = Math.round((p[c] ?? 0) * scale), d = v - was; was = v; let u = d < 0 ? -2 * d - 1 : 2 * d; while (u >= 32) { s += String.fromCharCode(32 + u % 32 + 63); u = Math.floor(u / 32); } s += String.fromCharCode(u + 63); }
    out[name] = s;
  });
  return out;
}
/* back to rows of [seconds moving, lat, lng, height, metres, heart rate, cadence, 1 where a new line begins, seconds since the start].
   They can come from a file that someone made up, and charts and splits count up to the last distance, so every number is kept within what can be true */
export function unpack(t) {
  const n = Math.min(2e5, t?.n | 0), rows = Array.from({ length: n }, () => [0, 0, 0, null, 0, 0, 0, 0, 0]);
  COLS.forEach(([name, scale, least, most], c) => {
    const s = t?.[name]; if (typeof s !== 'string') return; let v = 0, i = 0;
    for (let r = 0; r < n && i < s.length; r++) { let u = 0, f = 1, x; do { x = s.charCodeAt(i++) - 63; u += (x & 31) * f; f *= 32; } while (x >= 32 && i < s.length); v += u % 2 ? -(u + 1) / 2 : u / 2; const is = v / scale; rows[r][c] = is >= least ? Math.min(is, most) : least; }
  });
  return rows;
}
