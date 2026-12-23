/* The engine that turns positions into a run: distance, time, stops, splits and calories, checked against made-up runs whose truth is known. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { recorder, replay, fastest, pack, unpack, sketch, thin, energy, clock, spokenTime, apart } from '../js/track.js';
import { walkOf, PATHS, SKY, USUAL, CITY } from './sim.mjs';

const near = (x, want, by, what = '') => assert.ok(Math.abs(x - want) <= by, `${what} ${x} should be within ${by} of ${want}`);
const run = (w, options = {}, more = () => {}) => { const e = recorder({ type: 'run', ...options }); e.begin(w.fixes[0].t - 1000); w.fixes.forEach((f, i) => { e.fix(f); more(e, f, i); }); return e; };
const end = w => w.fixes.at(-1).t, mean = a => a.reduce((x, y) => x + y, 0) / a.length;

test('distance is right to about 1% under an open sky, and to about 2% between buildings', () => {
  for (const [noise, most] of [[SKY, .5], [USUAL, 1], [CITY, 2]]) for (const [type, v] of [['run', 2.9], ['walk', 1.35]]) for (const path of Object.keys(PATHS)) {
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
test('a recording that started by itself knows a run from a walk', () => {
  for (const [v, want] of [[2.8, 'run'], [1.4, 'walk'], [1.8, 'walk']]) { const w = walkOf({ dist: 2500, v, seed: 12 }); assert.equal(run(w, { type: 'auto' }).end(end(w)).run.type, want, `${v} m/s`); }
});

test('the points survive being packed', () => {
  const w = walkOf({ dist: 1500, v: 2.9, seed: 5 }), e = run(w, {}, (r, f, i) => i % 5 || r.heart(140 + i % 9, f.t)), pts = e.points().map(p => [...p]), back = unpack(e.end(end(w)).track); assert.equal(back.length, pts.length);
  back.forEach((p, i) => { near(p[1], pts[i][1], 1e-6); near(p[2], pts[i][2], 1e-6); near(p[4], pts[i][4], .06); assert.equal(p[5], pts[i][5]); assert.equal(p[0], pts[i][0]); });
  assert.deepEqual(unpack({ n: 3 }).length, 3); assert.deepEqual(unpack(null), []); assert.deepEqual(unpack({ n: 2, lat: '!!!' }).length, 2);
});
test('a damaged or made-up track never holds a number that nothing could draw', () => {
  const huge = '~'.repeat(260) + 'A'; for (const k of ['s', 'lat', 'lng', 'alt', 'm', 'hr', 'cad', 'gap', 't']) {
    const rows = unpack({ n: 4, s: '????', m: '?~B??', [k]: '?' + huge + '??' }); assert.equal(rows.length, 4); assert.ok(rows.flat().every(x => x === null || (Number.isFinite(x) && Math.abs(x) <= 2e6)), `${k}: ${JSON.stringify(rows)}`);
  }
  assert.deepEqual(unpack({ n: -5, m: '?' }), []);
});
test('a file can’t claim a distance that takes for ever to split up', () => {
  const at = (i, m) => ({ t: 1.7e12 + i * 1000, lat: 12.9, lng: 77.5, m }); for (const list of [[at(0, 0), at(1, 1e15)], Array.from({ length: 3000 }, (_, i) => at(i, i % 2 * 1e6))]) { const { run: r } = replay(list, { type: 'run', kg: 70 }); assert.equal(r.m, 1e6); assert.equal(r.splits.length, 1000); }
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

test('the iPhone app can run the same file outside a browser', () => {
  const code = readFileSync(new URL('../js/track.js', import.meta.url), 'utf8'); assert.ok(!/^import /m.test(code), 'it must not import anything');
  const box = {}; vm.runInNewContext(code.replace(/^export /gm, '') + '\nthis.make = o => recorder(JSON.parse(o));', box); const w = walkOf({ dist: 1200, v: 3 }), e = box.make('{"type":"run","kg":70}'); e.begin(w.fixes[0].t); for (const f of w.fixes) e.fix(f); near(JSON.parse(JSON.stringify(e.end(end(w)))).run.m, 1200, 20);
});

test('times read well', () => {
  assert.deepEqual([clock(0), clock(65), clock(3599.6), clock(3725)], ['0:00', '1:05', '1:00:00', '1:02:05']); assert.equal(spokenTime(3661), '1 hour 1 minute 1 second'); assert.equal(spokenTime(120), '2 minutes'); near(apart({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 111195, 5);
});
