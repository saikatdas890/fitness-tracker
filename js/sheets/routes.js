/* Routes near you: what the map graph in ways.js suggests for a run or a walk, and the routes that somebody sent. And one of them on the map, to follow, keep or send on. */
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { S, useStore, runs, trackOf, saveRoute, removeRoute } from '../store.js';
import { Section, Row, Seg, SelectRow, Note } from '../ui.js';
import { Sheet, Done, choose, closeSheets } from '../sheet.js';
import { toast } from '../notify.js';
import { useLive, live, ready, drop } from '../live.js';
import { KIND, about, spell } from '../move.js';
import { UNITS, sketch, unpack } from '../track.js';
import { unit, lastKind, shortDay, Route } from '../activity.js';
import { giveLink } from '../give.js';
import { iPhone, installed } from '../pwa.js';
import { graph, lineOf, linkOf, readLink, routes, unpackWay, withoutEnds } from '../ways.js';
import { fmt, iso } from '../util.js';
import { MapBox } from './run.js';
import { openMap, openRecord, openWay } from './index.js';

const NONE = { list: [], near: 1 }, SHAPE = { round: 'round trip', back: 'there and back', way: 'one way' }, FAR = { km: [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 21.1], mi: [1, 2, 3, 4, 5, 6, 8, 10, 13.1] };
/* the rows that drawings and maps are made from, see unpack() in track.js */
const rowsOf = pts => pts.map(p => [0, p[0], p[1], null, 0, 0, 0, p[2], 0]);
const sent = r => ({ ...r, ...unpackWay(r.way) }), size = r => `${about(r.m, unit())} ${unit()}`;
const shaped = r => size(r) + (r.shape ? `, ${SHAPE[r.shape]}` : ''), nameOf = r => r.title || r.name || `${size(r)} ${KIND[r.type].one}`;
const start = away => away < 80 ? 'Starts here' : away < 950 ? `Starts ${fmt(Math.round(away / 50) * 50, 0)} m from here` : `Starts ${about(away, unit())} ${unit()} from here`;
const when = d => /day$/.test(shortDay(d)) ? shortDay(d).toLowerCase() : `on ${shortDay(d)}`;   // today, yesterday, or on Thu, 17 Dec
const origin = r => r.of?.sent ? 'Sent to you' : r.of ? `You did this ${when(r.of.run.d)}` : r.sent > .15 ? 'New, partly on a route sent to you' : 'New, made of your own ways';
/* A suggestion with all that is needed to show and open it. It has a name if somebody gave it one, and goes by its length and shape otherwise */
const whole = (r, type) => { const name = r.of?.run?.name || r.of?.name || ''; return { ...r, type, way: r.of?.way, name, title: name || shaped(r) }; };
/* what somebody usually does, as one of the lengths to choose from */
const usual = type => { const l = runs().filter(r => r.type === type && r.m > 500).slice(0, 10).map(r => r.m).sort((a, b) => a - b), m = l.length ? l[l.length >> 1] : type === 'run' ? 5000 : 3000, U = UNITS[unit()].m; return FAR[unit()].reduce((a, b) => Math.abs(b * U - m) < Math.abs(a * U - m) ? b : a); };

/* Where the person is, or else where they were last: { at, known }, and a way to stop asking */
function useHere() {
  const l = useLive(), mine = useRef(false), [here, set] = useState(null), leave = async () => { const m = mine.current; mine.current = false; if (m && live.phase === 'ready') await drop(); };
  const last = async () => { let at = null; for (const r of outdoors()) if (at = lineOf(unpack(await trackOf(r).catch(() => null)))?.pts[0]) break; set(h => h || { at, known: S.demo }); };
  useEffect(() => { if (S.demo) { last(); return; } if (!live.fix && live.phase === 'off') { mine.current = true; live.indoor = false; ready(); } const slow = setTimeout(last, 9000); return () => { clearTimeout(slow); leave(); }; }, []);
  useEffect(() => { if (l.trouble === 'denied') last(); }, [l.trouble]);
  useEffect(() => { if (here?.known || !l.fix?.at) return; set({ at: l.fix.at, known: true }); leave(); }); return [here, leave];   // also when it comes late
}
/* long work in small pieces, with the screen free in between. It stops when gone() is true */
const turns = gone => { let t = performance.now(); return async () => { if (performance.now() - t < 12) return; await new Promise(ok => setTimeout(ok)); if (gone()) throw OVER; t = performance.now(); }; }, OVER = new Error('no longer wanted');
const inTurns = (work, done, none) => { let gone = false; work(turns(() => gone)).catch(e => { if (e !== OVER) console.error(e); return none; }).then(x => { if (!gone) done(x); }); return () => { gone = true; }; };
/* The graph around that place, null while it is being made. The way of each run is only read once */
const ways = new WeakMap(), outdoors = () => runs().filter(r => r.track && r.line);
function useGraph(at) {
  const [g, set] = useState(null), theirs = S.prof.routes;
  useEffect(() => at && inTurns(async rest => {
    const all = (theirs || []).map(sent).filter(r => r.pts).map(r => ({ ...r, sent: true }));
    for (const r of outdoors()) { if (!ways.has(r)) ways.set(r, lineOf(unpack(await trackOf(r).catch(() => null)), 3)); await rest(); const l = ways.get(r); if (l) all.push({ ...l, run: r }); } return graph(all, at, rest);
  }, set, { at, lines: [], xy: [], to: [] }), [at, S.runs.size, theirs]); return g;
}

const WayRow = ({ route: r, sub, onClick }) => html`<${Row} class="move" title=${html`<span class="t-head">${nameOf(r)}</span>`} sub=${sub} lines=${3} chev onClick=${onClick} pic=${html`<span class="disc"><${Route} line=${sketch(rowsOf(r.pts))} size=${34} width=${8} /></span>`} />`;

export function RoutesSheet({ kind: first, pick, close }) {
  useStore(); const u = unit(), [here, leave] = useHere(), g = useGraph(here?.at), [kind, setKind] = useState(first || lastKind()), [chosen, setFar] = useState(null), far = chosen ?? usual(kind), want = far * UNITS[u].m, [found, setFound] = useState(null), theirs = useMemo(() => (S.prof.routes || []).map(sent).filter(r => r.pts), [S.prof.routes]);
  /* when there is nothing of that length, the nearest one that there is */
  useEffect(() => { if (!g) return; setFound(null); return inTurns(async rest => { for (const near of [1, .7, 1.45, .5, .35]) { const list = await routes(g, want * near, 4, rest); if (list.length) return { list, near }; } return NONE; }, setFound, NONE); }, [g, want]);
  const open = async r => { const go = await openWay({ route: r }); if (!go) return; if (pick) return close(go); await leave(); closeSheets(); openRecord({ kind: go.type, route: go }); };
  const paste = e => { const text = e.currentTarget.value.trim(); if (!text) return; const r = readLink(text); e.currentTarget.value = ''; r ? open(r) : toast('That is not a whole route link. Copy all of it and try again.'); };
  const nothing = here && !here.at ? 'Record a run or a walk outdoors first, or add a route that somebody sent you. The ways of both become a map here, and routes are made from it.' : found && !found.list.length ? g.xy.length ? 'There is nothing of about this length here yet.' : 'None of your ways are near here yet. Record a run or a walk, or add a route that somebody sent you.' : '';
  return html`<${Sheet} title="Routes near you" left=${pick ? undefined : null} right=${!pick && html`<${Done} />`}>
    <${Seg} label="What" value=${kind} options=${[['run', 'Run'], ['walk', 'Walk']]} onChange=${k => { setKind(k); setFar(null); }} />
    <div class="list opts"><${SelectRow} label="Distance" value=${far} options=${FAR[u].map(n => [n, `${fmt(n)} ${u}`])} onChange=${v => setFar(+v)} /></div>
    ${here && !here.known && here.at && html`<${Note}>Your position isn’t known, so these are near your last ${KIND[runs()[0]?.type || 'run'].one}.</${Note}>`}
    <${Section} title="For you" foot=${found?.list.length > 0 && (found.near === 1 ? 'Made on this phone from your own runs and walks and from routes sent to you. Whether a way is open and safe today, only you can see.' : `Nothing of about ${fmt(far)} ${u} here yet. These come closest.`)}>
      ${nothing ? html`<p class="card pad dim">${nothing}</p>` : !found ? html`<p class="card pad dim" role="status">${here ? 'Looking through your ways' : 'Finding your position'}</p>` : html`<div class="list photos">${found.list.map(r => whole(r, kind)).map((r, i) => html`<${WayRow} key=${i} route=${r} sub=${`${r.name ? `${shaped(r)}. ` : ''}${origin(r)}. ${start(r.away)}`} onClick=${() => open(r)} />`)}</div>`}</${Section}>
    <${Section} title="Sent to you" foot="Somebody can send you a route from one of their runs, with “Share as a route”.">
      <div class="list photos">${theirs.map(r => html`<${WayRow} key=${r.way} route=${r} sub=${`${r.name ? `${size(r)} ${KIND[r.type].one}. ` : ''}Added ${when(iso(new Date(r.t)))}`} onClick=${() => open(r)} />`)}
        <label class="row"><span>Link</span><input class="in" type="url" autocomplete="off" placeholder="Paste it here" onInput=${paste} /></label></div></${Section}></${Sheet}>`;
}

/* route: from routes() or sent. link: a text with a route in it, which may come from anybody, so nothing is kept before the person says so */
export function WaySheet({ route, link, close }) {
  useStore(); const r = useMemo(() => link ? readLink(link) : route, []), rows = useMemo(() => r ? rowsOf(r.pts) : [], []); if (!r) return html`<${Sheet} title="Route" auto left=${null} right=${html`<${Done} />`}><p class="card pad">This link isn’t complete, so its route can’t be shown. Ask for it once more, and open all of it.</p></${Sheet}>`;
  const kept = r.way && S.prof.routes?.some(x => x.way === r.way), fresh = r.way && !kept, pace = runs().filter(x => x.type === r.type && x.m > 500 && x.s > 0).slice(0, 10), secs = pace.length ? pace.reduce((a, x) => a + x.s, 0) / pace.reduce((a, x) => a + x.m, 0) * r.m : 0;
  const keep = async () => { if (await saveRoute(r)) toast('Added to your routes'); }, follow = async () => { if (fresh) await saveRoute(r); close({ type: r.type, name: nameOf(r), pts: r.pts, m: r.m }); }, run = { line: sketch(rows), type: r.type, t: Date.now(), name: nameOf(r) };
  const go = async () => { await follow(); if (link) openRecord({ kind: r.type, route: { type: r.type, name: nameOf(r), pts: r.pts, m: r.m } }); };
  return html`<${Sheet} title=${link ? 'A route for you' : 'Route'} left=${null} right=${html`<${Done} />`} foot=${html`<button type="button" class="btn go wide" onClick=${go}>${r.type === 'walk' ? 'Walk this route' : 'Run this route'}</button>`}>
    <button type="button" class="map-card" aria-label="Open the map" onClick=${() => openMap({ run, rows })}><${MapBox} run=${run} rows=${rows} still /></button>
    <div class="run-head"><h3 class="t-1">${nameOf(r)}</h3><p class="t-sub dim">${[r.name && shaped(r), secs > 60 && `About ${spell(Math.round(secs / 60) * 60)} at your pace`, r.away != null && start(r.away)].filter(Boolean).join('. ')}</p></div>
    <${Section} class="first" foot=${fresh && link && iPhone() && !installed() ? 'Do you use this app from your Home Screen? Then copy the link from the message, and paste it there under Routes near you.' : undefined}><div class="list">${fresh && html`<${Row} class="tint" title="Add to my routes" onClick=${keep} />`}<${Row} class="tint" title="Send it to somebody" onClick=${() => r.way ? giveLink(nameOf(r), linkOf(r, page())) : shareWay(r)} />${kept && html`<${Row} class="bad" title="Remove from my routes" onClick=${() => { close(); removeRoute(r); }} />`}</div></${Section}></${Sheet}>`;
}

/* ---------- passing one on ---------- */
const page = () => /^http/.test(location.protocol) ? location.origin + location.pathname : 'https://saikatdas890.github.io/fitness-tracker/';   // the iPhone app has no address that others could open
/* A way as a link for others: only where it goes, not when or how fast. What lies around its start and its end may be left out, since it often leads to somebody's door */
export async function shareWay({ type, name = '', pts }) {
  const all = { pts, m: lineOf(rowsOf(pts)).m }, short = withoutEnds(all), how = await choose({ title: 'Share as a route', options: [short && { label: 'Leave out where it starts and ends', value: short }, { label: short ? 'Share all of it' : 'Share it from start to finish', value: all }], foot: 'You get a link to send. Whoever has it can see where the route goes, but not when you were there or how fast.' });
  if (how) await giveLink(nameOf({ type, name, m: how.m }), linkOf({ type, name, pts: how.pts }, page()));
}
