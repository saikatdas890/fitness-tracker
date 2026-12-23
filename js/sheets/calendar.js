/* A month at a time, like the iPhone's Calendar. A day with a run or a walk stands on a circle, one with meals has a dot. Swipe or use the arrows; tapping a day opens it on Today. */
import { html, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact.js';
import { S, useStore, daySum, loggedDays, runs, dayRuns, moved as burned, burns, goals, goTo } from '../store.js';
import { count } from '../move.js';
import { Icon } from '../ui.js';
import { Sheet, Done } from '../sheet.js';
import { today, shift, day, iso, nice, fmt, clamp, calm, cx } from '../util.js';

const FIRST = 0;   // weeks start on Sunday: that is what the en-IN locale says, and what an iPhone set to India shows
const LETTERS = Array.from({ length: 7 }, (_, i) => nice(iso(new Date(2023, 0, 1 + FIRST + i)), { weekday: 'narrow' }));   // 1 January 2023 was a Sunday

/* months are counted from year 0, so "one month back" is always n - 1 */
const monthOf = d => { const [y, m] = d.split('-').map(Number); return y * 12 + m - 1; };
const startOf = n => iso(new Date(Math.floor(n / 12), n % 12, 1));
const lengthOf = n => new Date(Math.floor(n / 12), n % 12 + 1, 0).getDate();

function Month({ n, stop, goal, onPick }) {
  const start = startOf(n), blanks = (day(start).getDay() - FIRST + 7) % 7;
  return html`<ol>${Array.from({ length: lengthOf(n) }, (_, i) => {
    const d = shift(start, i), kcal = daySum(d)[0], late = d > today(), ran = dayRuns(d), most = goal + (burns() ? burned(d) : 0);
    return html`<li key=${d} style=${i ? undefined : `grid-column-start:${blanks + 1}`}><button type="button" data-d=${d} class=${cx(d === today() && 'now', ran.length > 0 && 'ran')} disabled=${late} tabindex=${d === stop ? 0 : -1} aria-current=${d === today() ? 'date' : undefined} aria-pressed=${late ? undefined : d === S.date}
      aria-label=${`${nice(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${kcal ? fmt(kcal, 0) + ' kcal' : 'no meals'}${ran.length ? ', ' + count(ran) : ''}`} onClick=${() => onPick(d)}><b>${i + 1}</b>${kcal > 0 && html`<i class=${kcal > most * 1.1 && 'over'}></i>`}</button></li>`;
  })}</ol>`;
}

/* how far each key moves; Page Up and Page Down go by month */
const STEP = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
function moved(d, key) {
  if (STEP[key]) return shift(d, STEP[key]);
  if (key !== 'PageUp' && key !== 'PageDown') return null;
  const n = monthOf(d) + (key === 'PageUp' ? -1 : 1); return shift(startOf(n), Math.min(day(d).getDate(), lengthOf(n)) - 1);
}

export function CalendarSheet({ close }) {
  useStore();
  const last = monthOf(today()), first = clamp(monthOf([loggedDays()[0], runs().at(-1)?.d, S.date].filter(Boolean).sort()[0]), last - 119, last - 11);   // a year at least, ten at most
  const [page, setPage] = useState(Math.max(first, monthOf(S.date))), [cursor, setCursor] = useState(''), box = useRef(), aim = useRef(page), settle = useRef();
  const pages = Array.from({ length: last - first + 1 }, (_, i) => first + i), goal = goals().kcal;
  /* the day that Tab reaches, and arrow keys start from */
  const stop = [cursor, S.date, today()].find(d => d && monthOf(d) === page) || startOf(page);

  const show = (n, smooth) => { aim.current = clamp(n, first, last); box.current.scrollTo({ left: (aim.current - first) * box.current.clientWidth, behavior: smooth && !calm() ? 'smooth' : 'instant' }); };
  useLayoutEffect(() => { show(page); const ro = new ResizeObserver(() => show(aim.current)); ro.observe(box.current); return () => ro.disconnect(); }, []);
  const scrolled = () => {
    const n = clamp(first + Math.round(box.current.scrollLeft / box.current.clientWidth), first, last); if (n !== page) setPage(n);
    clearTimeout(settle.current); settle.current = setTimeout(() => { aim.current = n; }, 150);   // a swipe has come to rest, so the arrows go on from here
  };
  useEffect(() => { if (cursor) box.current.querySelector(`[data-d="${cursor}"]`)?.focus({ preventScroll: true }); }, [cursor]);
  const keys = e => {
    const d = moved(e.target.dataset?.d || stop, e.key); if (!d) return; e.preventDefault();
    if (d > today() || monthOf(d) < first) return;
    if (monthOf(d) !== page) { setPage(monthOf(d)); show(monthOf(d)); } setCursor(d);
  };
  const pick = d => { goTo(d); if (S.tab !== 'today') location.hash = 'today'; close(); };

  return html`<${Sheet} title="Calendar" auto left=${html`<button type="button" class="text-btn" onClick=${() => pick(today())}>Today</button>`} right=${html`<${Done} />`}>
    <div class="card cal">
      <div class="cal-h"><h3 class="t-3" aria-live="polite">${nice(startOf(page), { month: 'long', year: 'numeric' })}</h3>
        <button type="button" aria-label="Earlier month" disabled=${page === first} onClick=${() => show(aim.current - 1, true)}><${Icon} name="caret-left" w="bold" size=${20} /></button>
        <button type="button" aria-label="Later month" disabled=${page === last} onClick=${() => show(aim.current + 1, true)}><${Icon} name="caret-right" w="bold" size=${20} /></button></div>
      <div class="cal-w" aria-hidden="true">${LETTERS.map((l, i) => html`<span key=${i}>${l}</span>`)}</div>
      <div class="cal-p" ref=${box} onScroll=${scrolled} onKeyDown=${keys}>${pages.map(n => html`<section key=${n} inert=${n !== page}>${Math.abs(n - page) < 2 && html`<${Month} n=${n} stop=${stop} goal=${goal} onPick=${pick} />`}</section>`)}</div>
      ${runs().length > 0 && html`<p class="cal-key" aria-hidden="true"><span><b></b>Run or walk</span><span><i></i>Meals logged</span></p>`}
    </div>
  </${Sheet}>`;
}
