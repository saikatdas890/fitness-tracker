/* Small helpers with no app knowledge. Pure, so tests can import them in Node. */
export const VERSION = '1.0';
export const num = (x, lo = 0, hi = 1e6) => { x = typeof x === 'object' ? NaN : Number(x); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo; };
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/* formatters are slow to make and quick to use, so each kind is made once */
const kept = make => { const all = {}; return o => all[JSON.stringify(o)] ||= make(o); };
const numbers = kept(o => new Intl.NumberFormat('en-IN', o)), dates = kept(o => new Intl.DateTimeFormat('en-IN', o));

/* 1,234 / 12 / 3.4: one decimal only below 10, unless a precision is given */
export const fmt = (x, d) => {
  const places = d ?? (Math.abs(x) < 9.95 ? 1 : 0), r = Number(Number(x).toFixed(places));
  return numbers({ maximumFractionDigits: places }).format(Object.is(r, -0) ? 0 : r);
};

/* dates are local "YYYY-MM-DD" strings, so a meal stays on the day it was eaten in any time zone */
export const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const shift = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
export const today = () => iso(new Date());
export const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && iso(day(s)) === s;
export const gapDays = (a, b) => Math.round((day(b) - day(a)) / 864e5);
export const daysBack = (n, end = today()) => Array.from({ length: n }, (_, i) => shift(end, i - n + 1));
export const nice = (s, o = { day: 'numeric', month: 'short' }) => dates(o).format(day(s));
export const dayName = s => { const n = gapDays(s, today()); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : nice(s, { weekday: 'long' }); };

export const plural = (n, one, many = one + 's') => `${typeof n === 'number' ? fmt(n) : n} ${Number(n) === 1 ? one : many}`;
export const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const cx = (...a) => a.filter(Boolean).join(' ');
/* false until the person has tapped or pressed something since the page opened. A link on another website can open any screen, but should not switch the camera on */
export const touched = () => globalThis.navigator?.userActivation?.hasBeenActive !== false;
/* true when the person asked their device for less movement */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
