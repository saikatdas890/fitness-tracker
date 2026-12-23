/* Heart rate: read it from a fingertip over the camera, or type it in, and see how it was. */
import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { useStore, pulses, addPulse, removePulse, restOf } from '../store.js';
import { Icon, Section, Seg, Swipe, Row, Ring } from '../ui.js';
import { Sheet, Done } from '../sheet.js';
import { today, daysBack, fmt, touched } from '../util.js';
import { pulseReader } from '../pulse.js';
import { timeOf, dayOf } from '../move.js';
import { shortDay } from '../activity.js';
import { Figure, Line, dayTicks } from '../charts.js';
import { smooth, barName } from '../insights.js';
import { live, beat } from '../live.js';

const WHEN = { rest: 'At rest', after: 'After activity', '': 'Other' };
const NOTE = 'An estimate for your own interest, not a medical reading. If your heartbeat worries you, or you feel unwell, see a doctor.';

/* the back camera with its light on, looked at 30 times a second */
async function lens() {
  if (!navigator.mediaDevices?.getUserMedia) throw { name: 'NotFoundError' };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } } }), [track] = stream.getVideoTracks();
  const light = async () => { try { if (track.getCapabilities?.().torch) { await track.applyConstraints({ advanced: [{ torch: true }] }); return true; } } catch {} return false; };
  return { stream, light: await light(), stop: () => stream.getTracks().forEach(t => t.stop()) };
}
const WHY = { NotAllowedError: 'The camera is off for this app. Allow it in your settings, then try again.', NotFoundError: 'There is no camera here that can be used.', NotReadableError: 'Another app is using the camera. Close it, then try again.' };

function Measure({ onDone, onStop }) {
  const video = useRef(), [now, setNow] = useState(null), [trouble, setTrouble] = useState(''), [light, setLight] = useState(true);
  useEffect(() => {
    let cam = null, gone = false, id = 0; const reader = pulseReader(), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = 32; let drawn = 0;
    const frame = (_, meta) => {
      if (gone) return; const v = video.current, t = meta?.mediaTime != null ? meta.mediaTime * 1000 : performance.now(); id = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(frame) : requestAnimationFrame(() => frame()); if (!v.videoWidth) return;
      x.drawImage(v, 0, 0, 32, 32); const p = x.getImageData(0, 0, 32, 32).data; let r = 0, g = 0, b = 0; for (let i = 0; i < p.length; i += 4) { r += p[i]; g += p[i + 1]; b += p[i + 2]; } const n = p.length / 4, s = reader.add(r / n, g / n, b / n, t);
      if (s.done) { gone = true; navigator.vibrate?.(60); onDone(s.bpm); return; } if (performance.now() - drawn > 120) { drawn = performance.now(); setNow({ ...s }); }
    };
    lens().then(async l => { cam = l; if (gone) return l.stop(); setLight(l.light); const v = video.current; v.srcObject = l.stream; await v.play().catch(() => {}); frame(); }).catch(e => { console.warn(e); setTrouble(WHY[e.name] || 'The camera could not be opened.'); });
    return () => { gone = true; cam?.stop(); video.current?.cancelVideoFrameCallback?.(id); cancelAnimationFrame(id); };
  }, []);
  if (trouble) return html`<div class="state"><p class="t-3">${trouble}</p><button type="button" class="btn small" onClick=${onStop}>Close</button></div>`;
  const on = now?.finger, part = on ? Math.min(1, now.secs / 15) : 0, wave = now?.wave || [];
  return html`<div class="state pulse c-heart"><video ref=${video} class="pulse-eye" playsinline muted></video>
    <div class="beat"><${Ring} value=${part} of=${1} size=${210} width=${10} good /><div>${on && now.bpm ? html`<b class="num">${now.bpm}</b><span>bpm</span>` : html`<${Icon} name="heartbeat" w="fill" size=${54} />`}</div></div>
    <svg class="wave" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">${on && wave.length > 1 && html`<path d=${wave.map((v, i) => `${i ? 'L' : 'M'}${(i / (wave.length - 1) * 300).toFixed(1)} ${(30 + v * 26).toFixed(1)}`).join('')} />`}</svg>
    <p class="t-3" role="status">${!on ? 'Cover the back camera with a fingertip' : now.secs > 24 ? 'Press a little more lightly' : 'Hold still'}</p>
    <p class="dim">${!on ? light ? 'Cover the lens and the light next to it. The light can get warm.' : 'This browser can’t turn on the light, so stay where it is bright.' : 'It takes about 15 seconds.'}</p>
    <button type="button" class="text-btn" onClick=${onStop}>Cancel</button></div>`;
}

export function PulseSheet({ measure, how }) {
  useStore();
  const [at, setAt] = useState(measure && touched() ? 'measure' : 'list'), [bpm, setBpm] = useState(null), [when, setWhen] = useState(how || 'rest'), [pick, setPick] = useState(null), all = pulses(), days = daysBack(30), now = today(), points = days.map((d, i) => [i, restOf(d)]).filter(p => p[1]);
  const save = async () => { await addPulse(bpm, when); if (live.phase === 'on') beat(bpm); setAt('list'); setBpm(null); };
  if (at === 'measure') return html`<${Sheet} title="Heart rate" left=${null}><${Measure} onDone=${n => { setBpm(n); setAt('done'); }} onStop=${() => setAt('list')} /></${Sheet}>`;
  if (at === 'done') return html`<${Sheet} title="Heart rate" left=${html`<button type="button" class="text-btn" onClick=${() => setAt('measure')}>Again</button>`} right=${html`<button type="button" class="text-btn strong" onClick=${save}>Save</button>`}>
    <div class="state c-heart"><div class="figure"><b class="num">${bpm}</b><span class="t-3 dim">beats a minute</span></div></div><${Section} title="When was this?"><${Seg} label="When" value=${when} options=${Object.entries(WHEN)} onChange=${setWhen} /></${Section}><p class="sec-f">${NOTE}</p></${Sheet}>`;
  const last = points.at(-1), read = i => ({ name: barName({ from: days[points[i][0]], to: days[points[i][0]] }, now), big: points[i][1], unit: 'bpm' }), low = Math.min(...points.map(p => p[1])), high = Math.max(...points.map(p => p[1]));
  return html`<${Sheet} title="Heart rate" left=${null} right=${html`<${Done} />`}>
    ${points.length > 0 && html`<section class="card pad c-heart"><${Figure} rest=${{ name: 'At rest', big: last[1], unit: 'bpm', line: points.length > 1 ? `Between ${low} and ${high} in the last 30 days` : shortDay(days[last[0]]) }} read=${pick != null && read(pick)} />
      ${points.length > 1 && html`<${Line} points=${points} trend=${smooth(points, 3)} span=${30} least=${8} tick=${v => fmt(v, 0)} ticks=${dayTicks(days.map(d => ({ from: d, to: d })))} pick=${pick} onPick=${setPick} say=${i => i == null ? `${last[1]} beats a minute` : `${read(i).name}, ${read(i).big} beats a minute`} label="Heart rate at rest over 30 days" />`}</section>`}
    <button type="button" class="btn go wide measure" onClick=${() => { setWhen(how || 'rest'); setAt('measure'); }}><${Icon} name="heartbeat" w="fill" size=${20} />Measure with the camera</button>
    <p class="sec-f">For your heart rate at rest, sit quietly for five minutes first. ${NOTE}</p>
    ${all.length > 0 && html`<${Section} title="Readings"><div class="list">${all.slice(-30).reverse().map(p => html`<${Swipe} key=${p[0]} onDo=${() => removePulse(p)}><${Row} title=${`${p[1]} bpm`} sub=${`${WHEN[p[2]]}, ${shortDay(dayOf(p[0])).replace(/^[TY]/, c => c.toLowerCase())}`} val=${timeOf(p[0])} /></${Swipe}>`)}</div></${Section}>`}
  </${Sheet}>`;
}
