/* One run or walk: its route, numbers, splits and charts. And the form to add one by hand or change it. */
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { S, useStore, runs, saveRun, removeRun, trackOf, lastWeight } from '../store.js';
import { Section, Row, Seg, TextRow, Icon } from '../ui.js';
import { Sheet, Done, choose } from '../sheet.js';
import { toast } from '../notify.js';
import { today, nice, fmt, cx, clamp } from '../util.js';
import { unpack, energy, UNITS, thin, onSketch } from '../track.js';
import { KIND, far, pace, paceOf, spell, clock, titleOf, timeOf, heldBy, maxHr, zones, ZONES, along, splitsOf } from '../move.js';
import { unit, shortDay, Stats, statsOf, Route } from '../activity.js';
import { Figure, Trace } from '../charts.js';
import { DateRow } from './parts.js';
import { RangeRow } from './settings.js';
import { giveFile } from '../give.js';
import { openEditRun, openMap, openPulse } from './index.js';

/* ---------- the map ---------- */
const isDark = () => getComputedStyle(document.documentElement).colorScheme === 'dark' || (S.prof.theme !== 'light' && document.documentElement.dataset.look !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
const By = () => html`<p class="map-by">© <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></p>`;
/* The drawing shows at once, and also when there is no connection. The map comes over it once it is there. me: where the person is, [lat, lng] */
export function MapBox({ run, rows, still, me, off }) {
  const box = useRef(), view = useRef(), [there, setThere] = useState(false), at = useMemo(() => me && rows?.length ? onSketch(rows) : null, [rows, !me]);
  useEffect(() => {
    if (S.prof.map === 0 || !rows?.length) return; let gone = false;
    import('../map.js').then(m => m.drawMap(box.current, { rows, dark: isDark(), still })).then(v => { if (gone) return v.remove(); view.current = v; setThere(true); }).catch(e => console.warn('No map:', e.message)); return () => { gone = true; view.current?.remove(); view.current = null; };
  }, [rows]);
  useEffect(() => { if (there && me) view.current?.me(me, off); }, [there, me?.[0], me?.[1]]);
  return html`<div class=${cx('map-box', still && 'still', there && 'there')}><${Route} line=${run.line} size=${100} width=${2.6} label=${still ? undefined : 'The route'} me=${at && at([0, ...me]).map(v => clamp(v, -8, 108))} /><div class="map-view" ref=${box}></div>${there && html`<${By} />`}</div>`;
}
export function MapSheet({ run, rows }) { return html`<${Sheet} class="map-sheet" title=${titleOf(run)} left=${null} right=${html`<${Done} />`}><${MapBox} run=${run} rows=${rows} /></${Sheet}>`; }

/* ---------- parts ---------- */
function Splits({ list, u }) {
  const whole = list.filter(x => x[0] > UNITS[u].m * .98), per = x => x[1] / x[0] * 1000, best = Math.min(...whole.map(per)), hr = list.some(x => x[3]), up = list.some(x => x[2]);
  return html`<${Section} title="Splits"><table class=${cx('card splits', hr && 'has-hr', up && 'has-up')}><thead><tr><th scope="col">${u}</th><th scope="col">Pace</th>${up && html`<th scope="col">Climb</th>`}${hr && html`<th scope="col">bpm</th>`}</tr></thead>
    <tbody>${list.map((x, i) => html`<tr key=${i}><th scope="row" class="num">${x[0] > UNITS[u].m * .98 ? i + 1 : far(x[0], u)}</th><td><span class="len"><i class=${cx(per(x) === best && whole.length > 1 && 'best')} style=${`width:${clamp(best / per(x) * 100, 12, 100)}%`}></i></span><b class="num">${pace(per(x), u)}</b></td>${up && html`<td class="num">${x[2] ? `${x[2]} m` : '–'}</td>`}${hr && html`<td class="num">${x[3] || '–'}</td>`}</tr>`)}</tbody></table></${Section}>`;
}
/* one measurement along the way, with the place under the finger in words */
function Along({ name, points, end, u, big, unitName, line, hue, ...rest }) {
  const [pick, setPick] = useState(null), U = UNITS[u].m, step = [.5, 1, 2, 5, 10, 20, 50].find(s => end / U / s < 7) || 100, ticks = Array.from({ length: Math.floor(end / U / step) }, (_, i) => [(i + 1) * step * U, `${fmt((i + 1) * step)}${i ? '' : ' ' + u}`]).filter(t => t[0] < end * .985);
  const at = i => ({ name: `At ${far(points[i][0], u, 1)} ${u}`, big: big(points[i][1]), unit: unitName });
  return html`<section class=${cx('card pad', hue && 'c-' + hue)}><${Figure} rest=${{ name, ...line }} read=${pick != null && at(pick)} />
    <${Trace} points=${points} end=${end} ticks=${ticks} pick=${pick} onPick=${setPick} label=${`${name} along the way. ${line.big} ${line.unit}`} say=${i => i == null ? `${line.big} ${line.unit}` : `${at(i).name}, ${at(i).big} ${unitName}`} ...${rest} /></section>`;
}
function Zones({ secs, max }) {
  const all = secs.reduce((a, x) => a + x, 0) || 1;
  return html`<${Section} title="Heart rate zones" foot=${`Of a highest heart rate of ${max}, ${S.prof.hrMax ? 'as you set it' : 'estimated from your age'}.`}><div class="list c-heart">${[...ZONES].map((z, i) => [z, i]).reverse().map(([z, i]) => html`<div class="row zone" key=${i}><span class="main">${z[1]}</span><span class="len"><i style=${`width:${secs[i] / all * 100}%;opacity:${.35 + i * .16}`}></i></span><span class="val num">${clock(secs[i])}</span></div>`)}</div></${Section}>`;
}

/* ---------- a picture to share ---------- */
async function picture(run, rows) {
  const W = 1080, H = 1350, c = document.createElement('canvas'), x = c.getContext('2d'), u = unit(), pts = rows.filter(r => r[1]); c.width = W; c.height = H; await document.fonts.ready;
  const font = (px, w = 700) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif`, g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#17181a'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (pts.length > 1) {
    const k = Math.cos(pts[0][1] * Math.PI / 180), xy = pts.map(r => [r[2] * k, -r[1], r[7]]), lo = [0, 1].map(i => Math.min(...xy.map(p => p[i]))), hi = [0, 1].map(i => Math.max(...xy.map(p => p[i]))), box = [96, 250, W - 96, 860], s = Math.min((box[2] - box[0]) / (hi[0] - lo[0] || 1e-9), (box[3] - box[1]) / (hi[1] - lo[1] || 1e-9));
    const at = p => [(p[0] - (lo[0] + hi[0]) / 2) * s + W / 2, (p[1] - (lo[1] + hi[1]) / 2) * s + (box[1] + box[3]) / 2], line = thin(xy.map(p => [...at(p), p[2]]), .8); x.lineWidth = 13; x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#30d158'; x.beginPath(); line.forEach((p, i) => p[2] || !i ? x.moveTo(p[0], p[1]) : x.lineTo(p[0], p[1])); x.stroke();
  }
  x.fillStyle = '#fff'; x.textAlign = 'left'; x.font = font(56); x.fillText(titleOf(run), 96, 142); x.fillStyle = '#a1a1a8'; x.font = font(38, 500); x.fillText(nice(run.d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), 96, 200);
  [[`${far(run.m, u)}`, u === 'mi' ? 'miles' : 'km'], [clock(run.s), 'time'], [pace(paceOf(run), u), `per ${u}`]].forEach(([v, n], i) => { const at = 96 + i * 316; x.fillStyle = '#fff'; x.font = font(v.length > 6 ? 72 : 88); x.fillText(v, at, 1090); x.fillStyle = '#a1a1a8'; x.font = font(36, 500); x.fillText(n, at + 3, 1146); });
  x.fillStyle = '#6e6e73'; x.font = font(32, 600); x.fillText('Fitness Tracker', 96, 1262); return new Promise(ok => c.toBlob(ok, 'image/png'));
}

/* ---------- the screen ---------- */
export function RunSheet({ run: first, fresh, close }) {
  useStore();
  const run = S.runs.get(first.id) || first, u = unit(), [rows, setRows] = useState(run.track ? null : []), max = maxHr(S.prof), held = useMemo(() => heldBy(run, runs()), [run]);
  useEffect(() => { if (run.track) trackOf(run).then(t => setRows(unpack(t)), () => setRows([])); }, [run.id]);
  const end = rows?.at(-1)?.[4] || 0, lines = useMemo(() => rows ? { pace: along(rows, 'pace'), alt: along(rows, 'alt'), hr: along(rows, 'hr') } : {}, [rows]), splits = useMemo(() => splitsOf(run, rows, u), [run, rows, u]), secs = useMemo(() => rows && max ? zones(rows, max) : [], [rows, max]);
  const share = async () => { try { await giveFile({ name: `${titleOf(run)}.png`.replace(/[^\p{L}\d ._-]+/gu, ''), data: await picture(run, rows || []), type: 'image/png' }, { share: true }); } catch { toast('The picture could not be shared.'); } };
  const gpx = async () => { const { toGpx } = await import('../gpx.js'); await giveFile({ name: `${run.d}-${titleOf(run).toLowerCase().replace(/[^\p{L}\d]+/gu, '-')}.gpx`, data: toGpx(run, titleOf(run), rows), type: 'application/gpx+xml' }); };
  const way = async () => { const [{ shareWay }, { lineOf }] = await Promise.all([import('./routes.js'), import('../ways.js')]), line = lineOf(rows); if (line) await shareWay({ ...run, pts: line.pts }); };
  const remove = async () => { if (await choose({ title: `Delete this ${KIND[run.type].one}?`, options: [{ label: 'Delete', value: 1, bad: true }] })) { close(); removeRun(run); } };
  const alt = lines.alt?.map(p => p[1]) || [], hasMap = !!run.line, how = { gps: 'Outdoors', indoor: 'Measured by your steps', auto: 'Recorded by itself', health: 'From Apple Health', file: 'From a file', typed: 'Added by hand' }[run.src];
  return html`<${Sheet} title=${KIND[run.type].Name} left=${html`<button type="button" class="text-btn" onClick=${() => openEditRun({ run })}>Edit</button>`} right=${html`<${Done} />`}>
    ${hasMap && html`<button type="button" class="map-card" aria-label="Open the map" disabled=${!rows?.length} onClick=${() => openMap({ run, rows })}><${MapBox} run=${run} rows=${rows} still /></button>`}
    <div class="run-head"><h3 class="t-1">${titleOf(run)}</h3><p class="t-sub dim">${shortDay(run.d)}, ${timeOf(run.t)}. ${how}</p></div>
    <${Stats} class="card" list=${statsOf(run)} />
    ${!run.hr && Date.now() - run.t - run.total * 1000 < 9e5 && Date.now() > run.t && html`<div class="list after c-heart"><${Row} glyph="heartbeat" title="Check your heart rate now" sub="With a fingertip on the camera" chev onClick=${() => openPulse({ measure: true, how: 'after' })} /></div>`}
    ${held.length > 0 && html`<p class="held"><${Icon} name="trophy" w="fill" size=${18} /><span>${held.map((n, i) => i ? n.replace(/^[A-Z]/, c => c.toLowerCase()) : /^\d/.test(n) ? `Your fastest ${n}` : `Your ${n.toLowerCase()}`).join(', ')} so far</span></p>`}
    ${run.total > run.s + 60 && html`<p class="sec-f">${spell(run.total)} from start to finish, ${spell(run.total - run.s)} of it standing still.</p>`}
    ${run.lost > 30 && html`<p class="sec-f">There was no position for ${spell(run.lost)}. The straight line was counted there, so the real distance may be longer.</p>`}
    ${run.foot > 50 && html`<p class="sec-f">About ${far(run.foot, u)} ${u} of it was measured by your steps, because the position was too weak there.</p>`}
    ${run.note && html`<${Section} title="Note"><p class="card pad note-text">${run.note}</p></${Section}>`}
    ${splits.length > 1 && html`<${Splits} list=${splits} u=${u} />`}
    <div class="stack charts">${lines.pace?.length > 4 && html`<${Along} name="Pace" points=${lines.pace} end=${end} u=${u} flip least=${60} mid=${paceOf(run)} big=${v => pace(v, u)} unitName=${`/${u}`} tick=${v => pace(v, u)} line=${{ big: pace(paceOf(run), u), unit: `/${u} on average` }} />`}
      ${lines.alt?.length > 4 && html`<${Along} name="Height" points=${lines.alt} end=${end} u=${u} least=${20} hue="height" big=${v => fmt(v, 0)} unitName="m" line=${{ big: fmt(run.up || 0, 0), unit: 'm of climb', line: `From ${fmt(Math.min(...alt), 0)} to ${fmt(Math.max(...alt), 0)} m` }} />`}
      ${lines.hr?.length > 4 && html`<${Along} name="Heart rate" points=${lines.hr} end=${end} u=${u} least=${20} hue="heart" big=${v => fmt(v, 0)} unitName="bpm" line=${{ big: run.hr, unit: 'bpm on average', line: run.hrMax ? `Highest ${run.hrMax}` : '' }} />`}</div>
    ${secs.some(Boolean) && html`<${Zones} secs=${secs} max=${max} />`}
    ${rows && html`<${Section}><div class="list"><${Row} class="tint" title="Share a picture" onClick=${share} />${rows.some(r => r[1]) && html`<${Row} class="tint" title="Share as a route" sub="A link, so that others can run or walk it too" onClick=${way} /><${Row} class="tint" title="Export as GPX" sub="For Strava and other apps" onClick=${gpx} />`}<${Row} class="bad" title="Delete" onClick=${remove} /></div></${Section}>`}
  </${Sheet}>`;
}

/* ---------- by hand ---------- */
export function EditRunSheet({ run, close }) {
  useStore(); const u = unit(), U = UNITS[u].m, fixed = run && !['typed', 'indoor'].includes(run.src), [type, setType] = useState(run?.type || S.prof.kind || 'run'), [name, setName] = useState(run?.name || ''), [note, setNote] = useState(run?.note || '');
  const at = new Date(run?.t || Date.now()), [d, setD] = useState(run?.d || today()), [time, setTime] = useState(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`), [m, setM] = useState(run?.m || null), [secs, setSecs] = useState(run?.s || null), [hr, setHr] = useState(run?.hr || null);
  const start = +new Date(`${d}T${time || '12:00'}`), ok = fixed || (m > 0 && secs > 0 && start <= Date.now()), kcal = m && secs ? Math.round(energy({ m, s: secs, kg: lastWeight() || 70, running: type === 'run' })) : 0;
  const save = async () => {
    const same = run && type === run.type, rec = await saveRun(fixed ? { ...run, type, name, note, kcal: same ? run.kcal : kcal, best: same ? run.best : undefined } : { ...run, id: run?.id, src: run?.src || 'typed', type, name, note, d, t: start, m, s: secs, total: Math.max(secs, run?.total || 0), kcal, hr, unit: u, splits: run?.m === m && run?.s === secs ? run.splits : undefined, best: run?.m === m && run?.s === secs ? run.best : undefined });
    if (rec) { close(rec); if (!run) toast(type === 'walk' ? 'Walk added' : 'Run added'); }
  };
  return html`<${Sheet} title=${run ? 'Edit' : 'Add by hand'} right=${html`<button type="button" class="text-btn strong" disabled=${!ok} onClick=${save}>Save</button>`}>
    <div class="step stack"><${Seg} label="What" value=${type} options=${[['run', 'Run'], ['walk', 'Walk']]} onChange=${setType} />
      <div class="list"><${TextRow} label="Name" value=${name} maxlength="80" enterkeyhint="done" placeholder=${titleOf({ t: start || Date.now(), type })} onInput=${setName} /></div>
      ${!fixed && html`<div class="list"><${DateRow} value=${d} onChange=${setD} /><label class="row"><span>Start</span><input class="in" type="time" value=${time} onInput=${e => setTime(e.currentTarget.value)} /></label>
        <${RangeRow} label="Distance" unit=${u} value=${m && Math.round(m / U * 100) / 100} lo=${.05} hi=${500} placeholder="0" onSave=${n => setM(n && n * U)} />
        <${RangeRow} label="Time" unit="min" value=${secs && Math.round(secs / 60 * 10) / 10} lo=${.5} hi=${6000} placeholder="0" onSave=${n => setSecs(n && Math.round(n * 60))} />
        <${RangeRow} label="Heart rate" unit="bpm" value=${hr} lo=${30} hi=${230} whole onSave=${setHr} /></div>
      ${kcal > 0 && html`<p class="sec-f">${pace(secs / m * 1000, u)} /${u}, about ${fmt(kcal, 0)} kcal on top of what your body uses at rest.</p>`}`}
      <textarea class="field" rows="3" placeholder="Note" aria-label="Note" maxlength="2000" value=${note} onInput=${e => setNote(e.currentTarget.value)}></textarea></div></${Sheet}>`;
}
