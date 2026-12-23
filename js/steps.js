/* Counts steps from the shaking of the phone. Pure. add(x, y, z, ms) takes one reading in m/s² with gravity in it and returns the steps so far.
   Six even steps in a row have to come first, so taking the phone out of a pocket is not walking.
   In a trouser pocket the other leg's steps arrive weaker, at times too weak to see: a gap of two steps in the middle of a walk holds one of them. */
export function stepCounter() {
  let g = 0, a = 0, size = 0, low = true, last = 0, row = [], n = 0, before = 0;
  return {
    add(x, y, z, t) {
      const m = Math.hypot(x, y, z), dt = before ? Math.min(.1, Math.max(.001, (t - before) / 1000)) : .016; before = t; if (!g) g = m;
      g += (m - g) * Math.min(1, dt * 1.2); a += (m - g - a) * Math.min(1, dt * 18); size = Math.max(Math.abs(a), size * Math.exp(-dt / 1.5));   // gravity, the shake without its noise, how strong it has been lately
      if (a < size * .1) low = true;
      if (!low || a < Math.max(.7, size * .45)) return n; low = false;
      let gap = t - last; if (gap < 240) return n; last = t;
      if (row.length >= 5 && gap < 1700) { const usual = [...row].sort((p, q) => p - q)[row.length >> 1]; if (gap > usual * 1.6 && gap < usual * 2.4) { n++; gap /= 2; row.push(gap); } }
      if (gap > 1500 || (row.length && Math.abs(gap / row.at(-1) - 1) > .6)) { row = gap > 1500 ? [] : [gap]; return n; }
      row.push(gap); while (row.length > 8) row.shift(); if (row.length === 5) n += 6; else if (row.length > 5) n++; return n;
    },
    get count() { return n; }
  };
}
