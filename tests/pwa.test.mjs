/* Offline use, updates, installing and shared photos, without a browser: sw.js runs here against made-up caches and a made-up network. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import vm from 'node:vm';
import { ROOT, block, scan, written } from '../tools/build_sw.mjs';

const read = path => readFileSync(join(ROOT, path), 'utf8');
const SW = read('sw.js'), PAGE = read('index.html'), APP = read('js/app.js'), MANIFEST = JSON.parse(read('manifest.webmanifest'));
const plain = url => url.replace(/[?#].*/, '');

/* ---------- the list of files ---------- */
test('sw.js lists the files as they are now', () => {
  assert.ok(written(SW) === block(scan()), 'sw.js is out of date. Run: node tools/build_sw.mjs');
});

test('every file the app loads exists and is kept for offline use', () => {
  const { files, later } = scan(), seen = new Set(), wrong = [], todo = [];
  const uses = (from, url, base = dirname(from)) => { if (/^(data:|https?:|#)/.test(url)) return; todo.push([normalize(join(base, plain(url))), from]); };
  for (const [, url] of PAGE.matchAll(/<(?:link|script)\b[^>]*?(?:href|src)="([^"]+)"/g)) uses('index.html', url);
  while (todo.length) {
    const [path, from] = todo.pop(); if (seen.has(path)) continue; seen.add(path);
    if (!files[path] && !later[path]) { wrong.push(`${path}, from ${from}`); continue; }
    const text = /\.(js|mjs|css)$/.test(path) && !/vendor\/|ort\.mjs$/.test(path) ? read(path).replace(/\/\*[\s\S]*?\*\//g, '') : '';
    if (path.endsWith('.css')) for (const [, url] of text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) uses(path, url);
    for (const [, url] of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g)) uses(path, url);
    for (const [, url] of text.matchAll(/(?:new Worker|loadFoods)\(\s*['"]([^'"]+)['"]/g)) uses(path, url, '.');   // these start from the page's address
    for (const [, url] of text.matchAll(/new URL\(\s*['"]([\w./-]+\.\w+)['"]\s*,\s*import\.meta\.url/g)) uses(path, url);
  }
  assert.deepEqual(wrong, []);
  assert.ok(seen.has('js/sheets/add.js') && seen.has('fonts/inter.woff2') && seen.has('vision/ort.mjs') && seen.has('foods.json'), 'the search itself works');
});

test('the page and the app ask for the food list at one address, so it is downloaded once', () => {
  assert.equal(PAGE.match(/href="(foods\.json[^"]*)"/)[1], APP.match(/loadFoods\('([^']+)'\)/)[1]);
});

/* ---------- the manifest ---------- */
const png = path => { const b = readFileSync(join(ROOT, path)); assert.equal(b.toString('latin1', 1, 4), 'PNG', path); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
test('the manifest works in any folder, and its pictures are what it says', () => {
  const { icons, shortcuts, screenshots = [], share_target: share } = MANIFEST;
  for (const url of [MANIFEST.start_url, MANIFEST.scope, share.action, ...shortcuts.map(s => s.url)]) assert.match(url, /^\.\//);
  assert.equal(MANIFEST.id, '/fitness-tracker/', 'the identity must never change, or phones would see a second app');
  for (const x of [...icons, ...shortcuts.flatMap(s => s.icons), ...screenshots]) assert.equal(png(x.src), x.sizes, x.src);
  assert.deepEqual(['any', 'maskable', 'monochrome'].filter(p => !icons.some(i => (i.purpose || 'any') === p && i.sizes === '512x512')), []);
  for (const s of screenshots) { const [w, h] = s.sizes.split('x').map(Number); assert.ok(Math.max(w, h) <= 3840 && Math.min(w, h) >= 320 && Math.max(w, h) <= 2.3 * Math.min(w, h), `${s.src}: Chrome would not show it`); }
});
test('shortcuts and shared photos open something', () => {
  const known = APP.match(/const act = \{([\s\S]*?)\}\[h\]/)[1];
  for (const s of MANIFEST.shortcuts) assert.ok(known.includes(s.url.split('#')[1] + ':'), s.url);
  assert.ok(known.includes('shared:'));
});
test('a link from another website opens a screen, but doesn’t switch the camera on', async () => {
  const { touched } = await import('../js/util.js'), real = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), when = userActivation => { Object.defineProperty(globalThis, 'navigator', { value: { userActivation }, configurable: true }); return touched(); };
  try { assert.equal(when({ hasBeenActive: false }), false); assert.equal(when({ hasBeenActive: true }), true); assert.equal(when(undefined), true, 'an old browser can’t tell, and asks for the camera itself'); } finally { real ? Object.defineProperty(globalThis, 'navigator', real) : delete globalThis.navigator; }
  assert.match(read('js/sheets/scan.js'), /at: touched\(\) \? 'camera' : 'tap'/); assert.match(read('js/sheets/pulse.js'), /measure && touched\(\) \? 'measure' : 'list'/); assert.match(APP, /const act = \{ __proto__: null,/, '#__proto__ is not a screen');
});

/* ---------- the service worker ---------- */
const SITE = 'https://someone.github.io/fitness-tracker/', sha = text => createHash('sha256').update(text).digest('base64');
const version = (name, files, later = {}) => SW.replace(written(SW), () => block({ version: name, files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)])), later: Object.fromEntries(Object.entries(later).map(([k, v]) => [k, sha(v)])) }));
const store = new Map();   // cache name -> Map of address -> Response, shared by every version like in a browser
const at = x => new URL(x.url ?? x, SITE).href;
const caches = {
  keys: async () => [...store.keys()], has: async n => store.has(n), delete: async n => store.delete(n),
  async open(n) { if (!store.has(n)) store.set(n, new Map()); const m = store.get(n); return { match: async k => m.get(at(k))?.clone(), put: async (k, res) => { m.set(at(k), res); }, keys: async () => [...m.keys()].map(url => ({ url })) }; }
};
/* server: { path: text } or null when there is no connection */
function start(code, server) {
  const on = {}, box = { URL, Response, crypto, btoa, caches, location: new URL('sw.js', SITE), asked: [], server, tookOver: false,
    addEventListener: (type, fn) => { on[type] = fn; }, skipWaiting: () => { box.tookOver = true; },
    async fetch(url, { integrity } = {}) {
      const path = at(url).slice(SITE.length) || 'index.html', body = box.server?.[path]; if (body === undefined) throw new TypeError('no connection');
      box.asked.push(path); if (integrity && integrity !== 'sha256-' + sha(body)) throw new TypeError('checksum'); return new Response(body);
    } };
  vm.runInNewContext(code, box);
  box.fire = async (type, event = {}) => { const waits = []; let answer; on[type]({ ...event, waitUntil: p => waits.push(p), respondWith: p => { answer = p; } }); const res = await answer; await Promise.all(waits); return res; };
  box.get = async (url, more = {}) => (await box.fire('fetch', { request: { url: at(url), method: 'GET', mode: 'cors', ...more } }))?.text();
  return box;
}
const ONE = { 'index.html': 'page 1', 'js/app.js': 'app 1', 'css/app.css': 'look' }, TWO = { ...ONE, 'index.html': 'page 2', 'js/app.js': 'app 2' }, Z = { 'vendor/z.wasm': 'z' };
const mine = () => [...store.keys()].filter(n => n.startsWith('fitness-app'));

test('the first visit downloads everything, and then no connection is needed', async () => {
  store.clear(); const sw = start(version('one', ONE, Z), { ...ONE, ...Z });
  await sw.fire('install'); assert.deepEqual(sw.asked.sort(), Object.keys(ONE).sort()); await sw.fire('activate');
  sw.server = null;
  assert.equal(await sw.get('./', { mode: 'navigate' }), 'page 1'); assert.equal(await sw.get('index.html#add'), 'page 1'); assert.equal(await sw.get('js/app.js?v=2'), 'app 1');
});

test('nothing is used from a version that is only half published', async () => {
  store.clear(); const sw = start(version('two', TWO), { ...TWO, 'js/app.js': 'app 1' });
  await assert.rejects(sw.fire('install'), /checksum/);
});

test('other requests are left alone: keys, lookups, other folders, posts, the photo model, unknown files', async () => {
  const sw = start(version('one', ONE, Z), ONE), headers = { 'x-api-key': 'secret' };
  for (const url of ['https://api.anthropic.com/v1/messages', 'https://generativelanguage.googleapis.com/v1beta/models/x:generateContent', 'https://world.openfoodfacts.org/api/v2/product/1.json', 'https://someone.github.io/other-app/js/app.js', 'https://someone.github.io/', 'vision/model-0.bin?v=1', 'vision/labels.json', 'README.md', 'constructor', 'js/missing.js'])
    for (const method of ['GET', 'POST']) assert.equal(await sw.fire('fetch', { request: { url: at(url), method, headers } }), undefined, `${method} ${url}`);
  assert.equal(await sw.fire('fetch', { request: { url: at('js/app.js'), method: 'POST' } }), undefined);
});

test('an update downloads only what changed, waits to be used, and clears away only its own old files', async () => {
  store.clear(); const old = start(version('one', ONE, Z), { ...ONE, ...Z }); await old.fire('install'); await old.fire('activate');
  for (const n of ['fitness-vision-abc', 'fitness-app/another-folder/x', 'sleep-app-v3']) await caches.open(n);
  assert.equal(await old.get('vendor/z.wasm'), 'z');                                        // the barcode reader was used, so it stays usable
  const next = start(version('two', TWO, Z), { ...TWO, ...Z }); await next.fire('install');
  assert.deepEqual(next.asked.sort(), ['index.html', 'js/app.js']); assert.equal(next.tookOver, false);
  assert.equal(await old.get('js/app.js'), 'app 1'); assert.equal(await old.get('./'), 'page 1');   // the open page goes on with its own files
  await next.fire('message', { data: 'use-now' }); assert.equal(next.tookOver, true); await next.fire('activate');
  next.server = null; assert.equal(await next.get('./'), 'page 2'); assert.equal(await next.get('js/app.js'), 'app 2'); assert.equal(await next.get('css/app.css'), 'look'); assert.equal(await next.get('vendor/z.wasm'), 'z');
  assert.deepEqual([...store.keys()].sort(), ['fitness-app/another-folder/x', 'fitness-app/fitness-tracker/two', 'fitness-vision-abc', 'sleep-app-v3']);
});

test('the barcode reader is not downloaded until it is used', async () => {
  store.clear(); const sw = start(version('one', ONE, Z), { ...ONE, ...Z }); await sw.fire('install'); assert.ok(!sw.asked.includes('vendor/z.wasm'));
  assert.equal(await sw.get('vendor/z.wasm'), 'z'); sw.server = null; assert.equal(await sw.get('vendor/z.wasm'), 'z');
});

test('when another app clears the caches, the next start fills them again', async () => {
  store.clear(); const sw = start(version('one', ONE), ONE); await sw.fire('install'); store.clear();
  assert.equal(await sw.get('./'), 'page 1'); assert.equal([...store.get(mine()[0]).keys()].length, 3);
  sw.server = null; assert.equal(await sw.get('js/app.js'), 'app 1');
});

/* ---------- photos from the share sheet ---------- */
test('a shared photo waits for the app, and is handed over once', async () => {
  store.clear(); const sw = start(version('one', ONE), ONE), form = new FormData();
  form.append('photos', new File(['first'], 'खाना 1.jpg', { type: 'image/jpeg' })); form.append('photos', new File(['second'], 'b.png', { type: 'image/png' })); form.append('photos', new File([], 'empty')); form.append('title', 'x');
  const res = await sw.fire('fetch', { request: new Request(at('share'), { method: 'POST', body: form }) });
  assert.equal(res.status, 303); assert.equal(res.headers.get('location'), SITE + '#shared');
  globalThis.addEventListener ??= () => {}; globalThis.caches = caches;
  const { takeShared } = await import('../js/pwa.js'), files = await takeShared();
  assert.deepEqual(await Promise.all(files.map(async f => [f.name, f.type, await f.text()])), [['खाना 1.jpg', 'image/jpeg', 'first'], ['b.png', 'image/png', 'second']]);
  assert.deepEqual(await takeShared(), []); assert.equal(store.has('fitness-shared'), false);
});
const photo = (name = 'a.jpg', type = 'image/jpeg', size = 9) => new File([new Uint8Array(size)], name, { type });
/* what the browser hands over when something is posted to the share address: from a page, with where it came from, or from the share sheet */
async function posted(photos, { origin, referrer = '', broken } = {}) {
  store.clear(); const sw = start(version('one', ONE), ONE), form = { getAll: k => k === 'photos' ? photos : [] };
  const res = await sw.fire('fetch', { request: { url: at('share'), method: 'POST', mode: 'navigate', referrer, headers: new Headers(origin ? { origin } : {}), formData: async () => { if (broken) throw new TypeError('not a form'); return form; } } });
  return { to: res.headers.get('location'), kept: [...(store.get('fitness-shared') || new Map()).values()].map(r => decodeURIComponent(r.headers.get('x-name'))) };
}
test('another website can’t pass off photos as shared ones', async () => {
  for (const from of [{ origin: 'https://evil.example' }, { origin: 'null', referrer: 'https://evil.example/' }, { referrer: 'http://evil.example/page' }, { origin: 'https://someone.github.io.evil.example' }]) assert.deepEqual(await posted([photo()], from), { to: SITE, kept: [] }, JSON.stringify(from));
  for (const from of [{}, { origin: 'null' }, { referrer: 'android-app://com.whatsapp/' }, { origin: 'https://someone.github.io', referrer: SITE }]) assert.deepEqual(await posted([photo()], from), { to: SITE + '#shared', kept: ['a.jpg'] }, JSON.stringify(from));
});
test('a few photos are taken from the share sheet, and nothing else', async () => {
  assert.deepEqual((await posted([photo('page.html', 'text/html'), photo('b.svg.exe', 'application/x-msdownload'), photo('c.png', 'image/png'), photo('d', 'image/пнг')])).kept, ['c.png']);
  assert.equal((await posted(Array.from({ length: 40 }, (_, i) => photo(`${i}.jpg`)))).kept.length, 5);
  for (const list of [[], ['only text'], [photo('page.html', 'text/html')], [photo('empty.jpg', 'image/jpeg', 0)], [{ name: 'huge.jpg', type: 'image/jpeg', size: 1e9 }]]) assert.deepEqual(await posted(list), { to: SITE, kept: [] }, list[0]?.name);
  assert.deepEqual(await posted([photo()], { broken: true }), { to: SITE, kept: [] });
});
/* a website that hides its address looks like the share sheet, so this is what keeps it from using someone's key */
test('photos from outside only go to a company, or start the big download, once the person says so', async () => {
  const { unasked } = await import('../js/sheets/photo.js'), had = globalThis.localStorage, kept = {}; Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => kept[k] ?? null }, configurable: true, writable: true });
  assert.match(APP, /openPhoto\(\{ files, shared: true \}\)/);
  assert.match(unasked(1, 'gemini').body, /sends it to Google\./); assert.match(unasked(4, 'claude').body, /sends them to Anthropic\./); assert.match(unasked(1, 'device').body, /downloaded first/);
  kept['ft-eye'] = '1'; assert.equal(unasked(1, 'device'), null, 'nothing leaves this device'); assert.equal(unasked(1, 'gemini').fix, 'send'); globalThis.localStorage = had;
});

/* ---------- the page's own rules ---------- */
test('the page only runs its own files, and talks to nobody else than it says', () => {
  const rules = Object.fromEntries(PAGE.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1].split(';').map(r => { const [k, ...v] = r.trim().split(' '); return [k, v.join(' ')]; }));
  assert.equal(rules['default-src'], "'self'"); assert.equal(rules['script-src'], "'self'"); assert.equal(rules['worker-src'], "'self'"); for (const k of ['object-src', 'frame-src', 'base-uri', 'form-action']) assert.equal(rules[k], "'none'", k);
  assert.deepEqual(rules['connect-src'].split(' ').slice(1).sort(), ['https://api.anthropic.com', 'https://generativelanguage.googleapis.com', 'https://tiles.openfreemap.org', 'https://world.openfoodfacts.org']);
  assert.ok(PAGE.indexOf('Content-Security-Policy') < PAGE.search(/<(script|link|style|img)\b/), 'rules only count for what comes after them');
});
test('nothing starts when another website shows the page inside its own', () => {
  const boot = inside => { let stopped = 0; const part = () => ({ dataset: {}, append() {} }), box = { stop: () => { stopped++; }, location: { pathname: '/fitness-tracker/' }, localStorage: { getItem: () => null }, document: { documentElement: part(), createElement: part } }; box.top = { location: { get href() { if (inside === 'theirs') throw new Error('Blocked a frame'); return SITE; } } }; vm.runInNewContext(read('js/boot.js'), box); return stopped; };
  assert.equal(boot('on its own, or in a page of the same site'), 0); assert.equal(boot('theirs'), 1); const [first, ...later] = [...PAGE.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(m => m[1]); assert.equal(first, 'js/boot.js'); assert.ok(later.includes('js/app.js'));
});
