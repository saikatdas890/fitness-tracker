/* Pieces shared by the screens about runs and walks. */
import { html } from './vendor/preact.js';
import { S, runs } from './store.js';
import { Row, Icon } from './ui.js';
import { KIND, far, about, pace, paceOf, spell, clock, titleOf, timeOf } from './move.js';
import { today, dayName, nice, fmt, cx } from './util.js';
import { openRun } from './sheets/index.js';

export const unit = () => S.prof.unit || 'km';
export const lastKind = () => S.prof.kind || runs()[0]?.type || 'run';

/* a route as a small drawing. line: see sketch() in track.js; me: [x, y] of the person on it */
export const Route = ({ line, size = 44, width = 7, class: c, label, me }) => html`<svg class=${cx('route', c)} width=${size} height=${size} viewBox="-10 -10 120 120" aria-hidden=${label ? undefined : 'true'} role=${label && 'img'} aria-label=${label}><path d=${'M' + line} stroke-width=${width} />${me && html`<circle class="me" cx=${me[0]} cy=${me[1]} r="4" />`}</svg>`;

/* a day in few words: "Today", "Yesterday", "Tue, 15 Dec" */
export const shortDay = d => ['Today', 'Yesterday'].includes(dayName(d)) ? dayName(d) : nice(d, { weekday: 'short', day: 'numeric', month: 'short', year: d.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });

/* one run or walk in a list. date: also say which day it was */
export const RunRow = ({ run, date = true }) => html`<${Row} class="move" title=${html`<span class="t-head">${titleOf(run)}</span>`} sub=${`${date ? shortDay(run.d) : timeOf(run.t)}, ${spell(run.s)}`} val=${html`<b>${about(run.m, unit())}</b> <small>${unit()}</small>`} chev
  onClick=${() => openRun({ run })} aria-label=${`${titleOf(run)}, ${shortDay(run.d)}, ${about(run.m, unit())} ${unit()} in ${spell(run.s)}`} pic=${html`<span class="disc">${run.line ? html`<${Route} line=${run.line} size=${34} width=${8} />` : html`<${Icon} name=${KIND[run.type].icon} w="fill" size=${20} />`}</span>`} />`;

/* numbers in a grid: [[value, label]] */
export const Stats = ({ list, class: c }) => html`<dl class=${cx('stats', c)}>${list.filter(Boolean).map(([v, name]) => html`<div key=${name}><dt>${name}</dt><dd class="num">${v}</dd></div>`)}</dl>`;
export const statsOf = r => { const u = unit(); return [[html`${far(r.m, u)}<small> ${u}</small>`, 'Distance'], [clock(r.s), 'Time'], [html`${pace(paceOf(r), u)}<small> /${u}</small>`, 'Pace'], [html`${fmt(r.kcal, 0)}<small> kcal</small>`, 'Active'], r.up > 0 && [html`${fmt(r.up, 0)}<small> m</small>`, 'Climb'], r.hr > 0 && [html`${r.hr}<small> bpm</small>`, 'Heart rate'], r.steps > 0 && [fmt(r.steps, 0), 'Steps']]; };
