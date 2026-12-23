'use strict';
/* Reads meals from photos and descriptions, in one of three ways that the person chooses:
   on this device (free, no key), Google Gemini (their free key) or Claude (their paid key).
   A key is sent only to the company it belongs to. No key is ever in this repository.

   A key is held in memory while the app is open. One that should be remembered is also written down, but encrypted: the lock for that is made in this browser,
   and scripts can use it but not read it out. So no key lies around as plain text, which is what programs that steal passwords look for.
   In the iPhone app, the iPhone's keychain keeps it. */
{
  /* newest first. The next one is tried when a model has been retired, or when a free Gemini key has used up its limit for the first */
  const CLAUDE = ['claude-sonnet-5-6', 'claude-sonnet-5-5'], GEMINI = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
  const PATIENCE = 120000;   // ms to wait for an answer

  /* ---------- where keys are kept ---------- */
  const DB = 'fitness-keys', AES = 'AES-GCM', app = globalThis.webkit?.messageHandlers?.fit;   // app: the iPhone app around this page, see js/phone.js
  /* one step in a small database that holds nothing else, and that is only made once there is something to put in it */
  async function shelf(mode, job) {
    let none = false; const open = indexedDB.open(DB, 1); open.onupgradeneeded = () => { if (mode !== 'readonly') return open.result.createObjectStore('kv'); none = true; open.transaction.abort(); };
    const db = await new Promise((ok, no) => { open.onsuccess = () => ok(open.result); open.onerror = () => none ? ok(null) : no(open.error); }); if (!db) return;
    try {
      const step = db.transaction('kv', mode), r = job(step.objectStore('kv'));
      return await new Promise((ok, no) => { step.oncomplete = () => ok(r.result); step.onerror = step.onabort = () => no(step.error || new Error('aborted')); });
    } finally { db.close(); }
  }
  /* made the first time. Two windows or two keys at once must end up with the same one, or what the other one locked could never be opened again */
  let making = null;
  const lock = () => making ??= (async () => {
    const had = await shelf('readonly', s => s.get('lock')); if (had) return had;
    const made = await crypto.subtle.generateKey({ name: AES, length: 256 }, false, ['encrypt', 'decrypt']);   // false: it can't be read out
    await shelf('readwrite', s => { const r = s.get('lock'); r.onsuccess = () => { if (!r.result) s.put(made, 'lock'); }; return r; }); return shelf('readonly', s => s.get('lock'));
  })().finally(() => { making = null; });
  const safe = app ? {
    read: name => app.postMessage({ k: 'key', data: { name } }), write: (name, key) => app.postMessage({ k: 'lockKey', data: { name, key } }), drop: name => app.postMessage({ k: 'lockKey', data: { name } })
  } : {
    async read(name) { const it = await shelf('readonly', s => s.get(name)); return it ? new TextDecoder().decode(await crypto.subtle.decrypt({ name: AES, iv: it.iv }, await lock(), it.data)) : ''; },
    async write(name, key) { const iv = crypto.getRandomValues(new Uint8Array(12)), data = await crypto.subtle.encrypt({ name: AES, iv }, await lock(), new TextEncoder().encode(key)); await shelf('readwrite', s => s.put({ iv, data }, name)); },
    drop: name => shelf('readwrite', s => s.delete(name))
  };

  /* ---------- the keys ---------- */
  const held = {}, get = name => { try { return localStorage.getItem(name) || ''; } catch { return ''; } };
  let talk = null; try { talk = new BroadcastChannel(DB); talk.onmessage = ({ data: name }) => { delete held[name]; fetchKey(name); }; } catch {}   // it was changed or removed in another window
  const fetchKey = async name => { const key = await safe.read(name).catch(e => { console.warn('The key could not be read:', e?.message || e); }); if (key && !held[name]) held[name] = key; };
  /* earlier versions kept them as plain text: lock those away too */
  async function adopt(name, old) {
    for (const box of ['sessionStorage', 'localStorage']) try { const was = window[box].getItem(old); if (!was) continue; held[name] = was; if (box === 'localStorage') await safe.write(name, was); window[box].removeItem(old); } catch (e) { console.warn('The key stays where it was:', e?.message || e); }
  }
  const vault = (name, old, looksRight) => ({
    looksRight, get: () => held[name] || '', ready: adopt(name, old).then(() => fetchKey(name)),
    /* resolves to whether it could be remembered, if it should be */
    async set(key, remember) {
      const was = held[name]; held[name] = key;
      try { await (remember ? safe.write(name, key) : safe.drop(name)); talk?.postMessage(name); return true; } catch (e) { console.warn('The key was not kept:', e?.message || e); if (!remember) return true; held[name] = was; return false; }
    },
    async clear() { delete held[name]; try { localStorage.removeItem(old); } catch {} await safe.drop(name).catch(() => {}); talk?.postMessage(name); }
  });
  const keys = {
    claude: vault('claude', 'ft-api-key', x => /^sk-ant-\S{20,}$/.test(x)),
    gemini: vault('gemini', 'ft-gemini-key', x => /^[\w.-]{30,}$/.test(x) && !x.startsWith('sk-'))
  };

  /* ---------- asking Gemini or Claude ---------- */
  const fail = (code, message = '') => { throw { code, message }; };
  const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
  const parse = text => { const a = text.indexOf('{'), b = text.lastIndexOf('}'); try { return JSON.parse(text.slice(a, b + 1)); } catch { fail('invalid_json'); } };
  async function post(url, headers, body, signal) {
    const clock = new AbortController(), quit = () => clock.abort(), late = setTimeout(quit, PATIENCE);
    signal?.addEventListener('abort', quit);
    try {
      const res = await fetch(url, { method: 'POST', signal: clock.signal, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
      const out = await res.json().catch(e => { if (clock.signal.aborted) throw e; return {}; });
      return { ok: res.ok, status: res.status, out, why: String(out?.error?.message || '') };
    } catch { fail(signal?.aborted ? 'cancelled' : clock.signal.aborted ? 'slow' : 'offline'); } finally { clearTimeout(late); signal?.removeEventListener('abort', quit); }
  }
  /* the first model that answers, or the last one's error */
  async function firstOf(models, next, send) { let r; for (const m of models) { r = await send(m); if (!next.includes(r.status)) break; } return r; }

  const ask = {
    async claude(prompt, images, signal) {
      const content = [...images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: prompt }];
      const headers = { 'x-api-key': keys.claude.get(), 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
      const { ok, status, out, why } = await firstOf(CLAUDE, [404], model => post('https://api.anthropic.com/v1/messages', headers, { model, max_tokens: 16000, messages: [{ role: 'user', content }] }, signal));   // room for the thinking that comes before the answer
      if (!ok) fail(status === 401 || status === 403 ? 'bad_key' : status === 429 || status === 529 ? 'rate_limited' : /credit|billing/i.test(why) ? 'no_credit' : 'upstream_error', why);
      if (out.stop_reason === 'refusal') fail('refused');
      return parse((out.content || []).filter(c => c.type === 'text').map(c => c.text).join(''));
    },
    async gemini(prompt, images, signal) {
      const body = { contents: [{ parts: [...images.map(data => ({ inline_data: { mime_type: 'image/jpeg', data } })), { text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } };
      const { ok, status, out, why } = await firstOf(GEMINI, [404, 429, 503], model => post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': keys.gemini.get() }, body, signal));
      if (!ok) fail(status === 401 || status === 403 || /api key/i.test(why) ? 'bad_key' : /location/i.test(why) ? 'region' : status === 429 || status === 503 ? 'rate_limited' : 'upstream_error', why);
      const c = out.candidates?.[0];
      if (out.promptFeedback?.blockReason || /SAFETY|PROHIBITED|RECITATION|BLOCKLIST/.test(c?.finishReason || '')) fail('refused');
      return parse((c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(''));
    }
  };

  /* ---------- on this device: cut each photo into the whole plate plus nine overlapping tiles, and let the worker compare them with known dishes ---------- */
  const REST = 90000;   // ms without a photo before the reader is put away, so the page stays light
  const PROGRAM = globalThis.trustedTypes?.createPolicy('fitness-reader', { createScriptURL: name => name }).createScriptURL('vision-worker.js') || 'vision-worker.js';   // the page's security policy wants to be told, see js/trust.js
  let worker = null, turn = 0, resting = 0;
  async function views(blob) {
    const url = URL.createObjectURL(blob), im = new Image(); im.src = url;
    try {
      await im.decode(); const w = im.naturalWidth, h = im.naturalHeight, m = Math.min(w, h), t = Math.floor(m * .6), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = 224; x.imageSmoothingQuality = 'high';
      const cut = (l, u, s) => { x.drawImage(im, l, u, s, s, 0, 0, 224, 224); return x.getImageData(0, 0, 224, 224).data; }, out = [{ whole: true, rgba: cut((w - m) / 2, (h - m) / 2, m) }];
      for (const a of [0, .5, 1]) for (const b of [0, .5, 1]) out.push({ whole: false, rgba: cut(Math.floor((w - t) * a), Math.floor((h - t) * b), t) });
      return out;
    } finally { URL.revokeObjectURL(url); }
  }
  /* onProgress gets { type: 'load', part, fresh } while the reader is fetched (fresh: downloading, not from the browser's cache), then { type: 'look', part } */
  async function see(blobs, { signal, onProgress = () => {} } = {}) {
    const all = (await Promise.all(blobs.map(views)).catch(() => fail('image_rejected'))).flat(), id = ++turn;
    if (signal?.aborted) fail('cancelled');
    clearTimeout(resting);
    try { worker ??= new Worker(PROGRAM, { type: 'module' }); } catch { fail('device_failed'); }
    const w = worker;
    return new Promise((ok, no) => {
      const end = f => v => {
        w.removeEventListener('message', hear); w.removeEventListener('error', broke); signal?.removeEventListener('abort', quit); f(v);
        clearTimeout(resting); resting = setTimeout(() => { if (worker === w) worker = null; w.terminate(); }, REST);
      };
      const hear = ({ data: d }) => { if (d.id !== id) return; if (d.type === 'done') end(ok)(d.found); else if (d.type === 'fail') end(no)(d); else onProgress(d); };
      const broke = () => { if (worker === w) worker = null; w.terminate(); end(no)({ code: 'device_failed' }); }, quit = () => { w.postMessage({ type: 'stop', id }); end(no)({ code: 'cancelled' }); };
      w.addEventListener('message', hear); w.addEventListener('error', broke); signal?.addEventListener('abort', quit);
      w.postMessage({ id, views: all }, all.map(v => v.rgba.buffer));
    });
  }

  /* ---------- what js/reader.js uses ---------- */
  const CHOICE = 'ft-reader', WAYS = ['device', 'gemini', 'claude'];
  window.readers = {
    keys, see,
    open: Promise.race([Promise.all(Object.values(keys).map(k => k.ready)), new Promise(ok => setTimeout(ok, 4000))]),   // the remembered keys are there. A browser that takes its time doesn't hold up the app
    get: () => { const c = get(CHOICE); return WAYS.includes(c) ? c : 'device'; },
    set(c) { try { localStorage.setItem(CHOICE, c); } catch {} },
    async forget() { for (const k of Object.values(keys)) await k.clear(); if (!app) indexedDB.deleteDatabase(DB); },
    async ask(prompt, { images = [], signal } = {}) {
      const w = window.readers.get(); if (!ask[w]) fail('invalid_request'); if (!keys[w].get()) fail('no_key');
      const pics = await Promise.all(images.map(base64)); if (signal?.aborted) fail('cancelled');
      return ask[w](prompt, pics, signal);
    }
  };
}
