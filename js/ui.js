/* Building blocks. Every screen is made from these, so spacing, type and behaviour stay the same everywhere. */
import { html, useEffect, useId, useRef, useState, useLayoutEffect } from './vendor/preact.js';
import { ICONS } from './icons.js';
import { calm, cx, fmt, clamp } from './util.js';
import { MACRO, at } from './nutrition.js';
import { measures, amount, manyOf } from './foods.js';

export const SLOT_ICON = { Breakfast: 'sun-horizon', Lunch: 'sun', Snack: 'coffee', Dinner: 'moon' };

export function Icon({ name, size = 22, w = 'regular', class: c, label }) {
  const p = ICONS[name] || ICONS.question;
  return html`<svg class=${cx('i', c)} viewBox="0 0 256 256" width=${size} height=${size} aria-hidden=${label ? undefined : 'true'} role=${label && 'img'} aria-label=${label}><path d=${p[w === 'fill' ? 1 : w === 'bold' ? 2 : 0] || p[0]} /></svg>`;
}

/* A tab's page: large title that shrinks into the top bar on scroll. end: buttons at the top right */
export function Page({ title, sub, end, children }) {
  const mark = useRef(), [on, setOn] = useState(false);
  useEffect(() => { const io = new IntersectionObserver(([e]) => setOn(!e.isIntersecting), { rootMargin: '-56px 0px 0px' }); io.observe(mark.current); return () => io.disconnect(); }, []);
  return html`<header class=${cx('bar', on && 'on')}><span></span><div class="t-head" aria-hidden="true">${title}</div><div class="end">${end}</div></header>
  <main class="page"><div class="title"><div>${sub && html`<p class="t-sub dim">${sub}</p>`}<h1 class="t-large" ref=${mark} tabindex="-1">${title}</h1></div></div>${children}</main>`;
}
/* where the focus goes when what had it is gone: a page was changed, or a row deleted */
export const focusTitle = () => requestAnimationFrame(() => document.querySelector('.page h1')?.focus({ preventScroll: true }));
export const IconBtn = ({ icon, label, onClick, w = 'bold', size = 18, class: c, ...rest }) => html`<button type="button" class=${cx('ico', c)} aria-label=${label} onClick=${onClick} ...${rest}><${Icon} name=${icon} w=${w} size=${size} /></button>`;

/* A titled group. foot: small explanation under it */
export const Section = ({ title, end, foot, children, class: c }) => html`<section class=${cx('sec', c)}>${(title || end) && html`<div class="sec-h"><h2 class="t-2">${title}</h2>${end}</div>`}${children}${foot && html`<p class="sec-f">${foot}</p>`}</section>`;

/* One line in a .list. Becomes a button when onClick is given.
   icon: icon name in a grey disc; glyph: icon name on its own, in the accent colour; img: photo; pic: any other drawing; val: right-hand value; chev: show that it opens something */
export function Row({ icon, glyph, img, pic, title, sub, lines = 1, val, chev, onClick, class: c, children, ...rest }) {
  const body = html`${pic || (img ? html`<img class="thumb" src=${img} alt="" />` : icon ? html`<span class="disc"><${Icon} name=${icon} w="fill" size=${19} /></span>` : glyph && html`<${Icon} name=${glyph} size=${24} class="glyph" />`)}
    <span class="main"><span class=${cx('clip', lines > 1 && 'clip2')}>${title}</span>${sub && html`<span class="t-sub clip" style=${lines > 1 ? `-webkit-line-clamp:${lines}` : undefined}>${sub}</span>`}</span>
    ${val != null && html`<span class="val num">${val}</span>`}${children}${chev && html`<${Icon} name="caret-right" w="bold" size=${15} class="chev" />`}`;
  return onClick ? html`<button type="button" class=${cx('row', c)} onClick=${onClick} ...${rest}>${body}</button>` : html`<div class=${cx('row', c)} ...${rest}>${body}</div>`;
}
/* Swipe left (or tab to it) for a red action */
export const Swipe = ({ label = 'Delete', onDo, children }) => html`<div class="swipe">${children}<button type="button" class="do" onClick=${e => { e.currentTarget.parentNode.scrollLeft = 0; onDo(); }}>${label}</button></div>`;

/* Segmented control. options: [[value, label]] */
export function Seg({ label, value, options, onChange }) {
  const name = useId();
  return html`<div class="seg" role="radiogroup" aria-label=${label}>${options.map(([v, l]) => html`<label key=${v}><input type="radio" name=${name} checked=${v === value} onChange=${() => onChange(v)} />${l}</label>`)}</div>`;
}

/* ---------- form rows, for use inside .list ---------- */
export const TextRow = ({ label, value, onInput, unit, ...rest }) => html`<label class="row"><span>${label}</span><input class="in" type="text" value=${value ?? ''} onInput=${e => onInput(e.currentTarget.value)} ...${rest} />${unit && html`<span class="unit">${unit}</span>`}</label>`;
/* keeps what is typed while it is being typed; calls onInput with a number, or null when empty */
export function NumRow({ label, value, onInput, unit, step = 'any', placeholder = 'Not set', ...rest }) {
  const [text, set] = useState(value ?? ''), own = useRef(value);
  if (own.current !== value && document.activeElement?.dataset?.num !== label) { own.current = value; if (text !== (value ?? '')) set(value ?? ''); }
  return html`<label class="row"><span>${label}</span><input class="in num" data-num=${label} type="number" inputmode="decimal" step=${step} placeholder=${placeholder} value=${text} onInput=${e => { const s = e.currentTarget.value; set(s); own.current = s === '' ? null : +s; onInput(own.current); }} ...${rest} />${unit && text !== '' && html`<span class="unit">${unit}</span>`}</label>`;
}
export const SelectRow = ({ label, value, options, onChange }) => html`<label class="row"><span>${label}</span><span class="sel"><select class="in" value=${value ?? ''} onChange=${e => onChange(e.currentTarget.value)}>${options.map(([v, l]) => html`<option key=${v} value=${v} selected=${String(v) === String(value ?? '')}>${l}</option>`)}</select><${Icon} name="caret-up-down" w="bold" size=${17} /></span></label>`;
export const SwitchRow = ({ label, sub, checked, onChange }) => html`<label class="row"><span class="main"><span>${label}</span>${sub && html`<span class="t-sub">${sub}</span>`}</span><input type="checkbox" role="switch" class="switch" checked=${checked} onChange=${e => onChange(e.currentTarget.checked)} /></label>`;


export function SearchBox({ value, onInput, placeholder, label = placeholder, focus, children }) {
  const ref = useRef(); useEffect(() => { if (focus) ref.current.focus(); }, []);
  return html`<div class="search"><${Icon} name="magnifying-glass" w="bold" size=${18} /><input ref=${ref} type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck=${false} aria-label=${label} placeholder=${placeholder} value=${value} onInput=${e => onInput(e.currentTarget.value)} onKeyDown=${e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />${value ? html`<button type="button" class="x" aria-label="Clear search" onClick=${() => { onInput(''); ref.current.focus(); }}><${Icon} name="x-circle" w="fill" size=${18} /></button>` : children}</div>`;
}

/* ---------- progress ---------- */
/* cap: `of` is a limit, not a goal, so going past it is shown in the warning colour */
export const Meter = ({ value, of, cap, label }) => html`<span class=${cx('meter', cap && value > of * 1.0001 && 'over')} role=${label && 'img'} aria-label=${label}><i style=${`width:${clamp(value / (of || 1) * 100, 0, 100)}%`}></i></span>`;
/* how far along, as a plain ring. good: going past the end is fine */
export function Ring({ value, of, size = 84, width = 9, label, good }) {
  const r = (size - width) / 2, C = 2 * Math.PI * r, p = clamp(value / (of || 1), 0, 1);
  return html`<svg class=${cx('ring', !good && value > of && 'over')} width=${size} height=${size} role="img" aria-label=${label}><circle cx=${size / 2} cy=${size / 2} r=${r} stroke-width=${width} /><circle class="on" cx=${size / 2} cy=${size / 2} r=${r} stroke-width=${width} stroke-dasharray=${C} style=${`stroke-dashoffset:${C * (1 - p)}px;${p ? '' : 'opacity:0'}`} /></svg>`;
}
/* the number on screen, on its way to n */
export function useCount(n, ms = 420, wait = 250) {
  const [v, set] = useState(n), now = useRef(n);
  useEffect(() => {
    const a = now.current, show = x => { now.current = x; set(x); }; if (a === n) return;
    if (calm()) return show(n);
    let id, t0; const step = t => { t0 ??= t; const p = clamp((t - t0 - wait) / ms, 0, 1); show(Math.round(a + (n - a) * (1 - (1 - p) ** 3))); if (p < 1) id = requestAnimationFrame(step); };
    id = requestAnimationFrame(step); return () => cancelAnimationFrame(id);
  }, [n]);
  return v;
}
/* onPick(k): makes each of them a button */
export const Macros = ({ sum, t, onPick }) => html`<div class="macros">${MACRO.map(([k, n]) => html`<${onPick ? 'button' : 'div'} key=${k} type=${onPick && 'button'} class=${'c-' + k} onClick=${onPick && (() => onPick(k))}><span class="t-foot">${n}</span><span><b class=${k !== 'p' && sum[at[k]] > t[k] * 1.1 && 'warn-text'}>${fmt(sum[at[k]], 0)}</b><small> / ${fmt(t[k])} g</small></span><${Meter} value=${sum[at[k]]} of=${t[k]} /></${onPick ? 'button' : 'div'}>`)}</div>`;
/* a line of four numbers: kcal, protein, carbs, fat */
export const Totals = ({ sum }) => html`<div class="card pad totals">${[['kcal', sum[0], ''], ...MACRO.map(([k, n]) => [n, sum[at[k]], ' g'])].map(([n, v, u]) => html`<div key=${n}><b class="num">${fmt(v)}${u}</b><span class="t-foot dim">${n}</span></div>`)}</div>`;

/* ---------- amounts ----------
   How much of a food, in household measures: less, a number that can be typed over, more, and the measure.
   food: from the table; item: the meal item being edited; onChange({ g, q, m }) */
const HALF = { '¼': .25, '½': .5, '¾': .75 };
const readAmount = s => { const m = String(s).replace(',', '.').match(/^\s*(\d*\.?\d*)\s*([¼½¾])?\s*$/); return m ? (+m[1] || 0) + (HALF[m[2]] || 0) : 0; };
export function Portion({ food, item, onChange }) {
  const grams = { id: 'g', one: 'g', many: 'g', g: 1, step: 10 }, ms = food ? measures(food) : item.u && item.u !== '100 g' ? [{ id: item.u, one: item.u, many: manyOf(item.u), g: item.ug, step: .5 }, grams] : [grams];
  const cur = ms.find(m => m.one === item.m) || (item.q ? null : ms[0].id !== 'g' && Math.abs(item.g / ms[0].g * 4 % 1) < .02 ? ms[0] : null) || ms.at(-1), q = Math.round(item.g / cur.g * 100) / 100;
  const fine = m => m.id === 'g' || m.id === 'ml', least = fine(cur) ? 1 : cur.step >= 1 ? .5 : cur.step, most = Math.floor(5000 / cur.g);
  const set = (n, m = cur) => { const g = clamp(Math.round(n * m.g * 10) / 10, 1, 5000); onChange(m.id === 'g' ? { g, q: undefined, m: undefined } : { g, q: n, m: m.one }); };
  /* another measure keeps the number, so 3 rotis become 3 large rotis; to and from grams the weight is kept */
  const jump = id => { const m = ms.find(x => x.id === id); set(fine(m) ? Math.round(item.g / m.g) : fine(cur) ? Math.max(m.step, Math.round(item.g / m.g / m.step) * m.step) : q, m); };
  const less = q <= 1 && !fine(cur) ? least : Math.max(least, q - cur.step), more = q < cur.step ? cur.step : Math.min(most, q + cur.step), typed = e => { const n = readAmount(e.currentTarget.value); n > 0 ? set(clamp(n, least / 2, most)) : e.currentTarget.value = amount(q); };
  const Step = (icon, word, to) => html`<button type="button" aria-label=${`${word} ${item.n}`} disabled=${to === q} onClick=${() => set(Math.round(to * 100) / 100)}><${Icon} name=${icon} w="bold" size=${16} /></button>`;
  return html`<div class="portion"><div class="stepper" role="group" aria-label=${`Amount of ${item.n}`}>${Step('minus', 'Less', less)}<input class="num" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" aria-label=${`Amount of ${item.n}, in ${cur.id === 'g' ? 'grams' : cur.many}`} value=${amount(q)} onFocus=${e => e.currentTarget.select()} onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} onChange=${typed} />${Step('plus', 'More', more)}</div>
    <label class="unit-pick"><span class="sr">Measure for ${item.n}</span><select value=${cur.id} onChange=${e => jump(e.currentTarget.value)}>${ms.map(m => html`<option key=${m.id} value=${m.id} selected=${m.id === cur.id}>${m.id === 'g' ? 'grams' : q > 1 && m.id === cur.id ? m.many : m.one}</option>`)}</select><${Icon} name="caret-up-down" w="bold" size=${14} /></label></div>`;
}

export const Empty = ({ icon, title, children }) => html`<div class="empty">${icon && html`<${Icon} name=${icon} size=${44} />`}<h3 class="t-3">${title}</h3>${children}</div>`;
export const Note = ({ warn, icon = warn ? 'warning-circle' : 'info', children }) => html`<div class=${cx('note', warn && 'warn')} role=${warn && 'alert'}><${Icon} name=${icon} size=${20} /><div>${children}</div></div>`;

/* true while a media query matches */
export function useMedia(q) {
  const [on, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]);
  return on;
}
/* width of an element in px, kept up to date: charts draw at real size so text never scales */
export function useWidth(ref, first = 320) {
  const [w, set] = useState(first);
  useLayoutEffect(() => { const el = ref.current, ro = new ResizeObserver(() => el.clientWidth && set(el.clientWidth)); set(el.clientWidth || first); ro.observe(el); return () => ro.disconnect(); }, []);
  return w;
}
