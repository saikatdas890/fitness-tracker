/* The engine that turns positions into a run: distance, time, stops, splits and calories, checked against made-up runs whose truth is known. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { recorder, replay, fastest, pack, unpack, sketch, thin, energy, clock, spokenTime, apart, stepLength } from '../js/track.js';
import { walkOf, stepsOf, wifi, byWindow, PATHS, SKY, USUAL, CITY } from './sim.mjs';

const near = (x, want, by, what = '') => assert.ok(Math.abs(x - want) <= by, `${what} ${x} should be within ${by} of ${want}`);
const run = (w, options = {}, more = () => {}) => { const e = recorder({ type: 'run', ...options }); e.begin(w.fixes[0].t - 1000); w.fixes.forEach((f, i) => { e.fix(f); more(e, f, i); }); return e; };
const end = w => w.fixes.at(-1).t, mean = a => a.reduce((x, y) => x + y, 0) / a.length;

test('distance is right to about 1% under an open sky and 3% between buildings, although the phone reads its own speed too low', () => {
  for (const [noise, most] of [[SKY, 1.5], [USUAL, 3], [CITY, 3]]) for (const [type, v] of [['run', 2.9], ['walk', 1.35]]) for (const path of Object.keys(PATHS)) {
    const off = Array.from({ length: 8 }, (_, i) => { const w = walkOf({ path, dist: 3000, v, noise, seed: i * 7 + 3 }); return (run(w, { type }).state(end(w)).m / w.dist - 1) * 100; });
    near(mean(off), 0, most, `${type}, ${path}, accuracy ${noise.acc} m: % off`);
  }
});
test('a phone that doesn’t say how fast it moves is still close', () => {
  const off = Array.from({ length: 8 }, (_, i) => { const w = walkOf({ dist: 3000, v: 2.9, noise: { ...USUAL, doppler: false }, seed: i + 50 }); return (run(w).state(end(w)).m / w.dist - 1) * 100; }); near(mean(off), 1, 2);
});
test('lying on a table adds nothing', () => {
  const w = walkOf({ dist: 1, v: 0, stops: [[0, 1800]] }); w.fixes.length || assert.fail(); const s = run(w, { type: 'walk' }).state(end(w)); assert.ok(s.m < 25, `${s.m} m`); assert.equal(s.mode, 'auto');
});

test('standing still pauses the clock, and moving on starts it again', () => {
  for (const [type, v] of [['run', 2.9], ['walk', 1.35]]) {
    const w = walkOf({ dist: 3000, v, seed: 9, stops: [[600, 45], [1400, 90]] }), e = run(w, { type }), s = e.state(end(w)); near(s.s, w.secs - 135, 12, 'moving time'); near(s.total, w.secs, 2); near(s.m, w.dist, 45);
    assert.deepEqual(e.take().filter(x => x.k === 'auto').map(x => x.text), ['Paused.', 'Resumed.', 'Paused.', 'Resumed.']);
    near(run(w, { type, autoPause: false }).state(end(w)).s, w.secs, 2, 'without it');
  }
});
test('a pause by hand stops everything until it is over', () => {
  const w = walkOf({ dist: 3000, v: 3, seed: 4 }), cut = 400, back = 700, e = recorder({ type: 'run' }); e.begin(w.fixes[0].t);
  w.fixes.forEach((f, i) => { if (i === cut) e.pause(f.t); if (i === back) e.resume(f.t); e.fix(f); });
  const s = e.state(end(w)); near(s.s, w.secs - 300, 3); near(s.m, w.dist - 900, 60); const { track } = e.end(end(w)); assert.equal(unpack(track).filter(p => p[7]).length, 2, 'the line is broken there');
});
test('one wild position is ignored, and a tunnel is bridged', () => {
  const w = walkOf({ dist: 3000, v: 3, seed: 8, noise: SKY, path: 'straight' }), clean = run(w).state(end(w)).m;
  w.fixes[300] = { ...w.fixes[300], lat: w.fixes[300].lat + .02 }; near(run(w).state(end(w)).m, clean, 12, 'jump');
  const dark = { ...w, fixes: w.fixes.filter((_, i) => i < 400 || i > 520) }, s = run(dark).state(end(w)); near(s.m, w.dist, 40, 'tunnel'); near(s.lost, 122, 3); near(s.s, w.secs, 4);
});
test('a long break with the recording off is not running', () => {
  const w = walkOf({ dist: 2000, v: 3, seed: 8, noise: SKY }), later = w.fixes.map((f, i) => i < 300 ? f : { ...f, t: f.t + 6e5 }), s = run({ fixes: later }).state(later.at(-1).t); near(s.s, w.secs, 6); near(s.m, w.dist, 30);
});

test('splits add up, and each is said out loud', () => {
  const w = walkOf({ dist: 5230, v: 2.9, seed: 5 }), e = run(w, { kg: 70 }, (r, f, i) => i % 5 || r.heart(150, f.t)), said = e.take().map(x => x.text), { run: r } = e.end(end(w));
  assert.equal(r.splits.length, 6); assert.deepEqual(r.splits.slice(0, 5).map(x => x[0]), [1000, 1000, 1000, 1000, 1000]); near(r.splits.reduce((a, x) => a + x[0], 0), r.m, 1); near(r.splits.reduce((a, x) => a + x[1], 0), r.s, 1); assert.ok(r.splits.every(x => x[3] === 150));
  assert.match(said[1], /^1 kilometre in 5 minutes \d+ seconds?\.$/); assert.match(said[2], /^2 kilometres in 11 minutes .* The last kilometre took 5 minutes/); assert.deepEqual([r.hr, r.hrMax, r.type, r.src, r.unit], [150, 150, 'run', 'gps', 'km']);
  assert.equal(run(w, { unit: 'mi' }).end(end(w)).run.splits[0][0], 1609);
});
test('a goal is announced once', () => {
  const w = walkOf({ dist: 3100, v: 3, seed: 2 }), said = o => { const e = run(w, o, (r, f) => r.state(f.t)); return e.take().filter(x => x.k === 'goal').map(x => x.text); };
  assert.deepEqual(said({ goal: { m: 3000 } }), ['Halfway there.', 'You have reached 3 kilometres.']); assert.deepEqual(said({ goal: { s: 900 } }), ['Halfway there.', 'You have reached 15 minutes.']);
});

test('climb follows the hills and not the wobble of the signal', () => {
  const flat = walkOf({ dist: 5000, v: 2.9, seed: 3 }); assert.ok(run(flat).state(end(flat)).up < 8);
  const hills = walkOf({ dist: 5000, v: 2.9, seed: 3, alt: d => 900 + 25 * Math.sin(d / 400) }), s = run(hills).state(end(hills)); near(s.up, 100, 14); near(s.down, 100, 18);
});
test('calories follow the ACSM equations', () => {
  near(energy({ m: 10000, s: 3600, kg: 70, running: true }), 700, 1); near(energy({ m: 5000, s: 3600, kg: 70, running: false }), 175, 1);
  near(energy({ m: 1000, s: 600, kg: 70, running: false, grade: .1 }), 70, 8, 'uphill costs more'); assert.ok(energy({ m: 1000, s: 600, kg: 70, running: false, grade: -.08 }) < 35);
  const w = walkOf({ dist: 5000, v: 2.8, seed: 6 }); near(run(w, { kg: 60 }).end(end(w)).run.kcal, 300, 15);
});

test('indoors, steps give the distance', () => {
  const e = recorder({ type: 'run', indoor: true }); let t = 1.7e12; e.begin(t); for (let i = 1; i <= 600; i++) e.steps(Math.round(i * 2.7), t += 1000); const s = e.state(t); near(s.m, 1620 * .95, 5); near(s.cadence, 162, 6); near(s.s, 600, 2);
  for (let i = 0; i < 60; i++) e.steps(1620, t += 1000); assert.equal(e.state(t).mode, 'auto'); const { run: r, track } = e.end(t); near(r.s, 600, 3); assert.equal(r.src, 'indoor'); assert.equal(r.line, ''); assert.equal(track.lat && unpack(track)[3][1], 0); assert.ok(r.best[1000] > 300);
  const own = recorder({ type: 'walk', indoor: true }); own.begin(0); for (let i = 1; i <= 100; i++) own.steps(i * 2, i * 1000, i * 1.4); near(own.state(1e5).m, 140, 1, 'the phone’s own distance wins');
});
test('indoors, a quiet step counter is not the same as standing still', () => {
  const go = (reports, o = {}) => { const e = recorder({ type: 'run', indoor: true, ...o }), words = []; e.begin(0); for (const [s, n] of reports) { e.steps(n, s * 1000); words.push(...e.take().map(w => w.text)); } return { e, words, at: s => e.state(s * 1000) }; }, even = (from, to, n = 0) => Array.from({ length: Math.floor((to - from) / 3) }, (_, i) => [from + (i + 1) * 3, n + (i + 1) * 8]);
  /* ten minutes of running that arrive in one piece, because the phone was asleep */
  const slept = go([...even(0, 60), [660, 160 + 1600]]); near(slept.at(660).s, 660, 1); near(slept.at(660).m, 1760 * .95, 5); assert.deepEqual(slept.words, ['Run started.', '1 kilometre in ' + slept.words[1].split(' in ')[1]], 'and nobody says that it was paused');
  /* the same ten minutes, half of them on a bench */
  const rest = go([...even(0, 60), [660, 160 + 800]]); near(rest.at(660).s, 60 + 300, 12); assert.ok(!rest.words.includes('Paused.'));
  /* a counter that is asked again and again while someone stands, then runs on */
  const stood = go([...even(0, 60), ...Array.from({ length: 20 }, (_, i) => [65 + i * 5, 160]), ...even(160, 220, 160)]); assert.equal(stood.words.filter(w => w === 'Paused.').length, 1); assert.equal(stood.words.filter(w => w === 'Resumed.').length, 1); near(stood.at(220).s, 120, 4); assert.equal(stood.at(220).mode, 'on');
  /* it was paused, the phone fell asleep, and the run went on */
  const missed = go([...even(0, 60), [65, 160], [70, 160], [1870, 160 + 4700]]); near(missed.at(1870).s, 1870 - 10, 60); assert.equal(missed.at(1870).mode, 'on');
  const never = go([...even(0, 60), [90, 160], [120, 160]], { autoPause: false }); near(never.at(120).s, 120, .1); assert.equal(never.at(120).mode, 'on');
});
/* positions and steps together, as they reach a phone: positions a moment late, steps at once */
function both(w, { fixes = w.fixes, steps = stepsOf(w), late = 200, ...options } = {}) {
  const e = recorder({ type: 'walk', ...options }), seen = { auto: 0, feet: 0, n: 0 }, t1 = end(w); e.begin(w.fixes[0].t - 1000);
  for (const [t, f] of [...fixes.map(f => [f.t + late, f]), ...steps.map(s => [s[0], s])].sort((a, b) => a[0] - b[0])) { Array.isArray(f) ? e.steps(f[1], f[0], f[2], f[3]) : e.fix(f); const s = e.state(t); seen.n++; if (s.mode === 'auto') seen.auto++; if (s.feet) seen.feet++; }
  const s = e.state(t1), pts = e.points().map(p => [...p]); return { ...s, seen, pts, words: e.take().map(x => x.text), ...e.end(t1) };
}
const cm = stepLength(false, 100) * 100;   // metres a minute at 100 steps
test('walking around in a building is measured by steps, whatever the phone thinks where it is', () => {
  const w = walkOf({ dist: 330, v: 1.15, seed: 4 }), want = cm * w.secs / 60;
  for (const [name, fixes] of [['no position', []], ['wifi', wifi(w.fixes)], ['a window', byWindow(w.fixes)]]) for (const type of ['walk', 'run']) {
    const o = both(w, { fixes, type }); near(o.m, want, want * .04, `${name}, ${type}`); near(o.s, w.secs, 3, 'time'); assert.equal(o.seen.auto, 0, `${name}: it never paused`); assert.equal(o.run.src, 'indoor'); assert.ok(o.pace > 600 && o.pace < 1000, `pace ${o.pace}`); assert.ok(!o.words.includes('Paused.'));
    const first = both(w, { fixes: fixes.filter(f => f.t < w.fixes[14].t), steps: stepsOf(w).filter(s => s[0] < w.fixes[14].t), type }); assert.ok(first.m > 5, `${name}: ${first.m} m after a quarter of a minute`);
  }
});
test('steps leave good positions alone', () => {
  for (const noise of [SKY, USUAL, CITY]) for (const c of [85, 100, 115]) { const w = walkOf({ dist: 2500, v: 1.17, seed: 6, noise }), a = both(w, { steps: [] }), b = both(w, { steps: stepsOf(w, { c }) }); near(b.m, a.m, 3); assert.equal(b.seen.feet, 0); assert.equal(b.run.src, 'gps'); assert.equal(b.run.foot, 0); assert.ok(b.run.steps > 2000); }
});
test('a tunnel or a building in between is measured once, not twice', () => {
  const w = walkOf({ dist: 2500, v: 1.17, seed: 6 }), at = (a, b) => w.fixes.filter((_, i) => i >= a && i < b), all = w.fixes.length;
  const tunnel = both(w, { fixes: [...at(0, 600), ...at(900, all)] }); near(tunnel.m, w.dist, 50, 'tunnel'); near(tunnel.run.foot, 350, 30); assert.equal(tunnel.run.src, 'gps'); near(tunnel.s, w.secs, 4);
  const out = both(w, { fixes: [...wifi(at(0, 150)), ...at(150, all)] }); near(out.m, w.dist, 50, 'from inside to outside'); assert.ok(out.pts.every(p => p[1]), 'the map begins where the first position was');
  const home = both(w, { fixes: [...at(0, 1200), ...wifi(at(1200, all))] }); near(home.m, w.dist, 90, 'from outside to inside');
  const straight = walkOf({ dist: 2500, v: 1.17, seed: 6, path: 'straight' }), few = both(straight, { fixes: straight.fixes.filter((_, i) => i < 600 || i >= 900), steps: stepsOf(straight, { c: 50 }) }); near(few.m, straight.dist, 60, 'the straight line, where steps were missed');
});
test('standing is not walking, whatever the phone thinks where it is', () => {
  const w = walkOf({ dist: 1, v: 0, stops: [[0, 1800]] }); for (const fixes of [w.fixes, wifi(w.fixes), byWindow(w.fixes), []]) { const o = both(w, { fixes }); assert.ok(o.m < 25, `${o.m} m`); assert.equal(o.mode, 'auto'); assert.ok(o.s < 60); }
  const run = walkOf({ dist: 3000, v: 2.8, seed: 9, noise: SKY, stops: [[1000, 60]] }), t = run.fixes.findIndex(f => f.d >= 1000), o = both(run, { type: 'run', steps: stepsOf(run, { c: 165, spot: [[t + 5, t + 55]] }) }); near(o.m, run.dist, 25, 'and neither is jogging on the spot under an open sky');
});
test('nobody is told that they stand in the first seconds, before their steps are recognised', () => {
  for (const slow of [0, 2000, 4000]) for (const fixes of [w => [], w => wifi(w.fixes), w => byWindow(w.fixes)]) {
    const w = walkOf({ dist: 120, v: 1.1, seed: 5 }), o = both(w, { fixes: fixes(w), steps: stepsOf(w).map(([t, n, m, c]) => [t, t - w.fixes[0].t < 5000 + slow ? 0 : n, m, t - w.fixes[0].t < 5000 + slow ? 0 : c]) }); assert.equal(o.seen.auto, 0, `recognised ${slow} ms later`); near(o.m, cm * w.secs / 60, 8);
  }
});
test('a rough position without steps measures nothing, but doesn’t claim that someone stands', () => {
  const w = walkOf({ dist: 330, v: 1.15, seed: 4 }), o = both(w, { fixes: wifi(w.fixes), steps: [] }); assert.equal(o.m, 0); assert.equal(o.seen.auto, 0); assert.deepEqual([o.gps, o.counts, o.feet], ['poor', false, false]);
});
test('many stops cost hardly any distance', () => {
  const w = walkOf({ dist: 2520, v: 1.4, seed: 4, stops: Array.from({ length: 44 }, (_, i) => [56 * (i + 1), 25]) }); for (const steps of [[], stepsOf(w, { c: 110 })]) { const o = both(w, { steps }); near(o.m, w.dist, 110); near(o.s, w.secs - w.stopped, 100); }
});
test('how long someone’s steps are is learned outdoors and used where there is no position', () => {
  const w = walkOf({ dist: 3000, v: 1.3, seed: 12 }), o = both(w, { steps: stepsOf(w, { c: 95 }) }), real = 1.3 * 60 / 95; near(o.reach * stepLength(false, 95), real, .02); assert.equal(both(walkOf({ dist: 200, v: 1.3 })).reach, undefined, 'not from a short walk');
  const next = walkOf({ dist: 600, v: 1.3, seed: 2 }); near(both(next, { fixes: [], steps: stepsOf(next, { c: 95 }), reach: o.reach }).m, next.dist, 20); near(both(w, { fixes: w.fixes.filter((_, i) => i < 1200), steps: stepsOf(w, { c: 95 }) }).m, w.dist, 75, 'also within the same walk');
});
test('a step counter that knows metres is measured outdoors too, and a treadmill gets what it was off', () => {
  const short = l => l.map(([t, n, m, c]) => [t, n, m * .88, c]), w = walkOf({ dist: 3000, v: 2.7, seed: 12, noise: SKY }), o = both(w, { type: 'run', steps: short(stepsOf(w, { c: 160, metres: true })) }); near(o.reach, 1 / .88, .02);
  const mill = walkOf({ dist: 2000, v: 2.7, seed: 2 }), at = reach => both(mill, { type: 'run', indoor: true, fixes: [], steps: short(stepsOf(mill, { c: 160, metres: true })), reach }).m; near(at(1), 1760, 20, 'before'); near(at(o.reach), 2000, 40, 'after');
});
test('after a stop the way counts from where someone stood, however late the phone notices that they went on', () => {
  for (const late of [0, 4, 10]) for (const [type, v] of [['run', 2.8], ['walk', 1.35]]) {
    const off = Array.from({ length: 6 }, (_, i) => { const w = walkOf({ dist: 3000, v, seed: i + 1, noise: { ...SKY, late }, stops: Array.from({ length: 10 }, (_, k) => [270 * (k + 1), 40]) }), s = run(w, { type }).state(end(w)); return [(s.m / w.dist - 1) * 100, (s.s / (w.secs - w.stopped) - 1) * 100]; });
    near(mean(off.map(x => x[0])), 0, 1.5, `${type}, ${late} s late: metres, % off`); near(mean(off.map(x => x[1])), 0, 2.5, `${type}, ${late} s late: seconds, % off`);
  }
});
test('positions that arrive seconds after the steps still count', () => { const w = walkOf({ dist: 1500, v: 2.8, seed: 3 }); near(both(w, { type: 'run', late: 4000, steps: stepsOf(w, { c: 160 }) }).m, w.dist, 40); });
test('a page that was out of sight counts the straight line, whoever speaks first afterwards', () => {
  const w = walkOf({ dist: 2400, v: 1.3, seed: 8, path: 'straight', noise: SKY }), t = i => w.fixes[i].t, gone = x => x < t(500) || x > t(800), o = both(w, { fixes: w.fixes.filter(f => gone(f.t)), steps: stepsOf(w).filter(s => gone(s[0])).map(([a, n, m, c]) => [a, a > t(800) ? n - 500 : n, m, c]) }); near(o.m, w.dist, 60); near(o.s, w.secs, 8); near(o.run.lost, 300, 15);
});
test('a recording that started by itself knows a run from a walk', () => {
  for (const [v, want] of [[2.8, 'run'], [1.4, 'walk'], [1.8, 'walk']]) { const w = walkOf({ dist: 2500, v, seed: 12 }); assert.equal(run(w, { type: 'auto' }).end(end(w)).run.type, want, `${v} m/s`); }
});

test('the points survive being packed', () => {
  const w = walkOf({ dist: 1500, v: 2.9, seed: 5 }), e = run(w, {}, (r, f, i) => i % 5 || r.heart(140 + i % 9, f.t)), o = e.end(end(w)), pts = e.points(), back = unpack(o.track); assert.equal(back.length, pts.length); near(pts.at(-1)[4], o.run.m, .5);
  back.forEach((p, i) => { near(p[1], pts[i][1], 1e-6); near(p[2], pts[i][2], 1e-6); near(p[4], pts[i][4], .06); assert.equal(p[5], pts[i][5]); assert.equal(p[0], pts[i][0]); });
  assert.deepEqual(unpack({ n: 3 }).length, 3); assert.deepEqual(unpack(null), []); assert.deepEqual(unpack({ n: 2, lat: '!!!' }).length, 2);
});
test('points that someone made up stay within what can be true, so nothing counts on for ever', async () => {
  const { along, splitsOf } = await import('../js/move.js'), code = v => { let u = v * 2, s = ''; while (u >= 32) { s += String.fromCharCode(32 + u % 32 + 63); u = Math.floor(u / 32); } return s + String.fromCharCode(u + 63); };
  for (const far of [code(2e15), '_'.repeat(400) + '?', '~'.repeat(3000)]) {
    const rows = unpack({ n: 40, s: 'E'.repeat(40), lat: '~'.repeat(300), lng: 'E'.repeat(40), m: 'E'.repeat(39) + far, hr: '~'.repeat(200) }); assert.equal(rows.length, 40);
    for (const r of rows) assert.ok(r.every(x => x == null || Number.isFinite(x)) && Math.abs(r[1]) <= 90 && r[4] >= 0 && r[4] <= 1e6 && r[5] <= 250, r.join());
    assert.ok(along(rows, 'pace').length <= 130 && splitsOf({}, rows, 'km').length <= 1000 && splitsOf({}, rows, 'mi').length <= 1000);
  }
  const zigzag = Array.from({ length: 60000 }, (_, i) => [i, 10 + (i % 2 ? 1 : -1) * i * 1e-6, 20 + i * 1e-6, 0, i, 0, 0, 0, i]), t0 = performance.now(); sketch(zigzag); assert.ok(performance.now() - t0 < 6000, 'an awkward shape is not worth minutes');
  const e = recorder({ type: 'run' }); e.begin(0); for (let i = 1; i < 30; i++) e.fix({ t: i * 1000, lat: i % 3 ? NaN : 1e300, lng: undefined, acc: 5 }); assert.equal(e.end(30000).run.m, 0);
});
test('the fastest stretch is found wherever it is', () => {
  const rows = []; let m = 0; for (let s = 0; s <= 1200; s += 5) { rows.push([s, m]); m += 5 * (s >= 400 && s < 700 ? 4 : 2.5); }
  const b = fastest(rows); near(b[1000], 250, 1); near(b[400], 100, 1); assert.equal(b[5000], undefined); assert.deepEqual(fastest([]), {});
});
test('the drawing of a route is small and keeps its shape', () => {
  const w = walkOf({ dist: 5000, v: 2.9, seed: 5, path: 'winding' }), line = run(w).end(end(w)).run.line, xy = line.split(/[ M]+/).map(Number); assert.ok(line.length < 400); assert.ok(xy.every(x => x >= 0 && x <= 100)); assert.match(line, /^[\d M]+$/);
  assert.equal(sketch([]), ''); assert.deepEqual(thin([[0, 0], [1, .01], [2, 0], [2, 2]], .1), [[0, 0], [2, 0], [2, 2]]);
});
test('a walk with many stops can still be drawn, however many there are', () => {
  for (const n of [31, 60, 150]) {
    const w = walkOf({ path: 'winding', dist: n * 60 + 90, v: 1.5, seed: 4, stops: Array.from({ length: n }, (_, i) => [60 * (i + 1), 40]) }), e = run(w, { type: 'walk' }), lines = e.points().filter(p => p[7]).length, line = e.end(end(w)).run.line;
    assert.ok(lines > 30, `${lines} lines`); assert.ok(line.split(/[ M]+/).length / 2 <= 60); assert.ok(line.split(/[ M]+/).length / 2 > 8, `${n} stops: ${line}`);
  }
  const far = Array.from({ length: 200 }, (_, i) => [i, 12 + i % 7 * .01, 77 + i % 11 * .01, 0, i, 0, 0, 1, i]); assert.ok(sketch(far).split(/[ M]+/).length / 2 <= 60, 'also when each point is a line of its own');
});

test('a file from a watch keeps the distance the watch measured', () => {
  const rows = Array.from({ length: 900 }, (_, i) => ({ t: 1.7e12 + i * 1000, lat: 12.9 + i * 2.5e-5, lng: 77.7, m: i * 3, hr: 150, alt: 900 })), { run: r } = replay(rows, { type: 'run', kg: 70 }); near(r.m, 2697, 12); assert.equal(r.hr, 150);
  const bare = replay(rows.map(({ m, ...x }) => x), { type: 'run', kg: 70 }).run; near(bare.m, 899 * 2.5e-5 * 111195, 30); assert.equal(replay([], {}), null);
  const paused = replay(rows.map((x, i) => i < 400 ? x : { ...x, t: x.t + 3e5 }), { type: 'run' }).run; near(paused.s, 899, 6, 'a pause on the watch is not running'); near(paused.total, 1199, 2);
});

test('the file runs outside a browser too', () => {
  const code = readFileSync(new URL('../js/track.js', import.meta.url), 'utf8'); assert.ok(!/^import /m.test(code), 'it must not import anything');
  const box = {}; vm.runInNewContext(code.replace(/^export /gm, '') + '\nthis.make = o => recorder(JSON.parse(o));', box); const w = walkOf({ dist: 1200, v: 3 }), e = box.make('{"type":"run","kg":70}'); e.begin(w.fixes[0].t); for (const f of w.fixes) e.fix(f); near(JSON.parse(JSON.stringify(e.end(end(w)))).run.m, 1200, 30);
});

test('times read well', () => {
  assert.deepEqual([clock(0), clock(65), clock(3599.6), clock(3725)], ['0:00', '1:05', '1:00:00', '1:02:05']); assert.equal(spokenTime(3661), '1 hour 1 minute 1 second'); assert.equal(spokenTime(120), '2 minutes'); near(apart({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 111195, 5);
});
