/* Made-up runs for the tests: a true path, and what a phone would say about it. The error of a position wanders slowly, as it does in real life. */
export function rng(seed) {
  let a = seed >>> 0; const u = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return { u, g: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}
const BLOCK = [[0, 0, 1, 0, 120], [120, 0, 0, 1, 80], [120, 80, -1, 0, 120], [0, 80, 0, -1, 80]];
const bends = [[0, 0]]; for (let i = 0; i < 30000; i++) { const a = Math.sin(i / 23) * 1.1 + Math.sin(i / 71) * .9; bends.push([bends[i][0] + Math.cos(a), bends[i][1] + Math.sin(a)]); }
/* where someone is after d metres, in metres east and north */
export const PATHS = {
  straight: d => [d, 0],
  track(d) { const s = 84.39, r = 36.5, c = Math.PI * r; d %= 400; if (d < s) return [d, 0]; d -= s; if (d < c) return [s + r * Math.sin(d / r), r - r * Math.cos(d / r)]; d -= c; if (d < s) return [s - d, 2 * r]; d -= s; return [-r * Math.sin(d / r), r + r * Math.cos(d / r)]; },
  blocks(d) { d %= 400; for (const [x, y, dx, dy, l] of BLOCK) { if (d < l) return [x + dx * d, y + dy * d]; d -= l; } },
  winding(d) { const i = Math.floor(d), p = bends[i], q = bends[i + 1]; return [p[0] + (q[0] - p[0]) * (d - i), p[1] + (q[1] - p[1]) * (d - i)]; }
};
export const SKY = { ou: 4, tau: 300, white: .15, acc: 5, low: .92 }, USUAL = { ou: 6, tau: 150, white: .3, acc: 8, low: .8 }, CITY = { ou: 12, tau: 70, white: .8, acc: 16, vn: .3, low: .9 };
/* ou: size of the wandering error in m, tau: how slowly it wanders in s, white: jitter in m, acc: what the phone says, vn: error of its speed, doppler: whether it knows one,
   low: how much of the true speed it reports, and late: for how many seconds after a stop it still says 0. Both are as in public recordings of iPhones and Android phones on foot, whose way was known
   stops: [[after metres, seconds]] */
export function walkOf({ path = 'blocks', dist = 5000, v = 2.8, noise = USUAL, seed = 1, stops = [], hz = 1, alt = () => 900, lat0 = 12.957, lng0 = 77.716, t0 = 1.7e12 } = {}) {
  const r = rng(seed), n = { vn: .15, doppler: true, low: .85, late: 6, ...noise }, fixes = [], todo = [...stops], dt = 1 / hz, k = Math.exp(-dt / n.tau), j = Math.sqrt(1 - k * k);
  let d = 0, t = 0, ox = n.ou * r.g(), oy = n.ou * r.g(), pace = v, left = 0, quiet = 0;
  while (d < dist) {
    let now = pace; pace += (v - pace) * .1 + r.g() * .06; if (todo.length && d >= todo[0][0]) left = todo.shift()[1]; if (left > 0) { left -= dt; now = 0; quiet = n.late; } else quiet -= dt;
    d += now * dt; t += dt; ox = ox * k + n.ou * j * r.g(); oy = oy * k + n.ou * j * r.g();
    const [x, y] = PATHS[path](d), px = x + ox + n.white * r.g(), py = y + oy + n.white * r.g();
    fixes.push({ t: t0 + t * 1000, lat: lat0 + py / 6371008.8 * 180 / Math.PI, lng: lng0 + px / (6371008.8 * Math.cos(lat0 * Math.PI / 180)) * 180 / Math.PI, acc: n.acc, alt: alt(d) + .4 * r.g(), altAcc: 4, speed: n.doppler ? Math.max(0, (quiet > 0 ? 0 : now * n.low) + n.vn * r.g()) : null, d, x: px, y: py });
  }
  return { fixes, dist: d, secs: t, stopped: stops.reduce((a, s) => a + s[1], 0) };
}

/* What a step counter says about the same walk, [ms, steps, metres, steps a minute]: nothing for the first four seconds of walking, then all of it, every two seconds.
   spot: [[from, to]] seconds in which someone moves without getting anywhere */
export function stepsOf(w, { c = 100, metres = false, rate = true, spot = [] } = {}) {
  const out = [], t0 = w.fixes[0].t; let n = 0, credit = 0, moving = 0, was = 0, before = t0 - 1000;
  w.fixes.forEach((f, i) => {
    const dt = (f.t - before) / 1000, on = (f.d - was) / dt > .2 || spot.some(([a, b]) => f.t - t0 > a * 1000 && f.t - t0 < b * 1000); before = f.t; was = f.d;
    if (on) { moving += dt; n += c / 60 * dt; if (moving >= 4) credit = n; } else { moving = 0; credit = Math.max(credit, n - 2); n = credit; }
    if (i % 2 === 0) out.push([f.t + 300, Math.floor(credit), metres ? f.d : undefined, rate ? moving >= 4 ? c : 0 : undefined]);
  });
  return out;
}
/* the same places as a phone in a building knows them: from the wifi around, or badly through a window */
export const wifi = (fixes, seed = 3) => { const r = rng(seed); return fixes.filter((_, i) => i % 3 === 0).map(f => ({ ...f, acc: 25 + 45 * r.u(), speed: null, lat: f.lat + r.g() * 1.5e-4, lng: f.lng + r.g() * 1.5e-4 })); };
export const byWindow = (fixes, seed = 5) => { const r = rng(seed); let x = 0, y = 0; return fixes.map(f => { x = x * .98 + r.g() * .6; y = y * .98 + r.g() * .6; return { ...f, acc: 12, speed: Math.max(0, .12 + .12 * r.g()), lat: 12.957 + y / 111195, lng: 77.716 + x / 108000 }; }); };
