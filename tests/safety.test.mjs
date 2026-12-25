/* What keeps strangers out: the page's own rules, links, and where keys are kept. The attacks themselves are tried in a real browser, not here. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), read = p => readFileSync(join(ROOT, p), 'utf8'), PAGE = read('index.html');
const own = (dir = 'js', out = ['standalone.js', 'sw.js', 'scan-worker.js', 'vision-worker.js']) => { for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) if (e.isDirectory()) { if (e.name !== 'vendor') own(`${dir}/${e.name}`, out); } else out.push(`${dir}/${e.name}`); return out; };

test('the page allows only what the app needs', () => {
  const rules = Object.fromEntries(PAGE.match(/Content-Security-Policy" content="([^"]+)"/)[1].split(';').map(r => r.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  assert.deepEqual(rules['default-src'], ["'none'"]); for (const k of ['script-src', 'style-src', 'worker-src', 'font-src', 'manifest-src']) assert.deepEqual(rules[k], ["'self'"], k);
  for (const k of ['base-uri', 'form-action']) assert.deepEqual(rules[k], ["'none'"], k); assert.deepEqual(rules['require-trusted-types-for'], ["'script'"]);
  assert.deepEqual(rules['connect-src'].filter(x => x !== "'self'").sort(), ['https://api.anthropic.com', 'https://generativelanguage.googleapis.com', 'https://tiles.openfreemap.org', 'https://world.openfoodfacts.org']); assert.ok(!rules['img-src'].some(x => /^http|\*/.test(x)));
  assert.ok(!/unsafe|\*/.test(PAGE.match(/Content-Security-Policy[^>]+/)[0])); assert.ok(PAGE.indexOf('Content-Security-Policy') < PAGE.search(/<(script|link)/), 'it stands before anything it applies to');
  assert.ok(!/<style|\sstyle=|\son\w+=|<script(?![^>]*\ssrc=)|https?:\/\/[^"]*\.js/.test(PAGE), 'nothing written into the page itself, and no scripts from elsewhere');
});
test('no text becomes a program or a part of the page', () => {
  const found = []; for (const f of own()) for (const [m] of read(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(?:inner|outer)HTML|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write|\beval\(|new Function|srcdoc|javascript:|setAttribute\('on|createContextualFragment|DOMParser|new Worker\((?!program|PROGRAM)|importScripts/g)) found.push(`${f}: ${m}`);
  assert.deepEqual(found, ['js/trust.js: DOMParser']);
});
test('only this app’s own programs are started', async () => {
  const { program, mapRules } = await import('../js/trust.js'); for (const name of ['sw.js', 'scan-worker.js']) assert.equal(program(name), new URL(`../${name}`, import.meta.url).href);
  for (const bad of ['https://evil.example/sw.js', '//evil.example/sw.js', 'js/app.js', 'data:text/javascript,1', 'blob:https://x/1', '../sw.js', 'sw.js?x', 'constructor']) assert.throws(() => program(bad), TypeError, bad); assert.throws(() => mapRules.createHTML('<b>'), TypeError);
});
test('a link can open a screen and nothing else', () => {
  const app = read('js/app.js'); assert.match(app, /act = Object\.hasOwn\(acts, name\) && acts\[name\]/, '#__proto__ and #constructor are not screens'); assert.match(app, /openPhoto\(\{ files, ask: true \}\)/, 'photos from elsewhere wait for a tap');
  assert.match(read('js/sheets/scan.js'), /touched\(\) \? 'camera' : 'tap'/); for (const f of own()) if (f !== 'js/lens.js') assert.ok(!/getUserMedia\(/.test(read(f)), `${f}: cameras are only opened in lens.js`);
  const index = read('js/sheets/index.js'); assert.match(index, /if \(!touched\(\)\) return sheet\(props\); const camera = turnOn\(\);/, 'only a tap opens one'); assert.match(index, /openScan = withCamera\(/); assert.match(index, /openPulse = .*withCamera\(pulse, openLens\)/); assert.ok(!/=> \{?\s*openLens\(\)|await openLens/.test(read('js/sheets/pulse.js').replace(/const start = [^\n]*/, '')), 'and nothing later'); assert.match(read('js/boot.js'), /self !== top/);
  for (const f of own()) for (const [a] of read(f).matchAll(/<a\b[^>]*target=[^>]*>/g)) assert.match(a, /rel="noopener/, `${f}: ${a}`);
});

/* ---------- keys: standalone.js in a small stand-in for a browser ---------- */
const KEY = 'sk-ant-api03-not-a-real-key-at-all', OTHER = 'AIza-not-a-real-key-either-0123456789';
function browser() {
  const disk = new Map(), local = new Map(), windows = new Set(), box = m => ({ getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });
  const later = f => setImmediate(f), indexedDB = {
    open(name) {
      const r = {}; later(() => {
        const isNew = !disk.has(name); if (isNew) disk.set(name, new Map()); const kv = disk.get(name), ask = f => { const q = {}; later(() => { q.result = f(); q.onsuccess?.(); }); return q; };
        r.result = { createObjectStore() {}, close() {}, transaction() { const t = {}; let n = 0; const run = f => { n++; const q = ask(f); setTimeout(() => { if (!--n) t.oncomplete?.(); }, 3); return q; }; t.objectStore = () => ({ get: k => run(() => kv.get(k)), put: (v, k) => run(() => { kv.set(k, structuredClone(v)); }), delete: k => run(() => { kv.delete(k); }) }); return t; } };
        let stopped = false; r.transaction = { abort() { stopped = true; } }; if (isNew) r.onupgradeneeded?.(); if (!stopped) return r.onsuccess?.(); disk.delete(name); r.error = new Error('aborted'); r.onerror?.();
      }); return r;
    }, deleteDatabase: name => disk.delete(name)
  };
  /* a window: runs standalone.js, and gives back what the app sees */
  const open = async (session = new Map()) => {
    const w = { sessionStorage: box(session), localStorage: box(local) }, talk = class { constructor() { windows.add(this); } postMessage(data) { for (const o of windows) if (o !== this) later(() => o.onmessage?.({ data })); } }; w.window = w; const real = globalThis.trustedTypes;
    new Function('window', 'sessionStorage', 'localStorage', 'indexedDB', 'BroadcastChannel', 'globalThis', read('standalone.js'))(w, w.sessionStorage, w.localStorage, indexedDB, talk, { trustedTypes: real }); await w.readers.open; return w.readers;
  };
  const plain = async () => { const out = [...local].flat(); const seen = x => x instanceof ArrayBuffer ? new TextDecoder('latin1').decode(x) : ArrayBuffer.isView(x) ? seen(x.slice().buffer) : x && typeof x === 'object' && !(x instanceof CryptoKey) ? Object.values(x).map(seen).join() : String(x); for (const kv of disk.values()) for (const v of kv.values()) out.push(seen(v)); return out.join('\n'); };
  return { open, disk, local, plain };
}
const wait = ms => new Promise(ok => setTimeout(ok, ms));
test('a remembered key is there the next time, and nowhere as plain text', async () => {
  const b = browser(), one = await b.open(); assert.equal(one.keys.claude.get(), ''); assert.equal(b.disk.size, 0, 'nothing is made for people without a key'); assert.equal(await one.keys.claude.set(KEY, true), true); assert.equal(await one.keys.gemini.set(OTHER, true), true);
  assert.ok(!(await b.plain()).includes(KEY.slice(7, 20)) && !(await b.plain()).includes(OTHER.slice(0, 12))); assert.equal(b.disk.get('fitness-keys').get('lock').extractable, false); await assert.rejects(crypto.subtle.exportKey('raw', b.disk.get('fitness-keys').get('lock')));
  const two = await b.open(); assert.equal(two.keys.claude.get(), KEY); assert.equal(two.keys.gemini.get(), OTHER);
  await two.keys.claude.clear(); await wait(60); assert.equal(one.keys.claude.get(), '', 'removed in one window, gone in all'); assert.equal((await b.open()).keys.claude.get(), ''); assert.equal((await b.open()).keys.gemini.get(), OTHER);
  await two.forget(); assert.equal(b.disk.has('fitness-keys'), false); assert.equal((await b.open()).keys.gemini.get(), '');
});
test('a key that should not be remembered is gone with the window, and takes the remembered one with it', async () => {
  const b = browser(), one = await b.open(); await one.keys.gemini.set(OTHER, true); await one.keys.gemini.set(OTHER + 'x', false); assert.equal(one.keys.gemini.get(), OTHER + 'x'); assert.equal((await b.open()).keys.gemini.get(), ''); assert.equal([...b.local.keys()].join(), '');
});
test('keys that earlier versions kept as plain text are locked away', async () => {
  const b = browser(); b.local.set('ft-api-key', KEY); b.local.set('ft-gemini-key', OTHER); b.local.set('ft-reader', 'claude'); const one = await b.open(); assert.equal(one.keys.claude.get(), KEY); assert.equal(one.keys.gemini.get(), OTHER); assert.equal(one.get(), 'claude');
  assert.ok(!(await b.plain()).includes(KEY)); assert.deepEqual([...b.local.keys()], ['ft-reader']); assert.equal((await b.open()).keys.claude.get(), KEY); assert.equal((await b.open()).keys.gemini.get(), OTHER);
  const c = browser(), session = new Map([['ft-api-key', KEY]]); assert.equal((await c.open(session)).keys.claude.get(), KEY); assert.equal(session.size, 0); assert.equal((await c.open()).keys.claude.get(), '', 'it was only meant for one tab');
});
