/* Charts, drawn as SVG at real pixel size so lines stay sharp and text never scales. One accent colour; the numbers are always available as text too.

     <${Figure} rest=${{ name: 'Calories', big: '1,626', unit: 'kcal a day', line: '374 under target' }} read=${pick != null && words(pick)} />
     <${Bars} data=${[{ v: 1626, x: 'Mon' }, { v: null, x: 'Tue' }]} target=${2000} label="Calories by day" pick=${pick} onPick=${setPick} say=${i => '...'} />

   Touch and drag along a chart, hover, or use the arrow keys to read one mark at a time: onPick gets its number, or null when it is let go.
   Show that mark's words in the Figure above. say(i) gives them to screen readers, and the summary when i is null. */
import { html, useEffect, useRef, useState } from './vendor/preact.js';
import { useWidth, Row, Meter } from './ui.js';
import { clamp, cx, day, fmt, nice } from './util.js';

const RIGHT = 44, BELOW = 21;   // room for values and days, the same in every chart so that days line up from card to card

/* a small line with no axes */
export function Spark({ points, height = 30 }) {
  const ref = useRef(), w = useWidth(ref, 130), lo = Math.min(...points), hi = Math.max(...points), y = v => hi === lo ? height / 2 : 3 + (height - 6) * (1 - (v - lo) / (hi - lo)), x = i => 3 + (w - 8) * i / (points.length - 1);
  return html`<span ref=${ref} style="display:block;width:100%"><svg class="chart" width=${w} height=${height} aria-hidden="true"><path class="line" d=${points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join('')} /><circle class="mark" cx=${x(points.length - 1)} cy=${y(points.at(-1))} r="3.5" /></svg></span>`;
}

/* ---------- words above a chart ---------- */
/* rest: the summary. read: the day being read, which takes its place without moving anything. Both { name, big, unit, line } */
export const Figure = ({ rest, read }) => html`<div class="fig"><div class=${read ? 'away' : ''}><h2>${rest.name}</h2><${Value} ...${rest} /></div>${read && html`<div class="now" aria-hidden="true"><div class="h">${read.name}</div><${Value} ...${read} /></div>`}</div>`;
const Value = ({ big, unit, line }) => html`<p class="v">${big != null && html`<b>${big}</b> `}${unit}</p>${line && html`<p class="t-sub">${line}</p>`}`;

/* ---------- reading one mark ---------- */
/* near(x): which mark is closest to a position in px.
   A finger waits a moment before it reads, so scrolling the page across a chart doesn't make the words flicker. The browser takes vertical
   drags for itself (touch-action: pan-y) and cancels ours. After a quick tap the words stay long enough to be read. */
function useReading({ n, near, pick, onPick }) {
  const s = useRef({}).current, stop = () => { clearTimeout(s.wait); clearTimeout(s.leave); };
  useEffect(() => stop, []);
  const show = (el, x) => { stop(); onPick(near(x - el.getBoundingClientRect().left)); }, hide = () => { stop(); s.finger = null; onPick(null); };
  return {
    onPointerDown(e) { if (e.pointerType !== 'touch' || !e.isPrimary) return; stop(); const el = e.currentTarget, f = s.finger = { x: e.clientX, from: e.clientX, on: false }; s.wait = setTimeout(() => { f.on = true; show(el, f.x); }, 110); },
    onPointerMove(e) {
      if (e.pointerType !== 'touch') return show(e.currentTarget, e.clientX);
      const f = s.finger; if (!f || !e.isPrimary) return; f.x = e.clientX; if (Math.abs(f.x - f.from) > 6) f.on = true; if (f.on) show(e.currentTarget, f.x);
    },
    onPointerUp(e) { const f = s.finger; if (!f) return; if (f.on) return hide(); show(e.currentTarget, f.x); s.finger = null; s.leave = setTimeout(() => onPick(null), 2400); },
    onPointerCancel: hide,
    onPointerLeave(e) { if (e.pointerType !== 'touch') hide(); },
    onBlur: hide,
    onKeyDown(e) {
      if (e.key === 'Escape' && pick != null) { e.preventDefault(); e.stopPropagation(); return hide(); }   // the sheet around it stays open
      const to = { ArrowLeft: pick == null ? n - 1 : pick - 1, ArrowRight: pick == null ? 0 : pick + 1, Home: 0, End: n - 1 }[e.key];
      if (to == null || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); stop(); onPick(clamp(to, 0, n - 1));
    }
  };
}
/* the box a chart sits in. For assistive technology it is a slider: its value is the day being read */
const Plot = ({ box, n, near, pick, onPick, label, say, children }) => html`<div class="plot" ref=${box} tabindex="0" role="slider" aria-label=${label} aria-valuemin="1" aria-valuemax=${n} aria-valuenow=${(pick ?? n - 1) + 1} aria-valuetext=${say(pick)} ...${useReading({ n, near, pick, onPick })}>${children}</div>`;

/* ---------- axes ---------- */
/* the round values between lo and hi: two or three, or four where the next larger step would leave only one */
export function rounds(lo, hi) {
  const p = 10 ** (Math.floor(Math.log10(hi - lo)) - 1), sets = [1, 2, 5, 10, 20, 50, 100].map(m => {
    const s = m * p, a = Math.ceil(lo / s - 1e-9), b = Math.floor(hi / s + 1e-9); return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => Number(((a + i) * s).toFixed(6)));
  }), i = sets.findIndex(x => x.length < 4);
  return sets[i].length < 2 && sets[i - 1]?.length === 4 ? sets[i - 1] : sets[i];
}
/* labels under a row of days or weeks ({ from, to }): weekdays for a week, a date every seven days for a month, months beyond that. Returns [text or ''] */
export function dayTicks(list) {
  const n = list.length, month = d => nice(d, { month: 'short' });
  if (n <= 10 && list[0].from === list[0].to) return list.map(b => nice(b.from, { weekday: 'short' }));
  if (n > 45 || list.at(-1).from !== list.at(-1).to) return list.map(b => day(b.from).getDate() === 1 || b.from.slice(0, 7) !== b.to.slice(0, 7) ? month(b.to) : '');
  let was = ''; return list.map((b, i) => { if ((n - 1 - i) % 7) return ''; const m = month(b.from), t = m === was ? '' : ' ' + m; was = m; return day(b.from).getDate() + t; });
}
/* a line, a value on the right, and days below; labels stay inside the plot */
const across = (y, w) => ({ x1: 0, x2: w, y1: Math.round(y) + .5, y2: Math.round(y) + .5 });
const Lines = ({ at, y, w, tick, goal }) => html`${at.filter(v => goal == null || Math.abs(y(v) - y(goal)) > 13).map(v => html`<g key=${v}><line class="grid" ...${across(y(v), w)} /><text x=${w + 7} y=${Math.round(y(v)) + 4}>${tick(v)}</text></g>`)}`;
const Goal = ({ goal, y, w, name }) => html`<line class="goal" ...${across(y(goal), w)} /><text x=${w + 7} y=${Math.round(y(goal)) + 4}>${name}</text>`;
const Days = ({ texts, x, w, h }) => texts.map((t, i) => { const half = t.length * 3; return t && html`<text key=${i} x=${clamp(x(i), half, w - half)} y=${h - 4} text-anchor="middle">${t}</text>`; });

/* ---------- bars ---------- */
/* data: [{ v: number or null for a gap, x: text below or '', off: paler, over: in the warning colour }]; least: what the scale reaches at least, so that a tiny value looks tiny */
export function Bars({ data, least = 0, target, goalName = 'Target', height = 176, tick = v => fmt(v, 0), label, say, pick = null, onPick }) {
  const box = useRef(), w = Math.max(40, useWidth(box) - RIGHT), n = data.length, slot = w / n, bw = Math.min(26, slot * (n > 10 ? .7 : .6)), floor = height - BELOW;
  const top = Math.max(least, target || 0, ...data.map(b => b.v || 0)) * 1.03 || 1, y = v => floor - (floor - 6) * v / top, x = i => slot * (i + .5);
  return html`<${Plot} box=${box} n=${n} near=${px => clamp(Math.floor(px / slot), 0, n - 1)} pick=${pick} onPick=${onPick} label=${label} say=${say}><svg class="chart" width=${w + RIGHT} height=${height} aria-hidden="true">
    <${Lines} at=${rounds(0, top)} y=${y} w=${w} tick=${tick} goal=${target} />
    ${data.map((b, i) => b.v > 0 && html`<path key=${i} class=${cx('mark', b.over && 'over', (pick == null ? b.off : i !== pick) && 'off')} d=${column(x(i) - bw / 2, y(b.v), bw, floor)} />`)}
    ${target && html`<${Goal} goal=${target} y=${y} w=${w} name=${goalName} />`}<${Days} texts=${data.map(b => b.x || '')} x=${x} w=${w} h=${height} /></svg></${Plot}>`;
}
/* A card with a summary above bars; reading a bar swaps the summary for that bar's words.
   list: from bars() in insights.js; words(bar): { name, big, unit, line }; over: values above it are in the warning colour; hue: what is measured, for its colour */
export function BarCard({ rest, list, words, least, target, goalName, over = Infinity, tick, label, hue }) {
  const [pick, setPick] = useState(null), ticks = dayTicks(list), say = i => { const w = i == null ? { line: rest.line } : words(list[i]); return [w.name, [w.big, w.unit].filter(Boolean).join(' '), w.line].filter(Boolean).join(', '); };
  return html`<section class=${cx('card pad', hue && 'c-' + hue)}><${Figure} rest=${rest} read=${pick != null && words(list[pick])} />
    <${Bars} data=${list.map((b, i) => ({ v: b.v, x: ticks[i], off: b.off, over: b.v > over }))} least=${least} target=${target} goalName=${goalName} tick=${tick} label=${label} pick=${pick} onPick=${setPick} say=${say} /></section>`;
}
/* a bar with rounded top corners, standing on the floor. Never thinner than a hairline, so a small value still shows */
function column(x, y, w, floor) {
  const top = Math.min(y, floor - 1.5), r = Math.min(4, w / 2, floor - top), n = v => v.toFixed(2);
  return `M${n(x)} ${floor}V${n(top + r)}q0 ${n(-r)} ${n(r)} ${n(-r)}H${n(x + w - r)}q${n(r)} 0 ${n(r)} ${n(r)}V${floor}z`;
}

/* ---------- a line through measurements ---------- */
/* the values a line chart shows. least: the smallest range, so that a level line doesn't look like a mountain */
const middle = (vs, least = 2) => { const lo = Math.min(...vs), hi = Math.max(...vs); return { mid: (lo + hi) / 2, half: Math.max(hi - lo, least) * .56 }; };
/* a goal much further off than that would flatten the line, so it is left to the words above */
export const inReach = (goal, vs) => { const { mid, half } = middle(vs); return Math.abs(goal - mid) < half * 4; };

/* points: [[day number from 0, value]], trend: the same, smoothed; span: days across; ticks: [text or ''] for each of those days */
export function Line({ points, trend, span, ticks = [], goal, least, height = 146, tick = v => fmt(v, 1), label, say, pick = null, onPick }) {
  const box = useRef(), w = Math.max(40, useWidth(box) - RIGHT), slot = w / span, floor = height - BELOW, x = d => slot * (d + .5), all = [...points, ...trend].map(p => p[1]), { mid, half } = middle(all, least);
  if (goal != null && !inReach(goal, all)) goal = null;
  const lo = Math.min(mid - half, (goal ?? mid) - half * .2), hi = Math.max(mid + half, (goal ?? mid) + half * .2), y = v => 8 + (floor - 14) * (1 - (v - lo) / (hi - lo));
  const near = px => points.reduce((a, p, i) => Math.abs(x(p[0]) - px) < Math.abs(x(points[a][0]) - px) ? i : a, 0), on = pick != null && points[pick], last = points.length - 1, r = points.length > 40 ? 2 : 3;
  return html`<${Plot} box=${box} n=${points.length} near=${near} pick=${pick} onPick=${onPick} label=${label} say=${say}><svg class="chart" width=${w + RIGHT} height=${height} aria-hidden="true">
    <${Lines} at=${rounds(lo, hi)} y=${y} w=${w} tick=${tick} goal=${goal} />${goal != null && html`<${Goal} goal=${goal} y=${y} w=${w} name="Goal" />`}
    ${on && html`<line class="rule" x1=${x(on[0])} x2=${x(on[0])} y1="0" y2=${floor} />`}
    ${points.map((p, i) => html`<circle key=${p[0]} class=${cx('dot', i === last && 'last')} cx=${x(p[0])} cy=${y(p[1])} r=${i === last ? 3.5 : r} />`)}
    <path class="line" d=${trend.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('')} />${on && html`<circle class="end" cx=${x(on[0])} cy=${y(on[1])} r="6" />`}<${Days} texts=${ticks} x=${x} w=${w} h=${height} /></svg></${Plot}>`;
}
/* ---------- a dense line: pace, height or heart rate along a run ---------- */
/* points: [[metres, value]] in order; end: metres across; flip: small values on top, as with pace; ticks: [[metres, text]]; mid: a dashed line, such as the average.
   A few wild values are cut at the edge, so they don't flatten the rest */
export function Trace({ points, end, flip, ticks = [], mid, midName = 'Average', least = 1, height = 132, tick = v => fmt(v, 0), label, say, pick = null, onPick }) {
  const box = useRef(), w = Math.max(40, useWidth(box) - RIGHT), floor = height - BELOW, vs = points.map(p => p[1]).sort((a, b) => a - b), at = q => vs[Math.round(q * (vs.length - 1))];
  const span = Math.max(least, at(.98) - at(.02)), lo = Math.min(at(.02), mid ?? Infinity) - span * .08, hi = Math.max(at(.98), mid ?? -Infinity, at(.02) + span) + span * .08;
  const x = m => w * m / end, y = v => { const k = clamp((v - lo) / (hi - lo), 0, 1); return 4 + (floor - 8) * (flip ? k : 1 - k); }, near = px => points.reduce((a, p, i) => Math.abs(x(p[0]) - px) < Math.abs(x(points[a][0]) - px) ? i : a, 0), on = pick != null && points[pick];
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('');
  return html`<${Plot} box=${box} n=${points.length} near=${near} pick=${pick} onPick=${onPick} label=${label} say=${say}><svg class="chart trace" width=${w + RIGHT} height=${height} aria-hidden="true">
    <${Lines} at=${rounds(lo, hi)} y=${y} w=${w} tick=${tick} goal=${mid} />
    <path class="area" d=${`${line}L${x(points.at(-1)[0]).toFixed(1)} ${floor}L${x(points[0][0]).toFixed(1)} ${floor}z`} /><path class="line" d=${line} />
    ${mid != null && html`<${Goal} goal=${mid} y=${y} w=${w} name=${midName} />`}
    ${on && html`<line class="rule" x1=${x(on[0])} x2=${x(on[0])} y1="0" y2=${floor} /><circle class="end" cx=${x(on[0])} cy=${y(on[1])} r="6" />`}
    ${ticks.map(([m, t]) => html`<text key=${m} x=${clamp(x(m), t.length * 3, w - t.length * 3)} y=${height - 4} text-anchor="middle">${t}</text>`)}</svg></${Plot}>`;
}

/* ---------- a list row with a bar ---------- */
/* cap: the target is a limit, so passing it is shown in the warning colour */
export const MeterRow = ({ name, value, of, cap, onClick }) => html`<${Row} class="mrow" title=${name} chev=${!!onClick} onClick=${onClick}><${Meter} value=${value} of=${of} cap=${cap} /><span class=${cx('val num', cap && value > of * 1.0001 && 'warn-text')}>${fmt(value / of * 100, 0)}%</span></${Row}>`;
