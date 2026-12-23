/* Recording a run or a walk: get ready, go, pause, finish. The recording itself lives in live.js, so this can be put away and opened again. */
import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { S, useStore, saveProf } from '../store.js';
import { Icon, Seg, SelectRow, SwitchRow, Meter, Note } from '../ui.js';
import { Sheet, choose } from '../sheet.js';
import { useLive, live, ready, change, arm, begin, pause, resume, finish, drop } from '../live.js';
import { KIND, far, pace, clock } from '../move.js';
import { UNITS } from '../track.js';
import { unit, lastKind, Stats, Route } from '../activity.js';
import { phone } from '../phone.js';
import { fmt, cx } from '../util.js';
import { RangeRow } from './settings.js';
import { openRun } from './index.js';

const isPhone = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
const DENIED = phone ? 'Location is off for this app. Turn it on in Settings, under Privacy & Security, Location Services, Fit Tracker.'
  : /iPhone|iPad/.test(navigator.userAgent) ? 'Location is off. Turn it on in Settings, under Privacy & Security, Location Services, Safari Websites. Then close this and open it again.' : 'Location is off for this site. Allow it in your browser’s site settings, then close this and open it again.';

/* how well the phone knows where it is */
function Place({ l }) {
  if (l.indoor) return l.trouble === 'steps' ? html`<${Note} warn>Steps can’t be counted. Turn on Motion & Fitness for Fit Tracker in Settings, under Privacy & Security.</${Note}>` : html`<p class="place dim">Keep the phone on you. Distance comes from your steps, so it is a rough guide.</p>`;
  if (l.trouble === 'denied') return html`<${Note} warn>${DENIED}</${Note}>`;
  const acc = l.fix && Math.round(l.fix.acc), good = acc && acc <= 20;
  return html`<p class=${cx('place', good ? 'good' : 'dim')} role="status"><i class=${cx('dot-live', good && 'good')}></i>${!l.fix ? l.trouble === 'none' ? 'No position yet. Go where you can see the sky.' : 'Finding your position' : good ? `Position found, to about ${Math.max(3, acc)} m` : `Weak signal, to about ${fmt(acc)} m. It gets better under an open sky.`}</p>`;
}

let goalKind = '', goalFar = 5000, goalTime = 1800;   // as chosen last, while the app is open
function Ready({ l, auto, setAuto }) {
  const u = unit(), U = UNITS[u].m, set = k => { goalKind = k; change({ goal: k === 'm' ? { m: goalFar } : k === 's' ? { s: goalTime } : null }); };
  return html`<div class="step"><${Seg} label="What" value=${l.kind} options=${[['run', 'Run'], ['walk', 'Walk']]} onChange=${kind => change({ kind })} />
    <${Place} l=${l} />
    <div class="list opts"><${SelectRow} label="Goal" value=${goalKind} options=${[['', 'None'], ['m', 'Distance'], ['s', 'Time']]} onChange=${set} />
      ${goalKind === 'm' && html`<${RangeRow} key="m" label="Distance" unit=${u} value=${Math.round(goalFar / U * 100) / 100} lo=${.1} hi=${300} onSave=${n => { if (n) { goalFar = n * U; set('m'); } }} />`}
      ${goalKind === 's' && html`<${RangeRow} key="s" label="Time" unit="min" value=${goalTime / 60} lo=${1} hi=${1440} whole onSave=${n => { if (n) { goalTime = n * 60; set('s'); } }} />`}
      <${SelectRow} label="Where" value=${l.indoor ? 'in' : 'out'} options=${[['out', 'Outdoors'], ['in', 'Indoors']]} onChange=${v => change({ indoor: v === 'in' })} />
      ${!l.indoor && html`<${SwitchRow} label="Start when I move" sub="Tap Start, then set off when you like" checked=${auto} onChange=${setAuto} />`}
      <${SwitchRow} label="Spoken updates" sub=${`Time and pace at every ${UNITS[u].one}`} checked=${S.prof.say !== 0} onChange=${say => saveProf({ say })} /></div>
    ${phone ? l.indoor && html`<p class="sec-f">While the phone is locked, the numbers wait. They catch up when you open the app.</p>` : html`<p class="sec-f">${isPhone() ? 'Keep this screen open while you move. It stays on by itself, but a web page can’t record once the phone is locked.' : 'This works best on a phone, which knows where it is.'}${l.awake === false ? ' This browser can’t keep the screen on, so set your phone not to lock by itself.' : ''}</p>`}</div>`;
}

/* A black screen that ignores a pocket. Hold the button to get back */
function Locked({ st, u, onOpen }) {
  const [held, setHeld] = useState(false), t = useRef(), down = () => { setHeld(true); t.current = setTimeout(onOpen, 900); }, up = () => { setHeld(false); clearTimeout(t.current); };
  useEffect(() => up, []);
  return html`<div class="locked" onContextMenu=${e => e.preventDefault()}><p class="num"><b>${far(st.m, u)}</b> ${u}</p><p class="num">${clock(st.s)}</p>
    <button type="button" class=${cx('hold', held && 'on')} onPointerDown=${down} onPointerUp=${up} onPointerCancel=${up} onPointerLeave=${up} onKeyDown=${e => { if (e.key === 'Enter' && !e.repeat) onOpen(); }}><${Icon} name="lock-simple" w="fill" size=${22} /><span>Hold to unlock</span></button></div>`;
}

function Going({ l }) {
  const st = l.st, u = unit(), say = st.mode === 'pause' ? 'Paused' : st.mode === 'auto' ? 'Paused while you stand' : !st.indoor && st.gps === 'none' ? 'No position right now' : !st.indoor && st.gps === 'poor' ? 'Weak signal' : '';
  return html`<div class="going"><div class="far"><b class="num">${far(st.m, u)}</b><span class="t-3">${UNITS[u].many}</span></div>
    ${l.goal && html`<div class="goal-bar"><${Meter} value=${st.part} of=${1} /><span class="t-foot dim num">${l.goal.m ? `${far(l.goal.m, u)} ${u}` : clock(l.goal.s)}</span></div>`}
    <p class="say" role="status">${say}</p>
    <${Stats} class="live" list=${[[clock(st.s), 'Time'], [pace(st.pace, u), `Pace /${u}`], [pace(st.avg, u), 'Average'], [st.hr || '–', 'Heart rate'], [fmt(st.kcal, 0), 'Calories'], st.indoor || !(st.up >= 1) ? [st.cadence || '–', 'Steps a minute'] : [`${fmt(st.up, 0)} m`, 'Climb']]} />
    ${st.line ? html`<${Route} line=${st.line} size=${150} width=${3} class="now" />` : html`<div class="now"></div>`}
    ${l.away > 15 && html`<p class="t-foot dim center">Nothing was recorded for ${clock(l.away)} while this was out of sight.</p>`}</div>`;
}

export function RecordSheet({ kind, close }) {
  useStore(); const l = useLive(), [locked, setLocked] = useState(false), auto = !!S.prof.arm, setAuto = arm => saveProf({ arm }), busy = useRef(false), st = l.st, on = l.phase === 'on' && st, held = on && (st.mode === 'pause' || st.mode === 'auto');
  useEffect(() => { if (live.phase === 'off') { live.goal = goalKind === 'm' ? { m: goalFar } : goalKind === 's' ? { s: goalTime } : null; ready(kind || lastKind()); } return () => { if (live.phase === 'ready') drop(); }; }, []);
  const once = job => async () => { if (busy.current) return; busy.current = true; try { await job(); } finally { busy.current = false; } };
  const done = once(async () => { const run = await finish(); close(); if (run) openRun({ run, fresh: true }); });
  const away = once(async () => { if (await choose({ title: 'Delete this recording?', options: [{ label: 'Delete', value: 1, bad: true }] })) { await drop(); close(); } });
  const Round = (icon, label, act, c, off) => html`<button type="button" class=${cx('round', c)} disabled=${off} onClick=${act}><${Icon} name=${icon} w=${icon === 'x' ? 'bold' : 'fill'} size=${30} /><span>${label}</span></button>`;
  const foot = on ? html`<div class="rounds">${held ? html`${Round('play', 'Resume', once(resume), 'go')}${Round('stop', 'Finish', done)}` : Round('pause', 'Pause', once(pause), 'go')}</div>`
    : l.phase === 'wait' ? html`<div class="rounds">${Round('play', 'Start now', once(begin), 'go')}${Round('x', 'Cancel', once(async () => { await drop(); await ready(l.kind); }))}</div>`
    : html`<div class="rounds">${Round('play', 'Start', once(auto && !l.indoor ? arm : begin), 'go', l.trouble === (l.indoor ? 'steps' : 'denied'))}</div>`;
  const left = l.phase === 'ready' || l.phase === 'off' ? undefined : html`<button type="button" class="ico fill" aria-label="Put away, the recording goes on" onClick=${() => close()}><${Icon} name="caret-down" w="bold" size=${18} /></button>`;
  return html`<${Sheet} class="rec" title=${on ? KIND[l.kind].Name : l.phase === 'wait' ? 'Waiting for you to move' : 'Get ready'} left=${left} foot=${foot}
    right=${on && (held ? html`<button type="button" class="text-btn bad-text" onClick=${away}>Delete</button>` : html`<button type="button" class="ico fill" aria-label="Lock the screen for a pocket" onClick=${() => setLocked(true)}><${Icon} name="lock-simple" w="fill" size=${18} /></button>`)}>
    ${on ? html`<${Going} l=${l} />` : l.phase === 'wait' ? html`<div class="armed"><${Icon} name=${KIND[l.kind].icon} w="fill" size=${72} /><p class="t-2">Set off when you like</p><p class="dim">The recording starts once you ${l.kind}.</p><${Place} l=${l} /></div>` : html`<${Ready} l=${l} auto=${auto} setAuto=${setAuto} />`}
    ${locked && on && html`<${Locked} st=${st} u=${unit()} onOpen=${() => setLocked(false)} />`}</${Sheet}>`;
}
