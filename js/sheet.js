/* Sheets, alerts and toasts. Each one is a native modal <dialog>, so focus stays inside, Escape works,
   and the Android back gesture closes the top sheet instead of leaving the app.

     const food = await openSheet(FoodPicker, { slot });       resolves with whatever the sheet passes to close()
     if (await confirm({ title: 'Delete this meal?', ok: 'Delete', bad: true })) ...
     const pick = await choose({ title: 'Lunch', options: [{ label: 'Copy to today', value: 'copy' }] });   */
import { html, createContext, useContext, useLayoutEffect, useRef, useState } from './vendor/preact.js';
import { calm, cx } from './util.js';
import { onToast } from './notify.js';

const Ctx = createContext({ close() {}, closing: false, over: () => false });
const SETTLE = 300;   // ms. The second tap of a double tap must not open a sheet twice, close it again, or press what has just arrived under the finger
let stack = [], count = 0, redraw = () => {};
const held = e => { if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target.closest('button')) e.preventDefault(); };   // holding a key down is one press

export function openSheet(Comp, props = {}) {
  const now = performance.now(); if (stack.some(s => s.Comp === Comp && !s.closing && now - s.born < SETTLE)) return Promise.resolve();
  return new Promise(done => { stack = [...stack, { key: ++count, Comp, props, done, closing: false, born: now }]; redraw(); });
}
export const sheetOpen = () => stack.some(s => !s.closing);
export const closeSheets = () => stack.forEach(s => shut(s));
function shut(s, value) {
  if (s.closing) return; s.closing = true; s.done(value); redraw(); move();
  setTimeout(() => { stack = stack.filter(x => x !== s); redraw(); }, calm() ? 0 : 290);
}
export function Sheets() {
  const [, turn] = useState(0); redraw = () => turn(n => n + 1);
  return stack.map(s => html`<${Ctx.Provider} key=${s.key} value=${{ key: s.key, close: v => shut(s, v), closing: s.closing, over: () => s.closing }}><${s.Comp} ...${s.props} close=${v => shut(s, v)} /></${Ctx.Provider}>`);
}

const tooSoon = (e, born) => { if (performance.now() - born < SETTLE) { e.stopPropagation(); e.preventDefault(); } };

/* The frame every sheet uses.
   label         what screen readers call the sheet, when the title is more than text
   left, right   buttons in the title bar; left is "Cancel" unless given, pass null for none
   foot          a bar pinned to the bottom, for the main action
   auto          as tall as its content instead of nearly full height
   reads         the content is only text, so let the keyboard scroll it
   onDismiss     runs when the person cancels, swipes down, presses Escape or goes back; return false to stay open */
export function Sheet({ title, label = title, left, right, foot, auto, reads, onDismiss, children, class: c }) {
  const { close, closing, over } = useContext(Ctx), ref = useRef(), drag = useRef(null), born = useRef(performance.now());
  useLayoutEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => { if (d.open) d.close(); }; }, []);
  const dismiss = async () => { const ok = onDismiss ? await onDismiss() : true; if (ok === false) return false; close(); return true; };
  const settle = () => { const d = ref.current; if (!d) return; d.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)'; d.style.transform = ''; setTimeout(() => { if (d) d.style.transition = ''; }, 300); };
  const grab = {
    onPointerDown(e) { if (e.button || innerWidth >= 1000 || e.target.closest('button,a,input,select')) return; drag.current = { y: e.clientY, at: e.timeStamp, dy: 0, v: 0 }; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove(e) { const s = drag.current; if (!s) return; const dy = Math.max(0, e.clientY - s.y); s.v = (dy - s.dy) / Math.max(1, e.timeStamp - s.at); s.dy = dy; s.at = e.timeStamp; ref.current.style.transition = 'none'; ref.current.style.transform = `translateY(${dy}px)`; },
    async onPointerUp() {
      const s = drag.current; drag.current = null; if (!s) return;
      if (s.dy > 140 || (s.dy > 24 && s.v > .5)) { const d = ref.current; if (onDismiss) { settle(); await dismiss(); } else { d.style.transition = d.style.transform = ''; d.classList.add('closing'); close(); } } else settle();
    },
    onPointerCancel() { drag.current = null; settle(); }
  };
  const early = e => { if (over()) { e.stopPropagation(); e.preventDefault(); } else if (e.detail) tooSoon(e, born.current); };   // nothing more once it closes; detail is 0 for a key press
  const outside = e => { if (e.target !== ref.current) return; const r = ref.current.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) dismiss(); };
  return html`<dialog ref=${ref} class=${cx('sheet', auto && 'auto', closing && 'closing', c)} aria-label=${label} onCancel=${e => { if (e.target !== ref.current) return; e.preventDefault(); dismiss(); }} onClose=${e => { if (e.target === ref.current) close(); }} onClickCapture=${early} onClick=${outside} onKeyDownCapture=${held}>
    <div class="sheet-bar" ...${grab}><span>${left === undefined ? html`<button type="button" class="text-btn" onClick=${dismiss}>Cancel</button>` : left}</span>${title ? html`<h2 tabindex="-1" autofocus>${title}</h2>` : html`<span tabindex="-1" autofocus></span>`}<span>${right}</span></div>
    <div class="sheet-body" tabindex=${reads ? 0 : undefined}>${children}</div>${foot && html`<div class="sheet-foot">${foot}</div>`}<${Toast} />
  </dialog>`;
}
/* "Done" button for sheets where every change is already saved */
export const Done = ({ label = 'Done' }) => { const { close } = useContext(Ctx); return html`<button type="button" class="text-btn strong" onClick=${() => close()}>${label}</button>`; };

/* Buttons do nothing for the first moment, so a key or a finger that is still down can't answer. When something would be lost, Cancel has the focus. */
function Alert({ title, message, options, close }) {
  const ref = useRef(), born = useRef(performance.now()), safe = options.some(o => o.bad); useLayoutEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => { if (d.open) d.close(); }; }, []);
  return html`<dialog ref=${ref} class="alert" role="alertdialog" aria-label=${title} aria-describedby="alert-text" onCancel=${e => { e.preventDefault(); close(); }} onClose=${() => close()} onClickCapture=${e => tooSoon(e, born.current)} onKeyDownCapture=${held}>
    <h2 class="t-head">${title}</h2><p id="alert-text">${message}</p><div class="acts">${options.map(o => html`<button type="button" class=${cx('btn', o.go && 'go', o.bad && 'bad')} autofocus=${safe ? !o.bad : !!o.go} onClick=${() => close(o.value)}>${o.label}</button>`)}</div></dialog>`;
}
export const confirm = ({ title, message, ok = 'OK', cancel = 'Cancel', bad }) => openSheet(Alert, { title, message, options: [{ label: ok, value: true, go: !bad, bad }, { label: cancel, value: false }] });
export const alertBox = ({ title, message, ok = 'OK' }) => openSheet(Alert, { title, message, options: [{ label: ok, value: true, go: true }] });

function Choices({ title, options, foot, close }) {
  return html`<${Sheet} title=${title} auto><div class="list">${options.filter(Boolean).map(o => html`<button type="button" class=${cx('row', o.bad ? 'bad' : 'tint')} onClick=${() => close(o.value)}>${o.label}</button>`)}</div>${foot && html`<p class="sec-f">${foot}</p>`}</${Sheet}>`;
}
export const choose = ({ title, options, foot }) => openSheet(Choices, { title, options, foot });

/* A modal dialog covers and disables whatever is outside it, so every sheet has a place for messages too.
   A message shows where it was given; when that sheet closes, on what is under it. */
let note = null, fades = 0; const places = new Set();
const top = () => stack.findLast(s => !s.closing && s.Comp !== Alert)?.key, shows = k => k === undefined || stack.some(s => s.key === k && !s.closing);
const move = () => places.forEach(f => f()), stay = () => clearTimeout(fades);   // it stays while someone is on it
const fade = () => { stay(); if (note) fades = setTimeout(() => say(null), note.label ? 6500 : 3200); };
function say(t) { note = t && { ...t, at: performance.now(), on: top() }; move(); fade(); }
onToast(say);

export function Toast() {
  const [, turn] = useState(0), { key } = useContext(Ctx), t = note && key === (shows(note.on) ? note.on : top()) && note;
  useLayoutEffect(() => { const f = () => turn(n => n + 1); places.add(f); return () => places.delete(f); }, []);
  return html`<div role="status" aria-live="polite">${t && html`<div class=${cx('toast', performance.now() - t.at > 400 && 'still')} key=${t.id} onPointerEnter=${e => { if (e.pointerType === 'mouse') stay(); }} onPointerLeave=${fade} onFocusIn=${stay} onFocusOut=${fade}><span>${t.msg}</span>${t.label && html`<button type="button" onClick=${() => { say(null); t.fn?.(); }}>${t.label}</button>`}</div>`}</div>`;
}
