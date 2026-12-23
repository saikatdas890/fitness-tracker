/* Where records are kept: IndexedDB in this browser, or in the iPhone app's own storage.
   load(onData) calls onData({ meals, days, foods, combos, runs: [[id, data]], prof, brought }) as soon as there is something to show, and again
   when another tab changes something. brought: how many meals were copied from Calorie Tracker, the first time only.
   The points of each run are heavy, so they stay on disk until a run is opened: see track(). */
import { KINDS } from './model.js';

const NAME = 'fitness-tracker', SISTER = 'calorie-tracker';
const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = tx => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error || new Error('aborted')); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const rowsOf = async (db, kind) => { const s = db.transaction(kind).objectStore(kind), [keys, rows] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]); return keys.map((k, i) => [k, rows[i]]); };

/* What Calorie Tracker, the app this one grew out of, keeps in the same browser. Only reads. null when it was never used here. */
async function sister() {
  let isNew = false; const open = indexedDB.open(SISTER); open.onupgradeneeded = () => { isNew = true; open.transaction.abort(); };   // opening would create it: undo that
  let db; try { db = await wait(open); } catch (e) { if (isNew) return null; throw e; }
  try {
    const has = k => db.objectStoreNames.contains(k), out = {};
    for (const k of ['meals', 'days', 'foods', 'combos']) out[k] = has(k) ? await rowsOf(db, k) : [];
    out.prof = has('kv') ? await wait(db.transaction('kv').objectStore('kv').get('prof')) || {} : {}; return out;
  } finally { db.close(); }
}

export async function browserDisk() {
  let db = null, talk = null;
  const connect = async () => {
    const open = indexedDB.open(NAME, 1);
    open.onupgradeneeded = () => { for (const k of [...KINDS, 'tracks', 'kv']) open.result.createObjectStore(k); open.result.createObjectStore('log', { autoIncrement: true }); };
    db = await wait(open); db.onversionchange = () => db.close();
  };
  try { await connect(); } catch { return memoryDisk(); }   // only when the browser refuses. A slow one is waited for, or records would go into thin air
  /* Browsers may close the connection while the app is open, for instance when an iPhone puts it to sleep: open it again and try once more */
  const sure = async job => { try { return await job(); } catch (e) { if (/quota/i.test(e?.name)) throw e; await Promise.race([connect(), sleep(8000).then(() => { throw e; })]); return job(); } };
  try { talk = new BroadcastChannel(NAME); } catch {}
  const said = m => talk?.postMessage(m);

  const kv = k => wait(db.transaction('kv').objectStore('kv').get(k));
  const read = async () => { const [prof, ...all] = await Promise.all([kv('prof'), ...KINDS.map(k => rowsOf(db, k))]); return { ...Object.fromEntries(KINDS.map((k, i) => [k, all[i]])), prof: prof || {} }; };
  const write = (stores, job) => sure(async () => { const tx = db.transaction(stores, 'readwrite'); job(tx); await done(tx); });

  /* The first start copies what Calorie Tracker has in this browser. That is done once, so nothing that is deleted here comes back. */
  async function adopt() {
    if (await kv('adopted')) return 0; const had = await sister(), rows = had ? ['meals', 'days', 'foods', 'combos'].flatMap(k => had[k].map(([id, row]) => [k, id, row])) : [];
    const tx = db.transaction([...KINDS, 'kv'], 'readwrite'); for (const [k, id, row] of rows) tx.objectStore(k).put(row, id);
    if (had && Object.keys(had.prof).length) { const { seen, ...prof } = had.prof; tx.objectStore('kv').put(prof, 'prof'); }
    tx.objectStore('kv').put({ at: Date.now(), meals: had?.meals.length || 0 }, 'adopted'); await done(tx); return had?.meals.length || 0;
  }

  return {
    kind: 'browser',
    async load(onData) {
      let brought = 0; try { brought = await sure(adopt); } catch (e) { console.error(e); }
      onData({ ...await sure(read), brought }); if (talk) talk.onmessage = async () => onData(await sure(read));
    },
    /* track: the points of a run, saved in the same step so that one is never there without the other */
    async put(kind, id, data, track) { await write(track ? [kind, 'tracks'] : kind, tx => { tx.objectStore(kind).put(data, id); if (track) tx.objectStore('tracks').put(track, id); }); said(kind); },
    async del(kind, id) { await write(kind === 'runs' ? [kind, 'tracks'] : kind, tx => { tx.objectStore(kind).delete(id); if (kind === 'runs') tx.objectStore('tracks').delete(id); }); said(kind); },
    async setProf(p) { await write('kv', tx => tx.objectStore('kv').put(p, 'prof')); said('prof'); },
    track: id => sure(() => wait(db.transaction('tracks').objectStore('tracks').get(id))),
    everyTrack: () => sure(() => rowsOf(db, 'tracks')),
    /* Restore a backup in one step, so a failure leaves the old data in place. fresh: empty everything first */
    async restore(data, prof, fresh) {
      await write([...KINDS, 'tracks', 'kv'], tx => {
        for (const k of [...KINDS, 'tracks']) { const s = tx.objectStore(k); if (fresh) s.clear(); for (const [id, row] of data[k] || []) s.put(row, id); }
        tx.objectStore('kv').put(prof, 'prof');
      }); said('all');
    },
    /* what a recording has seen so far, a few seconds at a time, so that it survives a closed browser. See live.js */
    log: { add: part => write('log', tx => tx.objectStore('log').add(part)), read: () => sure(() => wait(db.transaction('log').objectStore('log').getAll())), clear: () => write('log', tx => tx.objectStore('log').clear()) }
  };
}

/* some private windows refuse IndexedDB: keep working, and say that nothing will be saved */
export function memoryDisk() {
  const tracks = new Map(), nothing = async () => {};
  return {
    kind: 'memory', async load(onData) { onData({ ...Object.fromEntries(KINDS.map(k => [k, []])), prof: {} }); }, setProf: nothing, restore: nothing,
    async put(kind, id, data, track) { if (track) tracks.set(id, track); }, async del(kind, id) { if (kind === 'runs') tracks.delete(id); },
    track: async id => tracks.get(id), everyTrack: async () => [...tracks], log: { add: nothing, read: async () => [], clear: nothing }
  };
}
