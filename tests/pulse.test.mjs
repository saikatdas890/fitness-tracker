/* The heart rate from a fingertip, and steps from the shaking of a phone, tried on made-up signals whose truth is known. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pulseReader, isFinger, tapped } from '../js/pulse.js';
import { stepCounter } from '../js/steps.js';
import { rng } from './sim.mjs';

/* a pulse wave: a steep rise, a slow fall with a second bump. Beats are never quite even; breathing moves the whole signal */
function finger({ bpm, secs = 40, fps = 30, noise = .5, depth = 1.2, drift = 4, uneven = .02, seed = 1, flash = true, spoil = (t, c) => [...c, t] }) {
  const r = rng(seed), p = pulseReader(); let phase = 0, len = 1, out = null;
  for (let i = 0; i < secs * fps; i++) {
    const t = i / fps * 1000 + r.g() * 3; phase += bpm / 60 / fps / len; if (phase >= 1) { phase -= 1; len = 1 + r.g() * uneven; }
    const w = Math.exp(-((phase - .25) ** 2) / .0162) + .35 * Math.exp(-((phase - .58) ** 2) / .04), slow = drift * Math.sin(t / 3800) + drift * .5 * Math.sin(t / 1900 + 1), n = () => noise * r.g();
    out = p.add(...spoil(t, [(flash ? 210 : 70) - depth * w + slow + n(), (flash ? 45 : 14) - depth * .8 * w + slow * .3 + n(), (flash ? 30 : 10) + n()])); if (out.done) return { ...out, after: t / 1000 };
  }
  return out;
}
test('it finds the beat from 45 to 180 beats a minute', () => {
  for (const bpm of [45, 52, 60, 68, 75, 88, 100, 120, 145, 165, 180]) for (const seed of [1, 2, 3]) { const o = finger({ bpm, seed }); assert.ok(o.done && Math.abs(o.bpm - bpm) <= Math.max(2, bpm * .025), `${bpm}: ${o.bpm}, sure ${o.sure.toFixed(2)}`); assert.ok(o.after < 25, `${bpm} took ${o.after} s`); }
});
test('it copes with a weak signal, a slow camera and no flash', () => {
  for (const o of [{ bpm: 72, noise: .65, depth: 1 }, { bpm: 72, fps: 24 }, { bpm: 110, fps: 20 }, { bpm: 66, flash: false }, { bpm: 64, uneven: .05 }]) { const got = finger({ ...o, seed: 7 }); assert.ok(got.done && Math.abs(got.bpm - o.bpm) <= 3, `${JSON.stringify(o)}: ${got.bpm}`); }
});
test('it says nothing rather than something wrong', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) assert.ok(!finger({ bpm: 70, depth: 0, seed, secs: 30 }).done, 'only noise');
  assert.ok(!isFinger(200, 190, 180) && !isFinger(10, 5, 5) && isFinger(200, 40, 30)); const p = pulseReader(); for (let i = 0; i < 600; i++) p.add(120, 118, 110, i * 33); assert.deepEqual([p.now.finger, p.now.bpm], [false, 0]);
});
/* what a hand that isn't held still does to the light: each sample is a little off the one before */
const restless = (r, size) => { let d = 0, e = 0; return () => { d = d * .97 + size * r.g(); e = e * .97 + size * .2 * r.g(); return [d, e]; }; };
test('something red that moves has no heart rate', () => {
  const kinds = { 'a hand that wanders': r => restless(r, .5), 'a slow drift': r => { let d = 0; return i => { d = d * .995 + .05 * r.g(); return [6 * Math.sin(i / 270) + d, 2 * Math.sin(i / 270) + d / 3]; }; }, 'a camera that changes its exposure': r => i => { const on = Math.floor(i / 60) % 2; return [1.9 * on + .2 * r.g(), .4 * on + .1 * r.g()]; } };
  for (const [name, kind] of Object.entries(kinds)) { let told = 0; for (let seed = 1; seed <= 20; seed++) { const p = pulseReader(), move = kind(rng(seed * 7)); let o; for (let i = 0; i < 1800 && !o?.done; i++) { const [d, e] = move(i); o = p.add(190 + d, 40 + e, 35, i * 1000 / 30); } if (o.done) told++; } assert.ok(told <= 1, `${name}: a number in ${told} of 20 tries`); }
});
test('a restless finger gets the right number or none', () => {
  let right = 0, none = 0; const wrong = [];
  for (const bpm of [52, 60, 68, 75, 84, 95, 110, 130, 155]) for (const seed of [1, 2, 3]) {
    const r = rng(seed * 31 + bpm), p = pulseReader(), move = restless(r, .7); let phase = 0, o; for (let i = 0; i < 1200 && !o?.done; i++) { phase = (phase + bpm / 1800) % 1; const w = Math.exp(-((phase - .22) ** 2) / .012) + .38 * Math.exp(-((phase - .52) ** 2) / .03), [d, e] = move(); o = p.add(205 - 2.5 * w + d + .1 * r.g(), 38 - .7 * w + e + .1 * r.g(), 28, i * 1000 / 30); }
    if (!o.done) none++; else if (Math.abs(o.bpm - bpm) <= Math.max(4, bpm * .04)) right++; else wrong.push(`${bpm} read as ${o.bpm}`);
  }
  assert.deepEqual(wrong, []); assert.ok(right >= 9, `right ${right}, none ${none}`);
});
test('too few pictures a second give no number at all, and it says so', () => {
  for (const fps of [1, 2, 3, 5, 7, 10]) for (const bpm of [55, 74, 95, 130, 170]) { const o = finger({ bpm, fps, secs: 60 }); assert.deepEqual([o.done, o.bpm, o.slow], [false, 0, true], `${fps} a second at ${bpm}`); }
  for (const fps of [14, 15, 20]) for (const bpm of [55, 74, 95, 130, 170]) { const o = finger({ bpm, fps, seed: 2, noise: .3 }); assert.ok(o.done && !o.slow && Math.abs(o.bpm - bpm) <= Math.max(3, bpm * .03), `${fps} a second at ${bpm}: ${o.bpm}`); }
  /* it was slow for a while: that part is not believed, what comes after it is */
  const p = pulseReader(), wave = q => Math.exp(-((q - .25) ** 2) / .0162) + .35 * Math.exp(-((q - .58) ** 2) / .04); let o; for (let t = 0; t < 60000 && !o?.done; t += t < 9000 ? 400 : 33) { const w = wave(t / 60000 * 95 % 1); o = p.add(210 - 5 * w, 45 - 4 * w, 30, t); if (o.bpm) assert.ok(Math.abs(o.bpm - 95) <= 3, `${o.bpm} after ${t} ms`); } assert.ok(o.done && Math.abs(o.bpm - 95) <= 2, `${o.bpm}`);
});
test('a jump in the brightness or a finger that slips for a moment does not start it over', () => {
  for (const [what, spoil] of [['exposure', (t, c) => [...c.map(v => v * (Math.floor(t / 4000) % 2 ? .8 : 1)), t]], ['slip', (t, c) => t % 5000 < 300 && t > 2000 ? [120, 118, 110, t] : [...c, t]]]) for (const seed of [1, 2, 3]) { const o = finger({ bpm: 72, seed, spoil }); assert.ok(o.done && Math.abs(o.bpm - 72) <= 2 && o.after < 25, `${what}: ${o.bpm} after ${o.after} s`); }
  assert.ok(!finger({ bpm: 72, spoil: (t, c) => [...c.map(v => v * (Math.floor(t / 300) % 2 ? .7 : 1)), t] }).done, 'but a finger that never rests does');
});
test('lifting the finger starts over', () => { const p = pulseReader(); for (let i = 0; i < 200; i++) p.add(200, 40, 30, i * 33); assert.ok(p.now.secs > 6); for (let i = 200; i < 220; i++) p.add(120, 118, 110, i * 33); assert.deepEqual([p.now.finger, p.now.secs], [false, 0]); });
test('it knows a finger from a room, and a covered lens without light', () => {
  assert.ok(isFinger(255, 142, 24, 2) && !isFinger(200, 120, 90, 25), 'a red room has things in it'); const p = pulseReader(); p.add(12, 4, 4, 0); assert.deepEqual([p.now.finger, p.now.dark], [false, true]); p.add(120, 118, 110, 33); assert.equal(p.now.dark, false);
});
test('tapping along gives the rate, also with a late tap or a pause', () => {
  const r = rng(5), taps = (bpm, n, from = 0, off = 35) => Array.from({ length: n }, (_, i) => from + i * 60000 / bpm + off * r.g());
  for (const bpm of [48, 72, 95, 130, 170]) { const o = tapped(taps(bpm, 24)); assert.ok(o.done && Math.abs(o.bpm - bpm) <= Math.max(2, bpm * .025), `${bpm}: ${o.bpm}`); }
  assert.deepEqual(tapped([]), { bpm: 0, n: 0, done: false }); assert.equal(tapped(taps(70, 4)).bpm, 0); assert.ok(!tapped(taps(70, 8)).done); assert.ok(Math.abs(tapped([...taps(70, 10), ...taps(90, 16, 20000)]).bpm - 90) <= 3, 'what came before a pause is forgotten');
  const wild = []; let t = 0; for (let i = 0; i < 20; i++) wild.push(t += 300 + r.u() * 1500); assert.equal(tapped(wild).done && tapped(wild).bpm > 0 && Math.abs(tapped(wild).bpm - 57) > 25, false);
});

/* ---------- steps ---------- */
const bump = (x, at, wide) => Math.exp(-((((x - at + 1.5) % 1 - .5) / wide) ** 2));
/* how a phone is pushed along gravity over two steps, 0 to 1. In a pocket one leg does nearly all of it and kicks twice; in a hand both steps look alike */
const POCKET = p => 7 * bump(p, .1, .035) + 3.5 * bump(p, .22, .05) - 2.5 * bump(p, .36, .09) + 1.4 * bump(p, .62, .06), HAND = p => 1.1 * Math.sin(4 * Math.PI * p) + .35 * Math.sin(8 * Math.PI * p + .6) + .3 * Math.sin(2 * Math.PI * p), JOG = p => 16 * bump(p, .1, .04) + 13 * bump(p, .6, .04) - 6 * Math.sin(4 * Math.PI * p);
function shake({ way, hz, secs = 120, noise = .4, still = 0, seed = 3, fps = 60 }) {
  const c = stepCounter(), r = rng(seed); let p = 0, len = 1, t = 1e6, steps = 0;
  for (let i = 0; i < (secs + still) * fps; i++) { t += 1000 / fps; const go = i >= still * fps; if (go) { p += hz / 2 / fps / len; steps += hz / fps / len; if (p >= 1) { p -= 1; len = 1 + r.g() * .04; } } const a = (go ? way(p) : 0) + noise * r.g(); c.add(.25 * (9.8 + a), .3 * (9.8 + a), .92 * (9.8 + a), t); }
  return { got: c.count, want: steps, rate: c.rate };
}
test('steps are counted in a pocket, in a hand and while running', () => {
  for (const [name, way, list] of [['pocket', POCKET, [1.5, 1.8, 2.1]], ['hand', HAND, [1.2, 1.6, 1.9]], ['jogging', JOG, [2.5, 2.8, 3]]]) for (const hz of list) { const o = shake({ way, hz }); assert.ok(Math.abs(o.got - o.want) < o.want * .05, `${name}, ${hz} a second: ${o.got} of ${o.want.toFixed(0)}`); assert.ok(Math.abs(o.rate - hz * 60) < hz * 60 * .06, `${name}: ${o.rate} a minute`); }
});
test('the first steps count too, after a while of standing, and 15 of them are enough', () => {
  for (const way of [POCKET, HAND]) { const o = shake({ way, hz: 1.7, still: 8, secs: 9 }); assert.ok(o.got >= 12 && o.got <= 17, `${o.got} of ${o.want.toFixed(0)}`); }
});
test('a phone that lies still or is only handled is not walking', () => {
  assert.equal(shake({ way: () => 0, hz: 1.8, noise: .05 }).got, 0); assert.equal(shake({ way: () => 0, hz: 1.8, noise: .3 }).got, 0);
  const c = stepCounter(); for (const [i, v] of [0, 0, 9, 0, 0, 0, 0, 0, 0, 7, 0, 0, 0].entries()) c.add(0, 0, 9.8 + v, i * 100); assert.equal(c.count, 0);
  /* picked up, turned, put down: pushes that follow no beat */
  const r = rng(9), h = stepCounter(); let push = 0, left = 0, a = 0; for (let i = 0; i < 300 * 60; i++) { if (left-- <= 0) { left = 6 + r.u() * 90; push = r.u() < .5 ? 0 : 3 * r.g(); } a += (push - a) * .15; h.add(0, 0, 9.8 + a + .1 * r.g(), i * 1000 / 60); } assert.ok(h.count < 60, `${h.count} steps in five minutes of handling`);
  const e = stepCounter(); e.add(NaN, 1, 2, 5); e.add(1, 2, 3, NaN); assert.equal(e.count, 0);
});
test('a phone that slept for a while just goes on', () => {
  const c = stepCounter(), r = rng(2), walk = (from, secs) => { for (let i = 0; i < secs * 60; i++) c.add(0, 0, 9.8 + HAND(i / 60 * .85 % 1) + .3 * r.g(), from + i * 1000 / 60); }; walk(0, 30); const n = c.count; assert.ok(Math.abs(n - 51) < 5, `${n}`); walk(4e5, 30); assert.ok(Math.abs(c.count - n - 51) < 6, `${c.count - n}`);
});
