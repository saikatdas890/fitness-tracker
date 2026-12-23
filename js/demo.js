/* Made-up weeks of meals, runs and walks, so the charts can be explored before anything is logged. Never saved. */
import { F, itemOf, short } from './foods.js';
import { cleanMeal, cleanRun } from './model.js';
import { daysBack, day } from './util.js';
import { replay } from './track.js';

/* [food, how many of its own measure], or [food, amount, measure] */
const B = [[['Idli', 2], ['Sambar', 1], ['Coconut chutney', 2]], [['Vegetable poha', 1], ['Banana', 1]], [['Masala dosa', 1], ['Coconut chutney', 2]], [['Potato parantha', 2], ['Curd, plain', 1]], [['Vegetable upma', 1], ['Papaya', 1]]];
const L = [[['Boiled rice', 1, 'bowl'], ['Mixed dal', 1], ['Potato cauliflower', 1], ['Curd, plain', 1]], [['Chapati/Roti', 3], ['Kidney bean curry', 1.5], ['Tomato onion raita', 1]], [['Vegetable biryani', 1], ['Tomato onion raita', 1]], [['Boiled rice', 2], ['Fish curry', 1.5]], [['Chapati/Roti', 3], ['Spinach paneer (', 1.5]]];
const N = [[['Almonds', 15]], [['Potato samosa', 2]], [['Guava', 1]], [['Peanuts', 1]], [['Orange', 1]]];
const D = [[['Chapati/Roti', 3], ['Chicken curry', 1.5]], [['Chapati/Roti', 3], ['Whole moong', 1.5], ['Paneer, plain', 3]], [['Boiled rice', 2], ['Sambar', 1.5], ['Boiled egg (', 2]], [['Chapati/Roti', 4], ['Pea paneer curry', 1.5]], [['Boiled rice', 2], ['Dal makhani', 1.5]]];

/* Rounds through Cubbon Park in Bengaluru, as a phone would have recorded them, one position every four seconds. seed makes each of them a little different */
function park({ t, type, km, pace, beat, seed }) {
  const rows = [], lat0 = 12.9763, lng0 = 77.5929, wave = k => Math.sin(k * 1.7 + seed) * .5 + Math.sin(k * .61 + seed * 2.3) * .5; let a = seed, m = 0, s = 0;
  while (m < km * 1000) {
    const e = 430 + 70 * Math.sin(2 * a + seed) + 60 * Math.sin(3 * a - 1.4 * seed) + 24 * Math.sin(7 * a + 2 * seed), v = 1000 / (pace * (1 + .05 * wave(m / 400) + (m < 500 ? .04 : 0))), x = e * 1.2 * Math.cos(a + seed), y = e * .85 * Math.sin(a + seed);
    rows.push({ t: t + s * 1000, lat: lat0 + y / 111195, lng: lng0 + x / 111195 / Math.cos(lat0 * Math.PI / 180), alt: 905 + 9 * Math.sin(a * 1.3) + 4 * Math.sin(a * 3.1), m, hr: Math.round(beat * (1 - .28 * Math.exp(-s / 140)) + 4 * wave(m / 250) + s / 400) }); s += 4; m += v * 4; a += v * 4 / (e * 1.02);
  }
  return rows;
}
const PLAN = { 2: ['run', 5.2, 338, 151], 3: ['walk', 2.6, 690, 102], 4: ['run', 4.1, 325, 156], 6: ['run', 8.3, 352, 147], 0: ['walk', 4.4, 705, 99] };   // by day of the week: what, km, seconds per km, heart rate
const doneOn = (d, i) => { const p = PLAN[day(d).getDay()]; if (!p || i % 13 === 5) return null; const [type, km, pace, beat] = p, k = (i * 7 % 5 - 2) / 2; return { t: +day(d) + (type === 'run' ? 6.4 : 18.2) * 36e5 + i % 4 * 5e5, type, km: km * (1 + .08 * k), pace: pace * (1.06 - i * .0011 + .015 * k), beat: beat + 3 * k, seed: i % 9 + .3 }; };

export function demoData(n = 30) {
  const meals = new Map(), days = new Map(), runs = new Map(), made = new Map(), find = name => F.find(f => f.n.toLowerCase().startsWith(name.toLowerCase()));
  const add = (d, slot, list, h) => { const items = list.map(([name, n, m]) => { const f = find(name); return f && itemOf(f, n, m); }).filter(Boolean), id = `demo-${d}-${slot}`; meals.set(id, cleanMeal(id, { d, t: +day(d) + h * 36e5, slot, name: items.map(i => short(i.n)).slice(0, 3).join(', '), items })); };
  daysBack(n).forEach((d, i) => {
    const e = (i * 7) % 5, now = i === n - 1;
    add(d, 'Breakfast', B[(i + 1) % 5], 8.5); add(d, 'Lunch', L[(i + e) % 5], 13);
    if (!now) { if (i % 6 !== 4) add(d, 'Snack', N[(i * 3) % 5], 17); if (i % 11 !== 7) add(d, 'Dinner', D[(i * 2 + 1) % 5], 20.5); }
    days.set(d, { d, water: now ? 1250 : 1500 + (i * 5 % 4) * 250, ...(i % 3 === 0 || now ? { weight: Math.round((73.6 - i * .045 + ((i * 7) % 5 - 2) * .12) * 10) / 10 } : {}), steps: now ? 4210 : 6200 + (i * 37 % 11) * 640, rest: i % 2 && !now ? undefined : Math.round(63 - i * 5 / n + (i * 5 % 4) * .7) });
    const p = doneOn(d, i); if (p && p.t < Date.now()) { const { run, track } = replay(park(p), { type: p.type, kg: 71 }), id = `demo-run-${d}`; runs.set(id, cleanRun(id, { ...run, src: 'gps', track: 1 })); made.set(id, track); }
  });
  return { meals, days, runs, track: run => made.get(run.id) };
}
