/* The heart rate from a fingertip, and steps from the shaking of a phone, tried on made-up signals whose truth is known. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pulseReader, isFinger } from '../js/pulse.js';
import { stepCounter } from '../js/steps.js';
import { rng } from './sim.mjs';

/* a pulse wave: a steep rise, a slow fall with a second bump. Beats are never quite even; breathing moves the whole signal */
function finger({ bpm, secs = 40, fps = 30, noise = .5, depth = 1.2, drift = 4, uneven = .02, seed = 1, flash = true }) {
  const r = rng(seed), p = pulseReader(); let phase = 0, len = 1, out = null;
  for (let i = 0; i < secs * fps; i++) {
    const t = i / fps * 1000 + r.g() * 3; phase += bpm / 60 / fps / len; if (phase >= 1) { phase -= 1; len = 1 + r.g() * uneven; }
    const w = Math.exp(-((phase - .25) ** 2) / .0162) + .35 * Math.exp(-((phase - .58) ** 2) / .04), slow = drift * Math.sin(t / 3800) + drift * .5 * Math.sin(t / 1900 + 1), n = () => noise * r.g();
    out = p.add((flash ? 210 : 70) - depth * w + slow + n(), (flash ? 45 : 14) - depth * .8 * w + slow * .3 + n(), (flash ? 30 : 10) + n(), t); if (out.done) return { ...out, after: t / 1000 };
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
test('lifting the finger starts over', () => { const p = pulseReader(); for (let i = 0; i < 200; i++) p.add(200, 40, 30, i * 33); assert.ok(p.now.secs > 6); p.add(120, 118, 110, 200 * 33); assert.deepEqual([p.now.finger, p.now.secs], [false, 0]); });

test('steps are counted, and a phone that is only handled is not walking', () => {
  const shake = (hz, size, noise, secs) => { const c = stepCounter(), r = rng(3); let t = 0; for (let i = 0; i < secs * 60; i++) { t += 1000 / 60; const p = 2 * Math.PI * hz * t / 1000, a = size * (Math.sin(p) + .35 * Math.sin(2 * p + .6) + .2 * Math.sin(p / 2)) + noise * (r.u() - .5); c.add(.3 * a + 1, .2 * a + 2, 9.4 + a * .9, t); } return c.count; };
  for (const [hz, size, noise] of [[1.8, 1.5, .6], [1.4, 1.2, .5], [2.7, 8, 3], [2.9, 12, 6]]) assert.ok(Math.abs(shake(hz, size, noise, 120) - hz * 120) < hz * 120 * .03, `${hz} steps a second`);
  assert.equal(shake(0, 0, .8, 120), 0); const c = stepCounter(); for (const [i, v] of [0, 0, 9, 0, 0, 0, 0, 0, 0, 7, 0, 0, 0].entries()) c.add(0, 0, 9.8 + v, i * 100); assert.equal(c.count, 0);
});
/* In a trouser pocket the steps of the other leg arrive much weaker, often too weak to see */
test('steps are counted in a trouser pocket too', () => {
  const walk = (cad, size, weak, seed) => {
    const r = rng(seed), c = stepCounter(), feet = [], T = 60 / cad, w = Math.min(.11, T * .2); for (let t = 1, k = 0; t < 119; k++, t += T * (1 + .03 * r.g())) feet.push([t, (k % 2 ? weak : 1) * (1 + .12 * r.g())]);
    for (let i = 0, j = 0; i < 120 * 60; i++) { const s = i / 60; while (j < feet.length - 1 && feet[j][0] < s - 1) j++; let up = 0; for (const [t, a] of feet.slice(Math.max(0, j - 2), j + 6)) { const d = s - t; up += a * (Math.exp(-((d - .02) ** 2) / (w * w)) - .75 * Math.exp(-((d - .02 - T * .42) ** 2) / (w * w * 2.2)) + .3 * Math.exp(-((d - .13) ** 2) / .0016)); } c.add(.35 * r.g(), .35 * r.g(), 9.81 + size * up + .35 * r.g(), 1e6 + s * 1000); }
    return c.count / feet.length;
  };
  for (const [cad, size, weak, least] of [[108, 3, .6, .97], [108, 3, .45, .95], [108, 3, .35, .88], [165, 9, .4, .9]]) { const l = [1, 2, 3, 4].map(seed => walk(cad, size, weak, seed)), got = l.reduce((a, x) => a + x, 0) / 4; assert.ok(got >= least && got < 1.04, `${cad} steps a minute, the other leg at ${weak * 100}%: ${(got * 100).toFixed(0)}% counted`); }
});
