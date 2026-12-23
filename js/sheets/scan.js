/* Scan a pack: read its barcode, look the number up, check the values, keep the food. Website only.
   Resolves to the saved food. Only the number is sent, to Open Food Facts, and only when the pack isn't saved here already. */
import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { saveFood } from '../store.js';
import { Sheet } from '../sheet.js';
import { IconBtn, Note, Seg, TextRow } from '../ui.js';
import { byCode, myFoods } from '../foods.js';
import { K, MIC, NAME, UNIT, at } from '../nutrition.js';
import { cx, fmt, touched } from '../util.js';
import { LABEL, barTrouble, doubt, fromFacts, readBar } from '../pack.js';
import { barcodeReader, hasTorch, readPhoto, setUp, watch } from '../barcode.js';
import { openCamera } from '../lens.js';
import { openMyFood } from './index.js';

/* ---------- looking a number up ---------- */
const FACTS = 'https://world.openfoodfacts.org', FIELDS = 'code,product_name,product_name_en,brands,quantity,serving_size,serving_quantity,nutriments';
/* resolves to what fromFacts makes of the answer, null when they don't know the pack; throws 'offline' or 'down' */
async function lookUp(bar) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    const res = await fetch(`${FACTS}/api/v2/product/${bar}.json?fields=${FIELDS}&app_name=calorie-tracker`, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status !== 404 && !res.ok) throw new Error();
    return fromFacts(await res.json(), bar);
  } catch { throw new Error(navigator.onLine ? 'down' : 'offline'); }
  finally { clearTimeout(timer); }
}

/* ---------- the camera ---------- */
const SAY = { start: 'Starting the camera', ask: 'Allow the camera when the browser asks.', aim: 'Point at the barcode', near: 'Move closer until the bars are sharp, or type the number.' };
/* camera: on its way since the tap. When the app was out of sight it is opened again here, which needs no tap once it was allowed */
function Camera({ camera, onBar, onTrouble, onType }) {
  const view = useRef(), stream = useRef(null), first = useRef(camera), [hint, setHint] = useState('start'), [torch, setTorch] = useState(null), live = hint === 'aim' || hint === 'near';   // torch: null when there is none
  useEffect(() => {
    const reader = barcodeReader(); let turn = 0, timers = [];
    const stop = () => { turn++; timers.forEach(clearTimeout); timers = []; stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; setHint('start'); setTorch(null); };
    const later = (ms, job) => timers.push(setTimeout(job, ms));
    async function start() {
      stop(); const mine = turn, on = () => turn === mine; later(1500, () => setHint(h => h === 'start' ? 'ask' : h));
      try {
        const now = first.current || openCamera(); first.current = null; const c = await now, s = c.stream; if (!on()) return c.stop();   // closed while the browser was asking
        stream.current = s; s.getVideoTracks()[0].onended = () => { if (on()) { stop(); onTrouble('busy'); } };
        view.current.srcObject = s; await view.current.play().catch(() => {}); if (!on()) return;
        const light = () => { if (hasTorch(s)) setTorch(t => t ?? false); };
        setHint('aim'); setUp(s, false); light(); later(800, light); later(12000, () => setHint('near'));   // Android knows about the torch a moment later
        const bar = await watch(view.current, reader, on); if (bar && on()) { stop(); navigator.vibrate?.(30); onBar(bar); }
      } catch (e) { if (on()) { stop(); onTrouble(e.message); } }
    }
    const shown = () => document.hidden ? stop() : start();
    shown(); document.addEventListener('visibilitychange', shown);
    return () => { document.removeEventListener('visibilitychange', shown); stop(); reader.stop(); };
  }, []);
  const flip = () => { setUp(stream.current, !torch); setTorch(!torch); };
  return html`<div class="lens"><video ref=${view} class=${live && 'on'} muted playsinline aria-label="Camera view"></video>
      ${torch != null && html`<${IconBtn} icon="flashlight" w=${torch ? 'fill' : 'regular'} size=${20} label="Torch" aria-pressed=${torch} onClick=${flip} />`}</div>
    <p class="aim dim" role="status">${SAY[hint]}</p>
    <button type="button" class="btn small type" onClick=${onType}>Type the number instead</button>`;
}

/* ---------- the other steps ---------- */
/* one message in the middle and every way on from it: [label, what to do] */
const Stuck = ({ title, body, acts }) => html`<div class="state"><div role="alert"><h3 class="t-3">${title}</h3><p class="dim">${body}</p></div>
  <div class="acts">${acts.map(([label, go], i) => html`<button type="button" key=${label} class=${cx('btn wide', !i && 'go')} onClick=${go}>${label}</button>`)}</div></div>`;

function Type({ first, onBar }) {
  const [text, set] = useState(first), [bad, setBad] = useState(''), box = useRef(), n = text.replace(/\D/g, '').length;
  useEffect(() => { box.current.querySelector('input').focus({ preventScroll: true }); }, []);
  const go = e => {
    e.preventDefault(); const why = barTrouble(text); if (!why) return onBar(readBar(text));
    setBad(why === 'length' ? `A barcode has 8, 12 or 13 digits. This has ${n}.` : 'One of the digits doesn’t fit. Compare them with the pack.');
  };
  return html`<form id="bar" ref=${box} onSubmit=${go} autocomplete="off" novalidate><div class="list"><${TextRow} label="Barcode" value=${text} placeholder="8 901234 567890" inputmode="numeric" enterkeyhint="search" maxlength="20" aria-invalid=${!!bad} aria-describedby="bar-note" onInput=${x => { set(x); setBad(''); }} /></div>
    <p id="bar-note" class=${bad ? 'wrong' : 'sec-f'} role=${bad && 'alert'}>${bad || 'The number under the bars.'}</p></form>`;
}

const MICRO = MIC.map(m => m[0]).filter(k => k !== 'fib');
/* what they know about the pack, laid out like its label so the two can be compared */
function Found({ food, drink, onAgain }) {
  const [per, setPer] = useState(100), whole = drink ? '100 ml' : '100 g', f = per === 100 ? 1 : food.ug / 100, has = food.label.has, ask = doubt(food);
  const missing = MICRO.filter(k => !has.includes(k)).length, keys = [...LABEL, ...K.filter(k => !LABEL.includes(k))].filter(k => has.includes(k));
  return html`<div class="food-h"><h3 class="t-2">${food.n}</h3>${food.brand && html`<p>${food.brand}</p>`}<p class="t-sub dim">From <a href=${`${FACTS}/product/${food.bar}`} target="_blank" rel="noopener noreferrer">Open Food Facts</a></p></div>
    <div class="stack">${ask && html`<${Note} icon="question">${ask.text}</${Note}>`}
      ${food.u !== '100 g' ? html`<${Seg} label="Values for" value=${per} options=${[[100, whole], [1, `1 ${food.u}, ${fmt(food.ug)} ${drink ? 'ml' : 'g'}`]]} onChange=${setPer} />` : html`<h4 class="cap">In ${whole}</h4>`}
      <div class="list facts">${keys.map(k => html`<div class="row" key=${k}><span class="main">${NAME[k]}</span><span class="val num"><b>${fmt(food.v[at[k]] * f, k === 'kcal' ? 0 : 1)}</b> ${UNIT[k]}</span></div>`)}</div></div>
    <p class="sec-f">${missing > 0 && `${missing < MICRO.length ? 'Other vitamins' : 'Vitamins'} and minerals are not listed for this pack, so they stay unknown. `}Open Food Facts is open data under the ODbL licence, and anyone can correct it.</p>
    <button type="button" class="btn small type" onClick=${onAgain}>Scan again</button>`;
}

/* ---------- the sheet ---------- */
const TITLE = { type: 'Type the number', found: 'Compare with the pack' };
const touch = () => matchMedia('(pointer: coarse)').matches;

export function ScanSheet({ close, camera: first }) {
  const [now, set] = useState({ at: touched() ? 'camera' : 'tap', bar: '' }), file = useRef(), alive = useRef(true), busy = useRef(false), cam = useRef(first), { at: step, bar, got } = now;
  useEffect(() => () => { alive.current = false; }, []);
  const go = (at, more) => { if (alive.current) set(s => ({ ...s, ...more, at })); };

  async function find(bar) {
    const mine = myFoods().find(f => f.bar && readBar(f.bar) === bar); if (mine) return close(mine);
    go('look', { bar });
    try { const got = await lookUp(bar); go(!got ? 'none' : got.ready ? 'found' : 'part', { got }); } catch (e) { go(e.message); }
  }
  async function photo(e) {
    const f = e.currentTarget.files[0], reader = barcodeReader(); e.currentTarget.value = ''; if (!f) return; go('photo');
    try { const bar = await readPhoto(f, reader); bar ? find(bar) : go('blank'); } catch { go('reader'); } finally { reader.stop(); }
  }
  /* one at a time: a double tap must not save twice */
  const once = job => async () => { if (busy.current) return; busy.current = true; const food = await job(); busy.current = false; if (food) close(byCode.get(food.code) || food); };
  const use = once(() => saveFood(got.food)), edit = once(() => openMyFood({ food: got.food })), write = once(() => openMyFood({ bar }));

  const look = () => { cam.current = openCamera(); cam.current.catch(() => {}); go('camera'); };   // in the tap, see lens.js
  const camera = ['Try the camera again', look], type = ['Type the number', () => go('type', { bar: '' })], add = ['Add from the pack', write], retry = ['Try again', () => find(bar)], scan = ['Scan again', look];
  const pick = [touch() ? 'Take a photo of the barcode' : 'Choose a photo of the barcode', () => file.current.click()];
  const STUCK = {
    tap: ['Ready to scan', 'The camera starts when you tap, so that no website can switch it on.', [['Start the camera', look], type]],
    refused: ['The camera is off', 'Allow it for this site in the browser’s settings, or go on without it.', [type, pick, camera]],
    missing: ['No camera found', 'Type the number under the bars, or use a photo of them.', [type, pick]],
    busy: ['The camera is not available', 'Another app may be using it. Close that app and try again, or go on without it.', [camera, type, pick]],
    reader: ['The barcode reader could not be loaded', 'Check your connection and try again, or type the number.', [camera, type]],
    blank: ['No barcode in that photo', 'Go close enough for the bars to be sharp, with light on them.', [pick, type]],
    none: ['Not in Open Food Facts', 'Add it from the pack once and it will be found next time.', [add, scan]],
    part: [got?.food.n || got?.food.brand || 'Almost there', `Open Food Facts has no ${got?.food.n ? 'calories' : 'name'} for this pack. Add what is missing from the label.`, [['Fill in the rest', edit], scan]],
    offline: ['You are offline', 'This pack can’t be looked up now. Add it yourself, or try again later.', [add, retry]],
    down: ['Open Food Facts can’t be reached', 'Check your connection and try again, or add the food yourself.', [retry, add]],
    here: ['Scanning works on the website', 'Packs are looked up on the internet, which can’t be reached from here.', [add]]
  }[step];

  return html`<${Sheet} auto title=${TITLE[step] || 'Scan a barcode'} left=${step === 'type' ? html`<button type="button" class="text-btn" onClick=${look}>Back</button>` : undefined} right=${step === 'found' && html`<button type="button" class="text-btn" onClick=${edit}>Edit</button>`}
      foot=${step === 'found' ? html`<button type="button" class="btn go wide" onClick=${use}>Use this food</button>` : step === 'type' && html`<button type="submit" form="bar" class="btn go wide">Look it up</button>`}>
    <input ref=${file} type="file" accept="image/*" capture="environment" hidden onChange=${photo} />
    ${step === 'camera' && html`<${Camera} camera=${cam.current} onBar=${find} onTrouble=${why => go(why)} onType=${() => go('type', { bar: '' })} />`}
    ${step === 'type' && html`<${Type} first=${bar} onBar=${find} />`}
    ${['look', 'photo'].includes(step) && html`<div class="state"><span class="spin" aria-hidden="true"></span><p class="t-head" role="status">${step === 'look' ? 'Looking it up' : 'Reading the photo'}</p>${step === 'look' && html`<p class="dim num">${bar}</p>`}</div>`}
    ${step === 'found' && html`<${Found} ...${got} onAgain=${look} />`}
    ${STUCK && html`<${Stuck} key=${step} title=${STUCK[0]} body=${STUCK[1]} acts=${STUCK[2]} />`}
  </${Sheet}>`;
}
