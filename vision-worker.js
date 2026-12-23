/* On-device dish recogniser. Runs TinyCLIP in WebAssembly inside a worker, so photos never leave the browser.
   Model files are kept in the browser's cache (fitness-vision-<version>) after the first download.

   in    { id, views: [{ rgba, whole }] }   or   { type: 'stop', id }
   out   { id, type: 'load', part, fresh }  fetching the reader; fresh is false when it comes from the cache
         { id, type: 'look', part }         comparing
         { id, type: 'done', found: [{ s: score, n: name, c: [food codes] }] }
         { id, type: 'fail', code, message } */
import * as ort from './vision/ort.mjs';

const base = new URL('./vision/', import.meta.url), CACHE = 'fitness-vision-';
const RUNTIME = 3798999, PROGRAM = '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d';   // bytes of the two runtime files, and the checksum of what is in them; those of the model are in labels.json
let ready = null, loading = null;

/* the body of a response, reporting bytes as they arrive */
async function drain(res, onBytes) {
  if (!res.body) { const b = await res.arrayBuffer(); onBytes(b.byteLength); return b; }
  const parts = []; for (const r = res.body.getReader(); ;) { const { done, value } = await r.read(); if (done) break; parts.push(value); onBytes(value.byteLength); }
  return new Blob(parts).arrayBuffer();
}
const sum = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
async function load(tell, signal) {
  const at = new URL('labels.json', base).href, live = await fetch(at, { cache: 'no-cache', signal }).catch(() => null), list = live?.ok ? live : await caches.match(at).catch(() => null);   // the saved copy works offline
  if (!list) throw new Error('download');
  const copy = list.clone(), meta = await list.json(), name = CACHE + meta.version;
  let store = null;
  try { store = await caches.open(name); await store.put(at, copy); for (const k of await caches.keys()) if (k.startsWith(CACHE) && k !== name) await caches.delete(k); } catch {}   // private windows may refuse a cache
  const names = (kind, n) => Array.from({ length: n }, (_, i) => `${kind}-${i}.bin`), files = [...names('runtime', meta.runtime), ...names('model', meta.parts), 'labels.bin'];
  const urls = files.map(f => new URL(f, base).href + '?v=' + meta.version), saved = await Promise.all(urls.map(u => store?.match(u).catch(() => null))), fresh = saved.some(r => !r);
  const total = meta.bytes + RUNTIME + meta.labels.length * meta.dim; let got = 0, told = -1;
  const count = n => { got += n; const part = Math.min(1, got / total); if (part - told >= .01 || part === 1) tell({ type: 'load', part: told = part, fresh }); };
  count(0);
  /* each finished file is kept at once, so a broken download carries on where it stopped */
  const parts = await Promise.all(urls.map(async (u, i) => {
    if (saved[i]) return drain(saved[i], count);
    const r = await fetch(u, { signal }); if (!r.ok) throw new Error('download');
    const b = await drain(r, count); store?.put(u, new Response(b)).catch(() => {}); return b;
  }));
  const run = await new Response(new Blob(parts.slice(0, meta.runtime)).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().catch(() => null), model = new Uint8Array(await new Blob(parts.slice(meta.runtime, -1)).arrayBuffer());
  /* a program that isn't the one this was written for never runs, and a damaged copy is fetched again the next time */
  if (!run || await sum(run) !== PROGRAM || await sum(model) !== meta.sha256) { await caches.delete(name).catch(() => {}); throw new Error('download'); }
  ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.wasm.wasmBinary = run;
  const net = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  return { meta, net, words: new Int8Array(parts.at(-1)) };
}

const MEAN = [.48145466, .4578275, .40821073], STD = [.26862954, .26130258, .27577711], N = 224;
async function look({ net, meta, words }, rgba) {
  const x = new Float32Array(3 * N * N);
  for (let c = 0; c < 3; c++) for (let i = 0; i < N * N; i++) x[c * N * N + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  const { embed } = await net.run({ image: new ort.Tensor('float32', x, [1, 3, N, N]) }), e = embed.data, d = meta.dim;
  return meta.labels.map((l, i) => { let s = 0; for (let j = 0; j < d; j++) s += e[j] * words[i * d + j]; return s * l.s + l.b; });
}

let queue = Promise.resolve();
const stopped = new Set();
onmessage = ({ data: m }) => {
  if (m.type === 'stop') { stopped.add(m.id); if (loading?.id === m.id) loading.ctl.abort(); return; }   // stopping also ends the download
  queue = queue.then(async () => {
    const tell = o => postMessage({ id: m.id, ...o });
    if (stopped.has(m.id)) return;
    try {
      if (!ready) { loading = { id: m.id, ctl: new AbortController() }; ready = load(tell, loading.ctl.signal).finally(() => { loading = null; }); }
      const eye = await ready, best = eye.meta.labels.map(() => -9);
      let k = 0;
      for (const { rgba, whole } of m.views) {
        if (stopped.has(m.id)) return;
        (await look(eye, rgba)).forEach((s, i) => { best[i] = Math.max(best[i], s + (whole ? .01 : 0)); });   // the whole plate counts slightly more than a corner of it
        tell({ type: 'look', part: ++k / m.views.length });
      }
      tell({ type: 'done', found: best.map((s, i) => ({ s, n: eye.meta.labels[i].n, c: eye.meta.labels[i].c })).sort((a, b) => b.s - a.s).slice(0, 16) });
    } catch (e) { ready = null; tell({ type: 'fail', code: e?.message === 'download' || e instanceof TypeError ? 'device_download' : 'device_failed', message: String(e?.message || e) }); }
  });
};
