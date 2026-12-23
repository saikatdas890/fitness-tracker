/* Reads the heart rate from the colour of a fingertip over the camera: with each beat more blood takes in more light. Pure.

     const p = pulseReader();
     p.add(r, g, b, ms, rough)   the average colour of a video frame, 0 to 255, and how much the picture differs from one spot to the next
       -> { finger, dark: something covers the lens and no light gets through, slow: too few pictures come to say anything, secs: of steady signal, bpm: 0 until there is one, sure: 0 to 1, done, wave: [the last seconds, -1 to 1] }
   Every picture is added once.

   Colours are laid out evenly in time, slow drifts are taken off, and the strongest tone with its overtones is the beat.
   It is only believed when it stands alone, and when the looks of five seconds agree. Tried on the fingers of 18 people, filmed by a phone while an ECG ran (BUT PPG):
   where experts call the signal clear, 97 of 100 numbers are right and half are within 1.3 beats. Over all signals 89 of 100 are right. When it was not asked to stand alone, that was 55 */
const RATE = 30, LONG = 10, LEAST = 7, NEED = 14;         // samples a second, seconds looked at, seconds before the first number, seconds before it counts
const SLOW = 40, FAST = 210;                              // beats a minute that are looked for
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];
const around = (a, half) => { const out = new Float64Array(a.length); let sum = 0, n = 0; for (let i = -half; i < a.length; i++) { if (i + half < a.length) { sum += a[i + half]; n++; } if (i - half - 1 >= 0) { sum -= a[i - half - 1]; n--; } if (i >= 0) out[i] = sum / n; } return out; };   // running average

/* a finger over the lens lets hardly anything through but red, and there is nothing to see in it */
export const isFinger = (r, g, b, rough = 0) => r > 28 && r > g * 1.3 && r > b * 1.3 && rough < 10;

/* rows: [[ms, value]] in order -> evenly spaced values of the last LONG seconds, without drift and equally strong throughout */
function even(rows) {
  const end = rows.at(-1)[0], n = Math.min(LONG * RATE, Math.floor((end - rows[0][0]) / 1000 * RATE)), out = new Float64Array(n); let j = 0;
  for (let i = 0; i < n; i++) { const t = end - (n - 1 - i) * 1000 / RATE; while (j < rows.length - 2 && rows[j + 1][0] < t) j++; const [a, b] = [rows[j], rows[j + 1]]; out[i] = a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1))); }
  const base = around(out, Math.round(RATE * .55)), flat = around(out.map((v, i) => v - base[i]), 1), size = around(flat.map(v => v * v), RATE); return flat.map((v, i) => v / Math.sqrt(size[i] + 1e-12));
}
/* The beat in a signal: { bpm, sure, alone }. A pulse wave is a tone with overtones, so each possible rate is judged by its own strength and that of its double and triple.
   sure: the share of everything that moves which belongs to that beat
   alone: the same share of only what lies near it, up to .6 Hz away. A restless hand has a strongest tone too, but with others right beside it; next to a heartbeat it is quiet */
const STEP = .02, LOW = .3, TOP = FAST / 60 * 2.2, FIRST = Math.round((SLOW / 60 - LOW) / STEP);
export function beatOf(x) {
  const n = x.length, count = Math.ceil((TOP - LOW) / STEP), power = new Float64Array(count), hann = Float64Array.from(x, (v, i) => v * (.5 - .5 * Math.cos(2 * Math.PI * i / (n - 1))));
  for (let k = 0; k < count; k++) { const w = 2 * Math.PI * (LOW + k * STEP) / RATE, c = 2 * Math.cos(w); let a = 0, b = 0; for (let i = 0; i < n; i++) { const s = hann[i] + c * a - b; b = a; a = s; } power[k] = a * a + b * b - c * a * b; }   // one tone at a time (Goertzel)
  const at = f => power[Math.round((f - LOW) / STEP)] || 0, all = power.reduce((a, v, k) => k < FIRST ? a : a + v, 0) || 1; let best = 0, top = 0;
  for (let k = FIRST + 1, f; (f = LOW + k * STEP) <= FAST / 60; k++) { if (power[k] < power[k - 1] || power[k] < power[k + 1]) continue; const two = at(2 * f), three = at(3 * f); if (power[k] < .3 * Math.max(two, three)) continue;   // its overtones are louder: this is half or a third of the beat
    const v = Math.sqrt(power[k]) + .6 * Math.sqrt(two) + .3 * Math.sqrt(three); if (v > top) { top = v; best = k; } }
  if (!best) return { bpm: 0, sure: 0, alone: 0 }; const [a, b, c] = [power[best - 1], power[best], power[best + 1]], d = a - 2 * b + c, f = LOW + (best + (d ? .5 * (a - c) / d : 0)) * STEP, wide = Math.round(.14 / STEP); let own = 0, near = 0, beside = 0;
  for (const m of [1, 2, 3]) for (let k = Math.round((f * m - LOW) / STEP) - wide, e = k + 2 * wide; k <= e; k++) own += power[k] || 0;
  for (let k = -30; k <= 30; k++) { const v = power[best + k] || 0; if (Math.abs(k) <= 8) near += v; else if (Math.abs(k) >= 12) beside += v; }
  return { bpm: f * 60, sure: Math.min(1, own / all), alone: near / (near + beside || 1) };
}

const SLIP = 500, TWITCH = 4;                             // ms for which the finger may be gone, and jumps in the brightness within four seconds that are still a finger at rest
/* Beats that fall between two pictures look like slower ones: with three pictures a second, 95 beats a minute come out as 50. Pictures further apart than GAP ms may only fill this share of the time */
const GAP = 90, THIN = .3;
export function pulseReader() {
  let rows = [], looks = [], next = 0, held = 0, jumps = [], off = [0, 0], now;   // rows: [ms, red, green] as logarithms; held: when the finger was last there; off: what the brightness has jumped by so far
  const again = (finger, dark = false) => { rows = []; looks = []; jumps = []; off = [0, 0]; next = 0; now = { finger, dark, slow: false, secs: 0, bpm: 0, sure: 0, done: false, wave: [] }; }; again(false);
  return {
    add(r, g, b, t, rough) {
      if (now.done) return now; const was = rows.at(-1); if (was && t <= was[0]) return now;
      if (!isFinger(r, g, b, rough)) { if (!was || t - held > SLIP) again(false, r + g + b < 50); return now; } if (was && t - held > SLIP + 200) { again(true); now.slow = true; } held = t;
      let x = -Math.log(r + 1) + off[0], y = -Math.log(g + 1) + off[1]; const last = rows.at(-1);
      /* The camera changes its exposure, or the finger moves a little: the signal goes on from where it was. When that happens again and again, nobody is holding still */
      if (last && Math.abs(x - last[1]) > Math.max(.09, 9 / (r + 1))) { jumps = jumps.filter(j => t - j < 4000); jumps.push(t); if (jumps.length > TWITCH) { again(true); x = -Math.log(r + 1); y = -Math.log(g + 1); } else { off[0] += last[1] - x; off[1] += last[2] - y; x = last[1]; y = last[2]; } }
      rows.push([t, x, y]); while (t - rows[0][0] > (LONG + 1) * 1000) rows.shift();
      now.finger = true; now.dark = false; now.secs += rows.length > 1 ? Math.min(.2, (t - rows.at(-2)[0]) / 1000) : 0; if (t < next) return now; next = t + 500; const span = t - rows[0][0]; if (span < 2000) return now;
      now.slow = rows.reduce((a, w, i) => { const gap = i ? w[0] - rows[i - 1][0] : 0; return gap > GAP ? a + gap : a; }, 0) > THIN * span; if (now.slow) { looks.push(0); now.bpm = now.sure = 0; now.wave = []; return now; }
      /* red is often as bright as it gets under the flash, and then green shows the beat better */
      const [p, q] = [1, 2].map(c => even(rows.map(w => [w[0], w[c]]))), a = beatOf(p), z = beatOf(q), [use, wave] = a.sure >= z.sure ? [a, p] : [z, q];
      now.wave = [...wave.slice(-RATE * 4)].map(v => Math.max(-1, Math.min(1, v / 2.4))); if (now.secs < LEAST) return now;
      looks.push(use.sure > .5 && use.alone > .76 ? use.bpm : 0); if (looks.length > 11) looks.shift(); const good = looks.slice(-7).filter(Boolean);
      if (good.length < 4) { now.bpm = 0; now.sure = use.sure; return now; } const mid = median(good), close = l => l.filter(v => Math.abs(v - mid) < Math.max(3, mid * .04)).length;
      now.sure = use.sure; now.bpm = close(good) >= 4 ? Math.round(mid) : 0; now.done = now.secs >= NEED && close(looks) >= 10; return now;
    }, again: () => again(false), get now() { return now; }
  };
}

/* The pulse by hand: someone taps along with it. times: when they tapped, in ms -> { bpm: 0 until it is clear, n: beats that count, done } */
export function tapped(times) {
  let l = []; for (const t of times) { if (l.length && t - l.at(-1) > 2200) l = []; if (!l.length || t - l.at(-1) > 180) l.push(t); } const n = l.length, none = { bpm: 0, n, done: false }; if (n < 5) return none;
  /* a straight line through all taps: one that came late hardly matters */
  l = l.slice(-30); const k = l.length, mx = (k - 1) / 2, my = l.reduce((a, t) => a + t - l[0], 0) / k; let up = 0, down = 0; l.forEach((t, i) => { up += (i - mx) * (t - l[0] - my); down += (i - mx) ** 2; }); const beat = up / down, bpm = Math.round(60000 / beat);
  const uneven = Math.sqrt(l.reduce((a, t, i) => a + (t - l[0] - my - (i - mx) * beat) ** 2, 0) / k) / beat; return bpm < 30 || bpm > 230 || uneven > .3 ? none : { bpm, n, done: n >= 12 && l.at(-1) - l[0] >= 8000 };
}
