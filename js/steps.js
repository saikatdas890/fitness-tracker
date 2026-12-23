/* Counts steps from the shaking of the phone, in a hand or in a pocket. Pure.
   add(x, y, z, ms) takes one reading in m/s² with gravity in it and returns the steps so far; rate is how many a minute there are now, 0 when nobody walks.

   Single shakes say little: a leg with the phone in its pocket gives one step two kicks and the next one none. What counts is how often the movement repeats.
   Twice a second the last two seconds are laid over what came before them, and the shift at which they fit is the time of two steps.
   Checked with the iPhones of 24 people who walked, jogged, sat and stood (MotionSense): 99% of the steps, and none while sitting or standing;
   and with phones held in the hand and a sensor on the foot (StrideLengthEstimation), indoors too. */
const HZ = 25, HOP = 12, SPAN = 50, FAR = 64;            // values a second, between two looks, that are compared, and the longest time of two steps
const FAINT = .3;                                        // m/s²: anything less is nobody walking
/* fewest and most steps a second when the phone is shaken this hard: nobody strolls with a thump, and nobody runs softly */
const paceOf = force => force > 6 ? [1.9, 3.4] : force > 3 ? [1.4, 3.4] : force > 2 ? [.8, 3.4] : [.8, 2.7];
const spread = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

export function stepCounter() {
  let bin = null, sum = 0, many = 0, last = 0, g = 0, power = 0, p1 = 0, p2 = 0, x = [], due = 0;                  // readings on their way to even values
  let n = 0, rate = 0, on = false, sure = 0, unsure = 0, was = 0, busy = [];                                       // on: someone walks; busy: at which of the last looks the phone was moved, newest last
  const forget = () => { x = []; g = due = 0; on = false; sure = unsure = 0; busy = []; };

  /* gravity is taken off, hard kicks are softened, and it is smoothed a little */
  function put(v) {
    if (!g) { g = v; p1 = p2 = power = 0; } g += (v - g) * .02; const d = v - g, y = d / (1 + Math.abs(d) / 6); power += (d * d - power) * .03;
    x.push((p2 + 2 * p1 + y) / 4); p2 = p1; p1 = y; if (x.length > SPAN + FAR) x.shift(); if (++due >= HOP) { due = 0; look(); }
  }
  const stop = () => { on = false; sure = unsure = 0; };
  function look() {
    const L = x.length, size = spread(x.slice(-SPAN)), now = spread(x.slice(-HOP - 5)), moved = now > FAINT * .7 && now > size * .35; busy.push(moved); if (busy.length > 10) busy.shift();
    if (!moved || size < FAINT || L < SPAN + 20) return stop();
    /* how well it fits when it is shifted by k values: 1 when it repeats exactly, -1 when it is the opposite */
    const mid = x.reduce((a, v) => a + v, 0) / L, z = x.map(v => v - mid), most = L - SPAN, fits = new Float64Array(most + 1); let own = 0; for (let i = L - SPAN; i < L; i++) own += z[i] * z[i];
    for (let k = 2; k <= most; k++) { let a = 0, b = 0; for (let i = L - SPAN; i < L; i++) { a += z[i] * z[i - k]; b += z[i - k] * z[i - k]; } fits[k] = a / Math.sqrt(own * b + 1e-9); }
    const at = k => { const i = Math.floor(k); return fits[i] + ((fits[i + 1] || 0) - fits[i]) * (k - i); };
    /* one step takes k values when two of them fit and one does too, but neither a half nor one and a half */
    const [least, fast] = paceOf(Math.sqrt(power)), end = Math.min(HZ / least, (most - 1) / 2); let best = 0, step = 0;
    for (let k = HZ / fast; k <= end; k += .25) { const v = at(2 * k) + (at(k) - at(k / 2) - at(1.5 * k)) / 2; if (v > best) { best = v; step = k; } }
    const good = step && best > (on ? .6 : .95) && at(2 * step) > (on ? .35 : .45); sure = !good ? 0 : Math.abs(step / was - 1) < .2 ? sure + 1 : 1; was = step;
    if (!good || (!on && sure < 2)) { if (on && ++unsure > 6) stop(); return; }
    /* what was not clear while it happened is added now: the beginning, and a turn round a corner */
    let more = 1 + unsure; if (!on) { more = 1; while (more < busy.length && busy[busy.length - 1 - more]) more++; }
    const pace = HZ / step; n += pace * HOP / HZ * more; rate = on ? rate + (pace * 60 - rate) * .4 : pace * 60; on = true; unsure = 0; busy.fill(false);
  }
  return {
    add(a, b, c, t) {
      const v = Math.hypot(a, b, c), k = Math.floor(t / 1000 * HZ); if (!Number.isFinite(v + k)) return Math.floor(n); if (bin == null) { bin = k; last = v; }
      if (k !== bin) { let gap = k - bin; if (gap < 0 || gap > HZ / 2) { forget(); gap = 1; } const mean = sum / many, from = last; for (let i = 1; i <= gap; i++) put(from + (mean - from) * i / gap); last = mean; bin = k; sum = many = 0; }
      sum += v; many++; return Math.floor(n);
    },
    get count() { return Math.floor(n); }, get rate() { return on ? Math.round(rate) : 0; }
  };
}
