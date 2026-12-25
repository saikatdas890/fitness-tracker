/* Start here: loads the food table and saved data, then draws the current tab. */
import { html, render, useEffect, useErrorBoundary, useLayoutEffect, useRef } from './vendor/preact.js';
import { S, start, useStore, setTab, goTo, emit, retry, leaveDemo, openSlot, lastWeight, everything } from './store.js';
import { loadFoods } from './foods.js';
import { today, calm, plural } from './util.js';
import { nowSlot } from './nutrition.js';
import { startPwa, takeShared } from './pwa.js';
import { Icon } from './ui.js';
import { Sheets, Toast, closeSheets, sheetOpen } from './sheet.js';
import { openAdd, openMeal, openPhoto, openWater, openWelcome, openRecord, openRun, openWay, openPulse, warmUp } from './sheets/index.js';
import { useLive, recover, collect, busy } from './live.js';
import { KIND, count, far, clock } from './move.js';
import { unit, lastKind } from './activity.js';
import { toast } from './notify.js';
import { phone } from './phone.js';
import { packBackup } from './files.js';
import { Today } from './views/today.js';
import { Activity } from './views/activity.js';
import { Trends } from './views/trends.js';
import { Foods } from './views/foods.js';

const TABS = [['today', 'Today', 'sun-horizon', Today], ['activity', 'Activity', 'person-simple-run', Activity], ['trends', 'Trends', 'chart-bar', Trends], ['foods', 'Foods', 'bowl-food', Foods]];

/* ---------- moving around: #today, #activity, #trends, #foods; #add, #photo, #scan, #water, #run, #walk and #heart for home screen shortcuts; #shared for photos sent from another app; #route=... for a route that somebody sent ----------
   Any website can link to these. They only open a screen: nothing is recorded, sent or saved, and no camera starts, before the person has tapped something here. */
const spot = {};   // each tab keeps its place
function route() {
  const h = location.hash.slice(1) || 'today';   // going back to where the app opened
  if (TABS.some(t => t[0] === h)) { if (h !== S.tab) { spot[S.tab] = scrollY; setTab(h); } return false; }
  const acts = { add: () => openAdd({}), photo: () => openAdd({ way: 'photo' }), scan: () => openAdd({ way: 'scan' }), water: () => openWater({ d: today() }), run: () => openRecord({ kind: 'run' }), walk: () => openRecord({ kind: 'walk' }), heart: () => openPulse({ measure: true }), shared: addShared, route: () => openWay({ link: '#' + h }) }, name = h.split('=')[0], act = Object.hasOwn(acts, name) && acts[name];
  if (act) { const tab = /^(run|walk|heart|route)/.test(h) ? 'activity' : 'today'; history.replaceState(null, '', '#' + tab); setTab(tab); act(); }
  return !!act;   // true when the address opened something straight away
}
async function addShared() {
  const files = await takeShared(), r = files.length && await openPhoto({ files, ask: true });
  if (r?.items?.length) openMeal({ meal: { ...r, d: today(), slot: openSlot(today(), nowSlot()) } });
}
function Dock() {
  return html`<div class="dock"><nav aria-label="Sections">${TABS.map(([k, n, icon]) => html`<a key=${k} href=${'#' + k} aria-current=${S.tab === k ? 'page' : undefined} onClick=${e => { if (S.tab === k) { e.preventDefault(); scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' }); } }}><${Icon} name=${icon} w=${S.tab === k ? 'fill' : 'regular'} size=${25} />${n}</a>`)}</nav>
    ${S.tab === 'activity' ? html`<button key="go" type="button" class="add" aria-label=${busy() ? 'Back to the recording' : `Start a ${lastKind()}`} disabled=${!S.ready} onClick=${() => openRecord()}><${Icon} name="play" w="fill" size=${24} /><span aria-hidden="true">${busy() ? 'Back to the recording' : `Start a ${lastKind()}`}</span></button>`
      : html`<button key="add" type="button" class="add" aria-label="Add a meal" disabled=${!S.ready} onClick=${() => openAdd({ d: S.date })}><${Icon} name="plus" w="bold" size=${24} /><span aria-hidden="true">Add a meal</span></button>`}</div>`;
}
/* a recording that was put away */
function Running() {
  const l = useLive(), st = l.st; if (!busy()) return null; const text = st ? `${KIND[l.kind].Name}, ${far(st.m, unit())} ${unit()}, ${clock(st.s)}${st.mode === 'pause' || st.mode === 'auto' ? ', paused' : ''}` : 'Waiting for you to move';
  return html`<button type="button" class="strip run-strip" onClick=${() => openRecord()}><i class="dot-live good"></i><span class="num">${text}</span><span class="t-head">Open</span></button>`;
}
const Loading = () => html`<main class="page" aria-busy="true"><div class="title"><div><h1 class="t-large">Today</h1></div></div><div class="stack"><div class="skel" style="height:64px"></div><div class="skel" style="height:212px"></div><div class="skel" style="height:248px"></div></div></main>`;

/* What the person has to know right now, on a strip above the tab bar: the text, and a button that helps */
function news() {
  if (S.demo) return ['Example data', 'Leave', leaveDemo];
  if (S.unsaved) return [`${plural(S.unsaved, 'change isn’t', 'changes aren’t')} saved yet.`, 'Try again', retry];
  if (S.trouble) return [S.trouble];
  if (S.where === 'memory') return ['This browser won’t keep what you log. Try a normal window.'];
  if (nofoods) return ['The food list could not be loaded.', 'Try again', foods];
}
let nofoods = false;
const foods = () => loadFoods('foods.json').then(() => { nofoods = false; }, e => { console.error(e); nofoods = true; }).then(emit);   // the same address as in index.html, which starts the download

function App() {
  useStore();
  const [error] = useErrorBoundary(e => console.error(e)), first = useRef(true);
  const { theme = '', accent = '' } = S.prof;
  useLayoutEffect(() => {
    if (!S.ready) return; const r = document.documentElement.dataset; theme ? r.look = theme : delete r.look; accent ? r.accent = accent : delete r.accent;
    try { localStorage.setItem('ft-look', JSON.stringify([theme, accent])); } catch {} phone?.ask('look', { theme });
    document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.content = theme === 'dark' || (!theme && m.media.includes('dark')) ? '#000000' : '#f2f2f7'; });
  }, [S.ready, theme, accent]);
  const kg = lastWeight() || 70, unit = S.prof.unit || 'km'; useEffect(() => { if (S.ready) phone?.ask('keep', { kg, unit }); }, [S.ready, kg, unit]);   // for recordings that start by themselves
  useLayoutEffect(() => { if (first.current) { first.current = false; return; } scrollTo(0, spot[S.tab] || 0); }, [S.tab]);
  useEffect(() => { document.title = S.tab === 'today' ? 'Fitness Tracker' : `${TABS.find(t => t[0] === S.tab)[1]} – Fitness Tracker`; }, [S.tab]);
  if (error) return html`<main class="page"><div class="empty"><h1 class="t-2">Something went wrong</h1><p class="dim">What you saved is safe. Reload to carry on.</p><button type="button" class="btn go" onClick=${() => location.reload()}>Reload</button></div></main>`;
  const View = TABS.find(t => t[0] === S.tab)[3], [text, label, act] = news() || [];
  return html`${S.ready ? html`<${View} />` : html`<${Loading} />`}
    ${text && html`<div class="strip"><span role=${S.demo ? undefined : 'alert'}>${text}</span>${label && html`<button type="button" onClick=${act}>${label}</button>`}</div>`}<${Running} />
    <${Dock} /><${Sheets} /><${Toast} />`;
}

addEventListener('hashchange', () => { if (sheetOpen()) closeSheets(); route(); });
/* A new day starts at midnight, even if the app stays open. Looks when the app comes back into view, and twice a minute, because timers stop while a phone sleeps */
let seen = today();
const newDay = () => { if (document.hidden || seen === today()) return; const was = seen; seen = today(); S.date === was ? goTo(seen) : emit(); };
document.addEventListener('visibilitychange', newDay); addEventListener('focus', newDay); setInterval(newDay, 30000);

render(html`<${App} />`, document.getElementById('app'));
startPwa();
await Promise.all([foods(), start(), globalThis.readers?.open]);
/* a recording that was cut off goes first; in the iPhone app, so does what the phone recorded by itself */
const going = await recover().catch(e => { console.error(e); });
if (phone) { const bring = async () => { const l = await collect().catch(e => { console.error(e); return []; }); if (l.length) toast(`${count(l)} added`, l.length === 1 ? 'Open' : undefined, () => openRun({ run: l[0] })); }; phone.on('inbox', bring); if (!going) bring(); phone.ask('sync'); }
if (going) openRecord(); else if (!route() && !S.prof.seen) openWelcome({ brought: S.brought });
(window.requestIdleCallback || setTimeout)(() => warmUp());
/* The iPhone app puts a copy of everything in the Files app once a day, in case iOS ever clears what a web view keeps */
if (phone) {
  const COPY = 'ft-copy', copy = async () => { if (document.hidden || S.demo || !(S.meals.size + S.runs.size + S.days.size) || localStorage.getItem(COPY) === today()) return; await phone.ask('backup', { text: packBackup(await everything()) }); localStorage.setItem(COPY, today()); };
  setInterval(() => copy().catch(console.error), 60000);
}
