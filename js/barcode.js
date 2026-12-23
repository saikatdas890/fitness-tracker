/* Reads barcodes from the camera and from photos. The browser's own reader is used where there is one (Chrome on Android).
   Elsewhere ZXing does it in scan-worker.js, which is downloaded the first time it is needed (about 0.4 MB). */
import { readBar } from './pack.js';

/* ---------- finding a barcode in one picture ---------- */
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
async function builtIn() {
  try {
    const can = await BarcodeDetector.getSupportedFormats(); if (!can.includes('ean_13')) return null;
    const eye = new BarcodeDetector({ formats: FORMATS.filter(f => can.includes(f)) });
    return async pic => { const bar = (await eye.detect(pic)).map(x => readBar(x.rawValue, x.format)).find(Boolean); return bar ? { bar, sure: true } : null; };
  } catch { return null; }
}

/* A part of a picture as pixels, no larger than `most` and turned by some degrees.
   ZXing looks along rows and columns, so a tilted code has to be turned upright for it. */
const canvas = document.createElement('canvas');
function pixels(pic, [x, y, w, h], most, degrees) {
  const f = Math.min(1, most / Math.max(w, h)), W = w * f, H = h * f, a = degrees * Math.PI / 180, c = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = Math.round(W * Math.cos(a) + H * Math.sin(a)); canvas.height = Math.round(W * Math.sin(a) + H * Math.cos(a));
  c.fillStyle = '#888'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.translate(canvas.width / 2, canvas.height / 2); c.rotate(a); c.drawImage(pic, x, y, w, h, -W / 2, -H / 2, W, H);
  return c.getImageData(0, 0, canvas.width, canvas.height);
}

/* read(picture, area, most, degrees) resolves to { bar, sure } or null, and throws 'reader' when ZXing can't be loaded.
   One picture at a time. Call stop() when done. */
export function barcodeReader() {
  let eye, worker = null;   // eye: undefined until asked for, null when the browser has none
  const ask = ({ data, width, height }) => new Promise((ok, no) => {
    const fail = e => { e?.preventDefault?.(); worker?.terminate(); worker = null; no(new Error('reader')); };
    worker ??= new Worker(new URL('../scan-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => e.data.fail ? fail() : ok(e.data); worker.onerror = fail;
    worker.postMessage({ data, width, height }, [data.buffer]);
  });
  return {
    async read(pic, area, most, degrees) {
      if (eye === undefined) eye = await builtIn();
      if (eye) try { return await eye(pic); } catch { eye = null; }   // some phones offer it without having it
      const hit = await ask(pixels(pic, area, most, degrees)), bar = readBar(hit.text, hit.format);
      return bar ? { bar, sure: hit.lines >= 3 } : null;
    },
    stop() { worker?.terminate(); worker = null; }
  };
}

/* ---------- photos ---------- */
/* There is only one picture, so look at all of it and closer at its middle, in several sizes and angles,
   and want either a clear read or two that agree. Resolves to '' when there is no barcode */
export async function readPhoto(file, reader) {
  const url = URL.createObjectURL(file), im = new Image(); im.src = url;
  try {
    await im.decode(); const w = im.naturalWidth, h = im.naturalHeight, all = [0, 0, w, h], middle = [w / 4, h / 4, w / 2, h / 2]; let maybe = '';
    for (const [area, most] of [[all, 1600], [middle, 1600], [all, 2400], [all, 1200]]) for (const degrees of [0, 22.5, 45, 67.5]) {
      const hit = await reader.read(im, area, most, degrees);
      if (hit?.sure || (hit && hit.bar === maybe)) return hit.bar; if (hit) maybe = hit.bar;
    }
    return '';
  } catch (e) { if (e.message === 'reader') throw e; return ''; }   // not a picture this browser can open
  finally { URL.revokeObjectURL(url); }
}

/* ---------- camera ---------- */
/* resolves to a stream, or throws 'refused', 'missing' or 'busy' */
export async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('missing');
  try { return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }); }
  catch (e) { throw new Error({ NotAllowedError: 'refused', SecurityError: 'refused', NotFoundError: 'missing', OverconstrainedError: 'missing', NotSupportedError: 'missing' }[e.name] || 'busy'); }
}
const can = track => track?.getCapabilities?.() || {};
export const hasTorch = stream => !!can(stream?.getVideoTracks()[0]).torch;
/* torch on or off; keeps the picture in focus where the phone lets us */
export async function setUp(stream, torch) {
  const track = stream.getVideoTracks()[0], c = can(track), want = { ...(c.torch ? { torch } : {}), ...(c.focusMode?.includes('continuous') ? { focusMode: 'continuous' } : {}) };
  if (Object.keys(want).length) await track.applyConstraints({ advanced: [want] }).catch(() => {});
}

/* the part of the camera picture that the frame shows */
const shown = v => { const f = Math.min(v.videoWidth / v.clientWidth, v.videoHeight / v.clientHeight), w = v.clientWidth * f, h = v.clientHeight * f; return [(v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h]; };
const TURNS = [0, 22.5, 0, 45, 0, 67.5];
/* Watches a playing video for as long as on() is true. Resolves to a barcode that was read twice, since one read can be wrong. */
export async function watch(video, reader, on) {
  for (let i = 0, last = ''; on(); i++) {
    if (video.videoWidth && video.clientWidth) {
      const hit = await reader.read(video, shown(video), 1280, TURNS[i % TURNS.length]);
      if (hit && hit.bar === last) return last; if (hit) last = hit.bar;
    }
    await new Promise(r => setTimeout(r, 70));   // about ten looks a second, to save the battery
  }
}
