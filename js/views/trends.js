/* Trends: how a week, a month or three months went. One quiet chart to a card, with the answer in words above it. */
import { html, useState } from '../vendor/preact.js';
import { S, useStore, dayMeals, daySum, dayRuns, runs, hasMeals, loggedDays, goals, water, weights, restOf, enterDemo } from '../store.js';
import { Page, Macros, Seg, Section, Row } from '../ui.js';
import { today, daysBack, gapDays, fmt, cap } from '../util.js';
import { SLOTS } from '../nutrition.js';
import { topSources } from '../ideas.js';
import { demoData } from '../demo.js';
import { count, about, spell, total } from '../move.js';
import { unit } from '../activity.js';
import { openAdd, openWeight, openNutrient, openNutrients } from '../sheets/index.js';
import { Figure, BarCard, Line, dayTicks, inReach } from '../charts.js';
import { counted, mean, average, bars, barName, weeks, smooth, spanName, dated, against, onDays, weightChange, byMeal, percents, insights } from '../insights.js';

const SPANS = [[7, 'Week'], [30, 'Month'], [91, '3 months']];
let span = 7;   // stays as chosen while the app is open

/* one value a day as bars, with its average in words. valueOf(d): the amount, or null when nothing was logged; unit: [one, many] */
function Daily({ name, ds, valueOf, target, places, unit, over, hue }) {
  const now = today(), a = average(ds, valueOf, now), list = bars(ds, valueOf, now), weekly = list[0].from !== list[0].to, num = v => fmt(v, places), units = v => unit[num(v) === '1' ? 0 : 1];
  const words = b => b.v == null ? { name: barName(b, now), unit: 'Nothing logged' }
    : { name: barName(b, now), big: num(b.v), unit: units(b.v) + (weekly ? ' a day' : ''), line: b.off ? 'So far, and not in the average yet' : against(b.v, target, places) + (weekly ? `, ${onDays(b.n)}` : '') };
  return html`<${BarCard} rest=${{ name, big: num(a.v), unit: units(a.v) + (a.soFar ? ' today' : ' a day'), line: `${against(a.v, target, places)}${a.soFar ? ' so far' : `, ${onDays(a.n)}`}` }}
    list=${a.soFar ? list.map(b => ({ ...b, off: false })) : list} words=${words} target=${target} over=${over} hue=${hue} label=${`${name} by ${weekly ? 'week' : 'day'}. Average ${num(a.v)} ${units(a.v)} a day, target ${num(target)}`} />`;
}
const kcalOf = d => hasMeals(d) ? daySum(d)[0] : null;

function Weight({ ds }) {
  const [pick, setPick] = useState(null), all = weights(), change = weightChange(all, ds[0], ds.at(-1)), points = all.filter(w => w[0] >= ds[0] && w[0] <= ds.at(-1)).map(([d, kg]) => [gapDays(ds[0], d), kg]);
  if (!change) return html`<button type="button" class="card pad ask" onClick=${() => openWeight({ d: today() })}><span class="h">Weight</span><span class="t-sub dim">See how it moves over time</span><span class="link">Log weight</span></button>`;
  const n = ds.length, trend = smooth(points, n > 45 ? 5 : n > 10 ? 3 : 1.2), goal = S.prof.goalWt, read = i => ({ name: barName({ from: ds[points[i][0]], to: ds[points[i][0]] }, today()), big: fmt(points[i][1], 1), unit: 'kg' });
  const line = change.line + (goal && !(points.length > 1 && inReach(goal, points.map(p => p[1]))) ? `, goal ${fmt(goal, 1)} kg` : '');   // in words when the chart can't show it
  return html`<section class="card pad c-weight"><${Figure} rest=${{ name: 'Weight', big: fmt(change.kg, 1), unit: 'kg', line }} read=${pick != null && read(pick)} />
    ${points.length > 1 && html`<${Line} points=${points} trend=${trend} span=${n} ticks=${dayTicks(ds.map(d => ({ from: d, to: d })))} goal=${goal} pick=${pick} onPick=${setPick} say=${i => i == null ? line : `${read(i).name}, ${read(i).big} kg`} label=${`Weight. ${fmt(change.kg, 1)} kg, ${line}`} />`}</section>`;
}

/* Distance is added up and not averaged: by day, or by week over three months */
function Moves({ ds }) {
  const u = unit(), now = today(), per = u === 'mi' ? 1609.344 : 1000, all = ds.flatMap(dayRuns), t = total(all); if (!all.length) return null;
  const list = (ds.length > 45 ? weeks(ds) : ds.map(d => [d])).map(w => { const l = w.flatMap(dayRuns); return { from: w[0], to: w.at(-1), l, v: l.length ? total(l).m / per : null }; });
  const words = b => b.v == null ? { name: barName(b, now), unit: 'Nothing recorded' } : { name: barName(b, now), big: about(b.v * per, u), unit: u, line: `${count(b.l)}, ${spell(total(b.l).s)}` };
  return html`<${BarCard} hue="move" rest=${{ name: 'Distance', big: about(t.m, u), unit: u, line: `${count(all)}, ${spell(t.s)}` }} list=${list} words=${words} least=${1} tick=${v => fmt(v)} label=${`Distance by ${ds.length > 45 ? 'week' : 'day'}. ${about(t.m, u)} ${u} in all`} />`;
}
function Steps({ ds }) {
  const of = d => S.days.get(d)?.steps || null, now = today(), a = average(ds, of, now); if (a.v == null) return null;
  const words = b => b.v == null ? { name: barName(b, now), unit: 'Nothing counted' } : { name: barName(b, now), big: fmt(b.v, 0), unit: b.from === b.to ? 'steps' : 'steps a day', line: b.off ? 'So far, and not in the average yet' : '' };
  return html`<${BarCard} hue="move" rest=${{ name: 'Steps', big: fmt(a.v, 0), unit: a.soFar ? 'today' : 'a day', line: a.soFar ? 'So far' : `Average of ${a.n === 1 ? '1 day' : `${a.n} days`}` }} list=${bars(ds, of, now)} words=${words} label=${`Steps by day. ${fmt(a.v, 0)} a day`} />`;
}
function Rest({ ds }) {
  const [pick, setPick] = useState(null), now = today(), points = ds.map((d, i) => [i, restOf(d)]).filter(p => p[1]); if (!points.length) return null;
  const n = ds.length, last = points.at(-1), vs = points.map(p => p[1]), read = i => ({ name: barName({ from: ds[points[i][0]], to: ds[points[i][0]] }, now), big: points[i][1], unit: 'bpm' }), line = points.length > 1 ? `Between ${Math.min(...vs)} and ${Math.max(...vs)}` : dated(ds[last[0]], now);
  return html`<section class="card pad c-heart"><${Figure} rest=${{ name: 'Heart rate at rest', big: last[1], unit: 'bpm', line }} read=${pick != null && read(pick)} />
    ${points.length > 1 && html`<${Line} points=${points} trend=${smooth(points, n > 45 ? 5 : n > 10 ? 3 : 1.2)} span=${n} least=${8} tick=${v => fmt(v, 0)} ticks=${dayTicks(ds.map(d => ({ from: d, to: d })))} pick=${pick} onPick=${setPick} say=${i => i == null ? line : `${read(i).name}, ${read(i).big} beats a minute`} label=${`Heart rate at rest. ${last[1]} beats a minute, ${line}`} />`}</section>`;
}

function Sources({ use }) {
  const items = use.flatMap(x => x.meals.flatMap(m => m.items)), sum = mean(use)[0], share = percents(byMeal(use).map(m => m[1])), top = topSources(items, 'kcal', use.length, 5);
  return html`<${Section} title="Where calories come from"><div class="stack">${share.filter(Boolean).length > 1 && html`<div class="card pad totals">${SLOTS.map((s, i) => html`<div key=${s}><b class="num">${share[i]}%</b><span class="t-foot dim">${s}</span></div>`)}</div>`}
    <div class="list">${top.map(([n, v]) => html`<${Row} key=${n} class="source" title=${cap(n)}><span class="len"><i style=${`width:${v / top[0][1] * 100}%`}></i></span><span class="val num">${fmt(v / sum * 100, 0)}%</span></${Row}>`)}</div></div></${Section}>`;
}

/* nothing logged at all: a quiet picture of what will be here */
function Start() {
  return html`<div class="card start"><svg width="180" height="96" aria-hidden="true">${[52, 68, 60, 78, 46, 72, 64].map((h, i) => html`<path key=${i} d=${`M${i * 26 + 4} 96v${4 - h}q0-4 4-4h8q4 0 4 4v${h - 4}z`} />`)}<line x1="0" x2="180" y1="8" y2="8" /></svg>
    <h2 class="t-3">Nothing logged yet</h2><p class="dim">Calories, distance, weight and heart rate show up here by week and month.</p>
    <button type="button" class="btn go" onClick=${() => openAdd({ d: today() })}>Add a meal</button><button type="button" class="text-btn" onClick=${() => enterDemo(demoData(91))}>See an example</button></div>`;
}

export function Trends() {
  useStore();
  const [n, setN] = useState(span), now = today(), ds = daysBack(n), t = goals(), days = ds.filter(hasMeals).map(d => ({ d, sum: daySum(d), meals: dayMeals(d) })), use = counted(days, now), avg = mean(use);
  const drank = d => water(d) / (S.prof.glass || 250) || null, last = loggedDays().at(-1);
  if (!last && !weights().length && !S.days.size && !runs().length) return html`<${Page} title="Trends"><${Start} /></${Page}>`;
  const said = insights(use.filter(x => x.d !== now), t);
  const moves = html`<${Moves} ds=${ds} /><${Rest} ds=${ds} /><${Steps} ds=${ds} />`;
  return html`<${Page} title="Trends" sub=${spanName(ds[0], now)}>
    <div class="period"><${Seg} label="Period" value=${n} options=${SPANS} onChange=${v => setN(span = v)} /></div>
    ${said.length > 0 && html`<p class="said">${said.join(' ')}</p>`}
    <div class="cols" key=${n}><div class="stack">
      ${avg ? html`<${Daily} name="Calories" ds=${ds} valueOf=${kcalOf} target=${t.kcal} places=${0} unit=${['kcal', 'kcal']} over=${t.kcal * 1.1} />
        <section class="card kcal" aria-label="A day's protein, carbs and fat on average"><${Macros} sum=${avg} t=${t} onPick=${k => openNutrient({ k, days: use.map(x => x.d) })} /></section>`
      : html`<section class="card pad"><${Figure} rest=${{ name: 'Calories', unit: 'Nothing logged', line: last ? `The last meal was on ${dated(last, now)}` : 'Add a meal to see calories here' }} /></section>`}
      ${moves}<${Weight} ds=${ds} />
      ${ds.some(drank) && html`<${Daily} name="Water" ds=${ds} valueOf=${drank} target=${t.water / (S.prof.glass || 250)} unit=${['glass', 'glasses']} hue="water" />`}</div>
    ${avg && html`<div><${Sources} use=${use} /><div class="list after"><${Row} title="Vitamins and minerals" chev onClick=${() => openNutrients({ by: 'week' })} /></div></div>`}</div>
  </${Page}>`;
}
