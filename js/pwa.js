/* The app as an installed app: working offline (with sw.js), updates, the install button, and photos sent from other apps. */
import { S, emit } from './store.js';
import { toast } from './notify.js';
import { alertBox, sheetOpen } from './sheet.js';
import { keepData } from './files.js';
import { phone } from './phone.js';
import { program } from './trust.js';

const HOUR = 36e5;

/* ---------- installing ---------- */
let prompt = null;   // Chrome's own install dialog, kept for the button in Settings
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; emit(); });
addEventListener('appinstalled', () => { prompt = null; keepData(); emit(); });   // Chrome keeps the data of installed apps when space runs low, if asked

export const iPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);   // iPads say they are Macs
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
/* whether to show an install button: false when already installed, inside the iPhone app, or in a browser that can't */
export const canInstall = () => !phone && !installed() && (!!prompt || iPhone());
/* resolves to true if the person installed it */
export async function install() {
  if (prompt) { const p = prompt; prompt = null; await p.prompt(); const { outcome } = await p.userChoice; emit(); return outcome === 'accepted'; }
  if (iPhone()) await alertBox({
    title: 'Add to Home Screen',
    message: `Tap Share, then “Add to Home Screen”. If you can’t see Share, tap the three dots first.${S.meals.size && !S.demo ? ' The new app starts empty, so save a backup here and restore it there.' : ''}`   // iPhones keep its data apart from the browser's
  });
  return false;
}

/* ---------- offline use and updates ---------- */
let site = null, outdated = false, offered = 0, later = 0, checked = 0;

/* Call once, after the first draw. */
export async function startPwa() {
  if (location.hash !== '#shared') globalThis.caches?.delete('fitness-shared').catch(() => {});   // photos that nobody came for
  if (!isSecureContext || !navigator.serviceWorker || site) return;
  if (installed()) keepData();
  try { site = await navigator.serviceWorker.register(program('sw.js'), { updateViaCache: 'none' }); } catch (e) { console.warn('Offline use is off:', e.message); return; }
  if (!site) return;
  const watch = worker => worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && site.active) offer(); });   // without an active one this is the first visit, not an update
  watch(site.installing); site.addEventListener('updatefound', () => watch(site.installing));
  navigator.serviceWorker.addEventListener('controllerchange', () => { outdated = true; offer(); });   // another window moved to the new version
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; check(); if (Date.now() - offered > HOUR / 6) offer(); });
  offer(); check();
}
/* an installed app can stay open for days, so also look for updates when someone comes back to it */
function check() { if (Date.now() - checked < HOUR) return; checked = Date.now(); site.update().catch(() => { checked = 0; }); }

/* Say that an update is ready, but not over an open sheet or another message, such as one with Undo. */
function offer() {
  clearTimeout(later); if (document.hidden || !(site.waiting || outdated)) return;
  if (sheetOpen() || document.querySelector('.toast')) { later = setTimeout(offer, 1500); return; }
  offered = Date.now(); toast('Update ready', 'Reload', update); later = setTimeout(() => { if (sheetOpen()) offer(); }, 6600);   // a sheet was opened over it, so say it again afterwards
}
/* One tap, one reload, once the new version has taken over. That takes Chrome up to a second. */
function update() {
  const next = site.waiting; if (!next) return location.reload();
  toast('Updating'); setTimeout(() => location.reload(), 5000);   // in case the old version is still busy
  next.addEventListener('statechange', () => { if (next.state !== 'activating') location.reload(); });
  next.postMessage('use-now');
}

/* ---------- photos from Android's share sheet ---------- */
/* sw.js kept them and opened the app at #shared. Returns the files once, then forgets them; [] when there are none.
   They may as well come from a website that posted a form, so nothing is done with them until the person says so. */
export async function takeShared() {
  try {
    if (!await caches.has('fitness-shared')) return [];
    const box = await caches.open('fitness-shared'), files = [];
    for (const key of await box.keys()) { const res = await box.match(key); files.push(new File([await res.arrayBuffer()], decodeURIComponent(res.headers.get('x-name')) || 'photo', { type: res.headers.get('content-type') })); }
    await caches.delete('fitness-shared'); return files;
  } catch { return []; }
}
