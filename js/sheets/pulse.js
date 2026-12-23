/* Heart rate: read it from a fingertip over the camera, tap along with it or type it in, and see how it was. */
import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { useStore, pulses, addPulse, removePulse, restOf } from '../store.js';
import { Icon, Section, Seg, Swipe, Row, Ring, TextRow } from '../ui.js';
import { Sheet, Done } from '../sheet.js';
import { today, daysBack, fmt, cx } from '../util.js';
import { pulseReader, tapped } from '../pulse.js';
import { openLens, shine } from '../lens.js';
import { phone } from '../phone.js';
import { timeOf, dayOf } from '../move.js';
import { shortDay } from '../activity.js';
import { Figure, Line, dayTicks } from '../charts.js';
import { smooth, barName } from '../insights.js';
import { live, beat } from '../live.js';

const WHEN = { rest: 'At rest', after: 'After activity', '': 'Other' };
const NOTE = 'An estimate for your own interest, not a medical reading. If your heartbeat worries you, or you feel unwell, see a doctor.';

/* ---------- with the camera ---------- */
const APPLE = /iPhone|iPad|iPod/.test(navigator.userAgent), OTHER = /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
const ALLOW = phone ? 'Turn on the camera for Fit Tracker in Settings, under Privacy & Security, Camera. Then try again.'
  : APPLE ? `Tap Try again, then Allow. If your iPhone doesn’t ask, open Settings, Apps, ${OTHER ? 'this browser, and turn on Camera' : 'Safari, Camera, and choose Ask'}.` : 'Tap Try again and allow it. If nothing is asked, allow the camera in the site settings, next to the address.';
const STUCK = {
  refused: ['The camera is off', ALLOW], missing: ['No camera found', 'You can still tap along with your pulse, or type it in.'],
  busy: ['The camera can’t be used right now', 'Another app or a call may be using it. Close that and try again.'],
  blank: ['The camera gives no picture', `Close ${phone ? 'the app' : APPLE && !OTHER ? 'Safari' : 'the browser'} completely, open this again and try once more.`],
  away: ['The camera went off', 'It only runs while this screen is open.'], weak: ['No steady pulse found', 'Warm your hands, rest your arm on a table and press only lightly. Then try again.'],
  slow: ['The camera is too slow right now', 'It sends so few pictures that heartbeats get lost between them. Close other apps, go where it is bright, and try again.']
};
const Ways = ({ go, onWay }) => html`<div class="acts">${go}<button type="button" class="btn wide" onClick=${() => onWay('tap')}>Tap along with your pulse</button><button type="button" class="btn wide" onClick=${() => onWay('type')}>Type it in</button></div>`;

/* lens: the camera, on its way since the tap */
function Measure({ lens, onDone, onAgain, onWay, onStop }) {
  const video = useRef(), [now, setNow] = useState(null), [stuck, setStuck] = useState(null), [light, setLight] = useState(null), [on, setOn] = useState(false), [slow, setSlow] = useState(false);
  useEffect(() => {
    const reader = pulseReader(), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }), t0 = performance.now(); c.width = c.height = 32;
    let cam = null, gone = false, id = 0, heard = 0, drawn = 0, began = 0, lit = 0, fresh = 0, poor = 0, taken = 0, was = '';   // heard: the last picture that was announced; fresh: the last new one; poor: since when too few come; taken: since when something else has the camera
    const stop = why => { if (gone) return; gone = true; clearInterval(timer); video.current?.cancelVideoFrameCallback?.(id); cam?.stop(); document.removeEventListener('visibilitychange', hide); if (why) setStuck(why); };
    const hide = () => { if (document.hidden && cam) stop({ why: 'away' }); };
    function look(announced) {
      const v = video.current, t = performance.now(); if (gone || !v?.videoWidth) return; if (!began) { began = t; setOn(true); }   // the time of a picture is when it is seen here: Safari doesn't say when the camera took it
      const w = v.videoWidth, h = v.videoHeight; x.drawImage(v, w * .2, h * .2, w * .6, h * .6, 0, 0, 32, 32); const p = x.getImageData(0, 0, 32, 32).data; let r = 0, g = 0, b = 0, rough = 0;
      for (let i = 0; i < p.length; i += 4) { r += p[i]; g += p[i + 1]; b += p[i + 2]; if (i % 128 < 124) rough += Math.abs(p[i + 1] - p[i + 5]); }
      const n = p.length / 4, is = `${r} ${g} ${b}`, same = !announced && is === was; was = is; if (!same || r + g + b < 6 * n) fresh = t; if (same && reader.now.finger) return;   // fetched a second time
      const s = reader.add(r / n, g / n, b / n, t, rough / 992); if (s.done) { navigator.vibrate?.(60); stop(); onDone(s.bpm); return; }
      poor = s.slow ? poor || t : 0; if (poor && t - poor > 6000) return stop({ why: 'slow' }); if (t - drawn > 120) { drawn = t; setNow({ ...s }); }
    }
    const frame = () => { if (gone) return; heard = performance.now(); id = video.current.requestVideoFrameCallback(frame); look(true); };
    /* where pictures are not announced, or no longer, they are fetched */
    const timer = setInterval(() => {
      const t = performance.now(); if (cam && t - heard > 250) look(false); if (!began && t - t0 > 1500) setSlow(true);
      if (cam ? !began && t - lit > 8000 : t - t0 > 25000) stop({ why: cam ? 'blank' : 'busy' }); if (!began) return;
      taken = cam.stream.getVideoTracks()[0].muted && t - heard > 500 ? taken || t : 0; if (taken && t - taken > 4000) stop({ why: 'busy' }); if (t - fresh > 5000) stop({ why: 'blank' }); if (t - began > (reader.now.bpm ? 120000 : 60000)) stop({ why: 'weak' });   // a call takes the camera away, and sometimes it just freezes
    }, 33);
    lens.then(async l => {
      if (gone) return l.stop(); cam = l; lit = performance.now(); const [track] = l.stream.getVideoTracks(); track.addEventListener('ended', () => stop({ why: 'busy' })); document.addEventListener('visibilitychange', hide);
      const v = video.current; v.srcObject = l.stream; v.play().catch(() => {}); v.addEventListener('loadeddata', () => { if (!gone) v.play().catch(() => {}); }, { once: true }); if (v.requestVideoFrameCallback) frame();
      for (const wait of [0, 400, 900, 1500, 3000, 6000]) { await new Promise(ok => { setTimeout(ok, wait); }); if (gone) return; setLight(await shine(track)); }
    }).catch(e => { console.warn(e, e.cause); stop({ why: STUCK[e.message] ? e.message : 'busy', said: e.cause }); });
    return () => stop();
  }, []);
  if (stuck) { const [title, body] = STUCK[stuck.why]; return html`<div class="state"><div role="alert"><h3 class="t-3">${title}</h3><p class="dim">${body}</p>${stuck.said && stuck.why === 'busy' && html`<p class="t-foot dim">${stuck.said}</p>`}</div>
    <${Ways} onWay=${onWay} go=${stuck.why !== 'missing' && html`<button type="button" class="btn go wide" onClick=${onAgain}>Try again</button>`} /></div>`; }
  const held = now?.finger, left = Math.max(1, Math.ceil(15 - (now?.secs || 0))), wave = now?.wave || [], lamp = light !== false;
  const [say, more] = !on ? ['Starting the camera', slow ? 'Tap Allow when your phone asks for it.' : ''] : held ? now.secs > 24 ? ['Press a little more lightly', 'Rest your hand on something and keep it still.'] : ['Hold still', now.slow ? 'The camera is slow at the moment.' : now.secs < 15 ? `${left} ${left === 1 ? 'second' : 'seconds'} left` : 'Almost there']
    : now?.dark ? ['Too dark', lamp ? 'Move your finger until the light shines through it.' : 'Go where it is brighter, or hold your finger towards a lamp.'] : ['Put a fingertip on the camera', `${lamp ? 'Cover the lens next to the light, which can get warm.' : 'The light can’t be turned on here, so stay where it is bright.'} The circle turns red when it is right.`];
  return html`<div class="state pulse c-heart"><div class=${cx('beat', on && 'live', held && 'held')}><${Ring} value=${held ? Math.min(1, now.secs / 15) : 0} of=${1} size=${230} width=${10} good /><div class="eye"><video ref=${video} playsinline muted aria-label="What the camera sees"></video></div>
      <div>${held && now.bpm ? html`<b class="num">${now.bpm}</b><span>bpm</span>` : !on && html`<${Icon} name="heartbeat" w="fill" size=${54} />`}</div></div>
    <svg class="wave" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">${held && wave.length > 1 && html`<path d=${wave.map((v, i) => `${i ? 'L' : 'M'}${(i / (wave.length - 1) * 300).toFixed(1)} ${(30 + v * 26).toFixed(1)}`).join('')} />`}</svg>
    <p class="t-3" role="status">${say}</p><p class="dim">${more}</p>
    <div class="two-btns"><button type="button" class="text-btn" onClick=${() => onWay('tap')}>Without the camera</button><button type="button" class="text-btn" onClick=${onStop}>Cancel</button></div></div>`;
}

/* ---------- without it ---------- */
function TapAlong({ onDone }) {
  const [times, setTimes] = useState([]), r = tapped(times), hit = () => { navigator.vibrate?.(8); setTimes(l => [...l.slice(-60), performance.now()]); };
  return html`<div class="state pulse c-heart"><button type="button" class="beat tap" aria-label="Tap at every beat" onPointerDown=${hit} onKeyDown=${e => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) hit(); }}><${Ring} value=${Math.min(1, r.n / 12)} of=${1} size=${230} width=${10} good /><div>${r.bpm ? html`<b class="num">${r.bpm}</b><span>bpm</span>` : html`<${Icon} name="heartbeat" w="fill" size=${64} />`}</div></button>
    <p class="t-3" role="status">${r.done ? 'That is enough' : times.length ? 'Keep going' : 'Tap the heart at every beat'}</p><p class="dim">Feel your pulse with two fingers, at your wrist or neck.</p>
    <div class="acts"><button type="button" class="btn go wide" disabled=${!r.done} onClick=${() => onDone(r.bpm)}>${r.done ? `Use ${r.bpm}` : 'About 12 beats'}</button></div></div>`;
}
function TypeIn({ onDone }) {
  const [text, set] = useState(''), box = useRef(), n = Math.round(+text.replace(',', '.')), fine = n >= 30 && n <= 230;
  useEffect(() => { box.current.querySelector('input').focus({ preventScroll: true }); }, []);
  return html`<form ref=${box} autocomplete="off" novalidate onSubmit=${e => { e.preventDefault(); if (fine) onDone(n); }}><div class="list"><${TextRow} label="Heart rate" unit="bpm" value=${text} placeholder="72" inputmode="numeric" enterkeyhint="done" maxlength="3" onInput=${set} /></div>
    <p class=${text.length > 1 && !fine ? 'wrong' : 'sec-f'}>${text.length > 1 && !fine ? 'From 30 to 230.' : 'From a watch, a strap or a blood pressure monitor.'}</p><button type="submit" class="btn go wide measure" disabled=${!fine}>Next</button></form>`;
}

export function PulseSheet({ measure, how, camera: first }) {
  useStore();
  const [at, setAt] = useState(measure && first ? 'measure' : 'list'), [lens, setLens] = useState(first), [turn, setTurn] = useState(0), [bpm, setBpm] = useState(null), [when, setWhen] = useState(how || 'rest'), [pick, setPick] = useState(null), all = pulses(), days = daysBack(30), now = today(), points = days.map((d, i) => [i, restOf(d)]).filter(p => p[1]);
  const save = async () => { await addPulse(bpm, when); if (live.phase === 'on') beat(bpm); setAt('list'); setBpm(null); };
  const start = () => { const l = openLens(); l.catch(() => {}); setLens(l); setTurn(turn + 1); setAt('measure'); }, got = n => { setBpm(n); setAt('done'); }, back = html`<button type="button" class="text-btn" onClick=${() => setAt('list')}>Back</button>`;   // start: in the tap, see lens.js
  if (at === 'measure') return html`<${Sheet} title="Heart rate" left=${null}><${Measure} key=${turn} lens=${lens} onDone=${got} onAgain=${start} onWay=${setAt} onStop=${() => setAt('list')} /></${Sheet}>`;
  if (at === 'tap' || at === 'type') return html`<${Sheet} title="Heart rate" left=${back}>${at === 'tap' ? html`<${TapAlong} onDone=${got} />` : html`<${TypeIn} onDone=${got} />`}</${Sheet}>`;
  if (at === 'done') return html`<${Sheet} title="Heart rate" left=${html`<button type="button" class="text-btn" onClick=${() => setAt('list')}>Again</button>`} right=${html`<button type="button" class="text-btn strong" onClick=${save}>Save</button>`}>
    <div class="state c-heart"><div class="figure"><b class="num">${bpm}</b><span class="t-3 dim">beats a minute</span></div></div><${Section} title="When was this?"><${Seg} label="When" value=${when} options=${Object.entries(WHEN)} onChange=${setWhen} /></${Section}><p class="sec-f">${NOTE}</p></${Sheet}>`;
  const last = points.at(-1), read = i => ({ name: barName({ from: days[points[i][0]], to: days[points[i][0]] }, now), big: points[i][1], unit: 'bpm' }), low = Math.min(...points.map(p => p[1])), high = Math.max(...points.map(p => p[1]));
  return html`<${Sheet} title="Heart rate" left=${null} right=${html`<${Done} />`}>
    ${points.length > 0 && html`<section class="card pad c-heart"><${Figure} rest=${{ name: 'At rest', big: last[1], unit: 'bpm', line: points.length > 1 ? `Between ${low} and ${high} in the last 30 days` : shortDay(days[last[0]]) }} read=${pick != null && read(pick)} />
      ${points.length > 1 && html`<${Line} points=${points} trend=${smooth(points, 3)} span=${30} least=${8} tick=${v => fmt(v, 0)} ticks=${dayTicks(days.map(d => ({ from: d, to: d })))} pick=${pick} onPick=${setPick} say=${i => i == null ? `${last[1]} beats a minute` : `${read(i).name}, ${read(i).big} beats a minute`} label="Heart rate at rest over 30 days" />`}</section>`}
    <button type="button" class="btn go wide measure" onClick=${() => { setWhen(how || 'rest'); start(); }}><${Icon} name="heartbeat" w="fill" size=${20} />Measure with the camera</button>
    <div class="list no-cam"><${Row} title="Tap along with your pulse" chev onClick=${() => { setWhen(how || 'rest'); setAt('tap'); }} /><${Row} title="Type it in" chev onClick=${() => { setWhen(how || 'rest'); setAt('type'); }} /></div>
    <p class="sec-f">For your heart rate at rest, sit quietly for five minutes first. ${NOTE}</p>
    ${all.length > 0 && html`<${Section} title="Readings"><div class="list">${all.slice(-30).reverse().map(p => html`<${Swipe} key=${p[0]} onDo=${() => removePulse(p)}><${Row} title=${`${p[1]} bpm`} sub=${`${WHEN[p[2]]}, ${shortDay(dayOf(p[0])).replace(/^[TY]/, c => c.toLowerCase())}`} val=${timeOf(p[0])} /></${Swipe}>`)}</div></${Section}>`}
  </${Sheet}>`;
}
