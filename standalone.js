'use strict';
/* Reads meals from photos and descriptions, in one of three ways that the person chooses:
   on this device (free, no key), Google Gemini (their free key) or Claude (their paid key).
   A key is sent only to the company it belongs to. No key is ever in this repository. */
{
  /* newest first. The next one is tried when a model has been retired, or when a free Gemini key has used up its limit for the first */
  const CLAUDE = ['claude-sonnet-5-6', 'claude-sonnet-5-5'], GEMINI = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
  const PATIENCE = 120000;   // ms to wait for an answer

  /* ---------- keys: in this tab only, or kept in this browser when asked to ---------- */
  const tab = () => sessionStorage, kept = () => localStorage;
  const get = (store, name) => { try { return store().getItem(name) || ''; } catch { return ''; } };
  const vault = (name, looksRight) => {
    const v = {
      looksRight, get: () => get(tab, name) || get(kept, name),
      set(key, remember) { v.clear(); try { (remember ? kept : tab)().setItem(name, key); return true; } catch { return false; } },
      clear() { for (const store of [tab, kept]) try { store().removeItem(name); } catch {} }
    };
    return v;
  };
  const keys = {
    claude: vault('ft-api-key', x => /^sk-ant-\S{20,}$/.test(x)),
    gemini: vault('ft-gemini-key', x => /^[\w.-]{30,}$/.test(x) && !x.startsWith('sk-'))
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
    try { worker ??= new Worker('vision-worker.js', { type: 'module' }); } catch { fail('device_failed'); }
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
    get: () => { const c = get(kept, CHOICE); return WAYS.includes(c) ? c : 'device'; },
    set(c) { try { localStorage.setItem(CHOICE, c); } catch {} },
    async ask(prompt, { images = [], signal } = {}) {
      const w = window.readers.get(); if (!ask[w]) fail('invalid_request'); if (!keys[w].get()) fail('no_key');
      const pics = await Promise.all(images.map(base64)); if (signal?.aborted) fail('cancelled');
      return ask[w](prompt, pics, signal);
    }
  };
}
