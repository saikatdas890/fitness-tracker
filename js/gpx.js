/* Activity files from other apps and watches: GPX, TCX and FIT in, GPX out. Pure apart from reading XML, which needs a browser.
   readFile(bytes, name) resolves to [{ type, name, rows: [{ t, lat, lng, alt, m, hr, cad }] }] and throws an Error that can be shown as it is. */
import { xml } from './trust.js';

const num = x => { const n = parseFloat(x); return Number.isFinite(n) ? n : undefined; };
/* What is too much for a run or a walk: bytes, also once unpacked, points, which are more than two days at one a second, and activities in one file.
   ALL: points and other records in a whole file. An honest one is too big before it has that many */
export const BIG = 6e7; const POINTS = 2e5, MANY = 500, ALL = 1e6, large = () => new Error('This file is too large to be a run or a walk.'), damaged = () => new Error('This file is damaged, so it can’t be read.');
/* A file can say anything. Values that can't be true count as missing */
const within = (x, lo, hi) => x >= lo && x <= hi ? x : undefined;
function sound(r) { const lat = within(r.lat, -90, 90), lng = within(r.lng, -180, 180), here = lat != null && lng != null; return { ...r, t: within(r.t, 1e11, Date.now() + 1728e5), lat: here ? lat : undefined, lng: here ? lng : undefined, alt: within(r.alt, -1000, 10000), m: within(r.m, 0, 1e6), hr: within(r.hr, 25, 250), cad: within(r.cad, 1, 500) }; }
const WALK = /walk|hik|wander|spazier/i, RUN = /run|jog|lauf|treadmill/i, OTHER = /cycl|bik|ride|swim|row|ski|yoga|strength/i;
const kind = s => WALK.test(s) ? 'walk' : RUN.test(s) ? 'run' : OTHER.test(s) ? 'other' : '';

/* ---------- XML: GPX and TCX ---------- */
const all = (el, tag) => [...el.getElementsByTagNameNS('*', tag)], one = (el, tag) => all(el, tag)[0]?.textContent?.trim();
export function readXml(text) {
  const doc = xml(text); if (doc.getElementsByTagName('parsererror').length) throw damaged();
  /* counted before any is read: tracks inside one another would bring the same points again and again */
  let left = ALL; const root = doc.documentElement.localName.toLowerCase(), found = (what, tag) => all(doc, what).slice(0, MANY).map(el => { const list = all(el, tag); if ((left -= list.length) < 0) throw large(); return [el, list.slice(0, POINTS)]; });
  if (root === 'gpx') return found('trk', 'trkpt').map(([trk, points]) => ({
    name: [...trk.children].find(e => e.localName === 'name')?.textContent.trim() || '', type: kind([...trk.children].find(e => e.localName === 'type')?.textContent || ''),
    rows: points.map(p => ({ t: Date.parse(one(p, 'time')), lat: num(p.getAttribute('lat')), lng: num(p.getAttribute('lon')), alt: num(one(p, 'ele')), hr: num(one(p, 'hr')), cad: num(one(p, 'cad')) }))
  }));
  if (root === 'trainingcenterdatabase') return found('Activity', 'Trackpoint').map(([a, points]) => ({
    name: '', type: kind(a.getAttribute('Sport') || ''),
    rows: points.map(p => ({ t: Date.parse(one(p, 'Time')), lat: num(one(p, 'LatitudeDegrees')), lng: num(one(p, 'LongitudeDegrees')), alt: num(one(p, 'AltitudeMeters')), m: num(one(p, 'DistanceMeters')), hr: num(all(p, 'HeartRateBpm')[0]?.textContent), cad: num(one(p, 'Cadence') ?? one(p, 'RunCadence')) }))
  }));
  throw new Error('This isn’t an activity file. GPX, TCX and FIT files can be read.');
}

/* ---------- FIT, what watches write ---------- */
const EPOCH = 631065600000, TURN = 180 / 2 ** 31;   // FIT counts seconds from the end of 1989, and angles in parts of a turn
const TYPES = { 0: ['getUint8', 1, 255], 1: ['getInt8', 1, 127], 2: ['getUint8', 1, 255], 3: ['getInt16', 2, 32767], 4: ['getUint16', 2, 65535], 5: ['getInt32', 4, 2147483647], 6: ['getUint32', 4, 4294967295], 10: ['getUint8', 1, 0], 11: ['getUint16', 2, 0], 12: ['getUint32', 4, 0] };
export function readFit(buf) {
  const v = new DataView(buf), rows = [], defs = {}; let at = v.getUint8(0), sport = 0, clock = 0, seen = 0; const end = Math.min(at + v.getUint32(4, true), buf.byteLength);
  const read = (def, base) => {
    const out = {}; let p = base; for (const [id, size, type] of def.fields) { const T = TYPES[type & 31]; if (T && size === T[1]) { const x = v[T[0]](p, def.little); if (x !== T[2]) out[id] = x; } p += size; } return out;
  };
  while (at < end && seen++ < ALL) {   // a watch writes a few records a second. Made up, one can be a single byte and ask for hundreds of values
    const head = v.getUint8(at++);
    if (!(head & 0x80) && head & 0x40) {   // describes the records that follow
      const little = v.getUint8(at + 1) === 0, global = v.getUint16(at + 2, little), n = v.getUint8(at + 4), fields = []; at += 5; let size = 0;
      for (let i = 0; i < n; i++, at += 3) { fields.push([v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2)]); size += v.getUint8(at + 1); }
      if (head & 0x20) { const k = v.getUint8(at++); for (let i = 0; i < k; i++, at += 3) size += v.getUint8(at + 1); }
      defs[head & 15] = { little, global, fields, size }; continue;
    }
    const def = defs[head & 0x80 ? (head >> 5) & 3 : head & 15]; if (!def) throw damaged();
    const x = read(def, at); at += def.size; if (x[253]) clock = x[253]; if (head & 0x80) { const o = head & 31; clock += (o - (clock & 31) + 32) & 31; }
    if (def.global === 20 && rows.length < POINTS) { const high = x[78] ?? x[2]; rows.push({ t: clock * 1000 + EPOCH, lat: x[0] != null ? x[0] * TURN : undefined, lng: x[1] != null ? x[1] * TURN : undefined, alt: high != null ? high / 5 - 500 : undefined, m: x[5] != null ? x[5] / 100 : undefined, hr: x[3], cad: x[4] }); }
    if ((def.global === 12 && x[0] != null) || (def.global === 18 && x[5] != null)) sport = def.global === 12 ? x[0] : x[5];
  }
  return [{ name: '', type: { 1: 'run', 11: 'walk', 17: 'walk' }[sport] || (sport ? 'other' : ''), rows }];
}

/* ---------- any of them ---------- */
/* Strava packs its exports. A few KB can unpack to more than a phone can hold, so it stops when it gets too much */
async function unpacked(b) {
  const from = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await from.read().catch(() => { throw damaged(); }); if (done) break; n += value.length; if (n > BIG) { from.cancel().catch(() => {}); throw large(); } parts.push(value); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
export async function readFile(bytes, name = '') {
  if (bytes.byteLength > BIG) throw large(); let b = new Uint8Array(bytes); if (b[0] === 0x1f && b[1] === 0x8b) b = await unpacked(b);
  const fit = String.fromCharCode(...b.slice(8, 12)) === '.FIT'; let found; try { found = fit ? readFit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) : readXml(new TextDecoder().decode(b).trim()); } catch (e) { throw e instanceof RangeError ? damaged() : e; }   // a FIT file that ends too early
  const out = found.map(x => ({ ...x, rows: x.rows.map(sound).filter(r => r.t && (r.lat != null || r.m != null)).sort((a, c) => a.t - c.t) })).filter(x => x.rows.length > 1);
  if (!out.length) throw new Error(`${name ? `“${name}” has` : 'This file has'} no times or positions in it, so there is nothing to show.`); return out;
}

/* ---------- out ---------- */
const esc = s => String(s).replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));   // XML has no place for control characters
/* rows: from unpack() in track.js. Other apps, Strava among them, read this */
export function toGpx(run, title, rows) {
  let open = false; const parts = [];
  for (const [, lat, lng, alt, , hr, cad, gap, since] of rows) {
    if (!lat && !lng) continue; if (gap || !open) { parts.push(open ? '</trkseg>\n<trkseg>' : '<trkseg>'); open = true; }
    parts.push(`<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}">${alt != null ? `<ele>${alt.toFixed(1)}</ele>` : ''}<time>${new Date(run.t + since * 1000).toISOString()}</time>${hr || cad ? `<extensions><gpxtpx:TrackPointExtension>${hr ? `<gpxtpx:hr>${hr}</gpxtpx:hr>` : ''}${cad ? `<gpxtpx:cad>${Math.round(cad / 2)}</gpxtpx:cad>` : ''}</gpxtpx:TrackPointExtension></extensions>` : ''}</trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Fitness Tracker" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">\n<metadata><time>${new Date(run.t).toISOString()}</time></metadata>\n<trk><name>${esc(title)}</name><type>${run.type === 'walk' ? 'walking' : 'running'}</type>\n${parts.join('\n')}${open ? '</trkseg>' : ''}</trk></gpx>\n`;
}
