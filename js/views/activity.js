/* Activity: how the week goes, a run or a walk to start, heart rate and steps, and what was done before. */
import { html, useState } from '../vendor/preact.js';
import { S, useStore, runs, pulses, restOf, enterDemo, saveProf } from '../store.js';
import { Page, IconBtn, Section, Row, Ring, Icon } from '../ui.js';
import { today, daysBack, nice, fmt, clamp, dayName } from '../util.js';
import { choose } from '../sheet.js';
import { KIND, about, clock, count, spell, weekOf, total, bests, dayOf } from '../move.js';
import { unit, RunRow, shortDay } from '../activity.js';
import { demoData } from '../demo.js';
import { phone } from '../phone.js';
import { Figure, Bars, Spark, dayTicks } from '../charts.js';
import { spanName } from '../insights.js';
import { openRecord, openRun, openEditRun, openHistory, openPulse, openMoveSettings, openRoutes, pickFiles } from '../sheets/index.js';

function Week() {
  const [pick, setPick] = useState(null), u = unit(), now = today(), days = weekOf(now), list = runs(), of = d => list.filter(r => r.d === d), all = total(list.filter(r => r.d >= days[0] && r.d <= days[6])), goal = S.prof.week;
  const words = i => { const l = of(days[i]), t = total(l); return { name: days[i] === now ? 'Today' : nice(days[i], { weekday: 'long', day: 'numeric', month: 'long' }), big: l.length ? about(t.m, u) : null, unit: l.length ? u : days[i] > now ? 'Still to come' : 'Nothing recorded', line: l.length ? `${count(l)}, ${spell(t.s)}` : '' }; };
  const rest = { name: 'This week', big: about(all.m, u), unit: u, line: all.n ? `${count(list.filter(r => r.d >= days[0]))}, ${spell(all.s)}` : 'Nothing recorded yet' }, line = goal ? `${rest.line}. ${about(all.m, u)} of ${about(goal, u)} ${u}` : rest.line;
  return html`<section class="card pad week-card"><div class="top"><${Figure} rest=${rest} read=${pick != null && words(pick)} />
      ${goal > 0 && html`<${Ring} value=${all.m} of=${goal} size=${64} width=${7} good label=${`${Math.round(all.m / goal * 100)} percent of your weekly goal of ${about(goal, u)} ${u}`} />`}</div>
    <${Bars} data=${days.map((d, i) => ({ v: of(d).length ? total(of(d)).m / (u === 'mi' ? 1609.344 : 1000) : null, x: dayTicks(days.map(x => ({ from: x, to: x })))[i], off: d === now && pick == null && false }))} height=${128} least=${1} tick=${v => fmt(v)} label=${`Distance by day this week. ${line}`} pick=${pick} onPick=${setPick} say=${i => { const w = i == null ? { line } : words(i); return [w.name, [w.big, w.unit].filter(Boolean).join(' '), w.line].filter(Boolean).join(', '); }} /></section>`;
}

const Start = () => html`<div class="two starts">${['run', 'walk'].map(k => html`<button key=${k} type="button" class="card" aria-label=${`Start a ${k}`} onClick=${() => openRecord({ kind: k })}><${Icon} name=${KIND[k].icon} w="fill" size=${30} /><span class="t-head">${KIND[k].Name}</span><span class="disc"><${Icon} name="play" w="fill" size=${15} /></span></button>`)}</div>`;

const Near = () => html`<div class="list after"><${Row} glyph="map-trifold" title="Routes near you" sub="Ideas for your next run or walk" lines=${2} chev onClick=${() => openRoutes({})} /></div>`;

function Heart() {
  const last = pulses().at(-1), now = today(), days = daysBack(30).map(restOf).filter(Boolean), rest = restOf(now), shown = last && (dayOf(last[0]) === now || !days.length) ? last[1] : rest || days.at(-1) || last?.[1];
  const when = last && shown === last[1] ? `${last[2] === 'rest' ? 'At rest, ' : last[2] === 'after' ? 'After activity, ' : ''}${dayName(dayOf(last[0])).replace(/^[TY]/, c => last[2] ? c.toLowerCase() : c)}` : 'At rest';
  return html`<button type="button" class="card tile c-heart" onClick=${() => openPulse()}><span class="hd"><${Icon} name="heartbeat" w="fill" size=${17} />Heart rate</span>
    ${shown ? html`<span class="v"><b>${shown}</b> bpm</span>${days.length > 1 ? html`<${Spark} points=${days.slice(-14)} />` : html`<span class="t-sub dim">${when}</span>`}` : html`<span class="t-sub dim">Read it from a fingertip</span><span class="t-sub link">Measure</span>`}</button>`;
}
function Steps() {
  const now = today(), last = daysBack(7).map(d => S.days.get(d)?.steps || 0), most = Math.max(...last, 1); if (!last.some(Boolean)) return null;
  return html`<div class="card tile"><span class="hd"><${Icon} name="footprints" w="fill" size=${17} />Steps</span><span class="v"><b>${fmt(S.days.get(now)?.steps || 0, 0)}</b></span>
    <span class="minis" role="img" aria-label=${`Last seven days: ${last.map(n => fmt(n, 0)).join(', ')}`}>${last.map((n, i) => html`<i key=${i} class=${i === 6 && 'now'} style=${`height:${clamp(n / most * 100, 4, 100)}%`}></i>`)}</span></div>`;
}

/* the iPhone app can record without being asked to each time, which someone has to want first */
function Offer() {
  if (!phone || S.prof.auto != null) return null; const on = async yes => { await saveProf({ auto: yes }); if (yes) phone.ask('auto', { on: true, least: S.prof.least || 10 }); };
  return html`<section class="card pad ask-once"><${Icon} name="sneaker-move" w="fill" size=${30} /><h2 class="t-head">Record by itself?</h2><p class="t-sub dim">Walks and runs from 10 minutes are recorded even when you forget to start them. For that, allow your location “Always”.</p>
    <div class="acts"><button type="button" class="btn small go" onClick=${() => on(true)}>Turn on</button><button type="button" class="btn small" onClick=${() => on(false)}>Not now</button></div></section>`;
}

function Bests() {
  const { fast, longest } = bests(runs()), u = unit(), rows = [longest.run && ['Longest run', `${about(longest.run.m, u)} ${u}`, longest.run], ...fast.map(x => [`Fastest ${x.name}`, clock(x.s), x.run]), longest.walk && ['Longest walk', `${about(longest.walk.m, u)} ${u}`, longest.walk]].filter(Boolean);
  return rows.length ? html`<${Section} title="Bests"><div class="list">${rows.map(([name, val, run]) => html`<${Row} key=${name} title=${name} sub=${shortDay(run.d)} val=${html`<b>${val}</b>`} chev onClick=${() => openRun({ run })} />`)}</div></${Section}>` : null;
}

const more = async () => { const c = await choose({ title: 'Activity', options: [{ label: 'Add by hand', value: 'add' }, { label: 'Import files', value: 'files' }, { label: 'Settings for recording', value: 'set' }] }); ({ add: () => openEditRun({}), files: pickFiles, set: () => openMoveSettings() })[c]?.(); };

export function Activity() {
  useStore();
  const list = runs(), days = weekOf(today()), sub = spanName(days[0], days[6]), end = html`<${IconBtn} icon="dots-three" size=${22} label="More" onClick=${more} />`, tiles = html`<div class="two tiles"><${Heart} /><${Steps} /></div>`;
  if (!list.length) return html`<${Page} title="Activity" sub=${sub} end=${end}><${Start} /><${Near} /><${Offer} />${tiles}
    <div class="card empty first-run"><svg width="150" height="84" viewBox="0 0 150 84" aria-hidden="true"><path d="M8 70c22 6 26-30 44-28s14 26 34 20 8-46 30-50 26 20 26 34" /><circle cx="8" cy="70" r="5" /><circle cx="142" cy="46" r="5" /></svg>
      <h2 class="t-3">Nothing recorded yet</h2><p class="dim">Start a run or a walk, and its route, pace and calories show up here. You can also bring in files from Strava, Garmin and others.</p>
      <button type="button" class="btn" onClick=${pickFiles}>Import files</button><button type="button" class="text-btn" onClick=${() => enterDemo(demoData(91))}>See an example</button></div></${Page}>`;
  return html`<${Page} title="Activity" sub=${sub} end=${end}><div class="cols"><div><${Week} /><${Start} /><${Near} /><${Offer} />${tiles}</div><div>
      <${Section} title="Recent" end=${list.length > 6 && html`<button type="button" class="text-btn" onClick=${() => openHistory()}>Show all</button>`}><div class="list photos">${list.slice(0, 6).map(r => html`<${RunRow} key=${r.id} run=${r} />`)}</div></${Section}>
      <${Bests} /></div></div></${Page}>`;
}
