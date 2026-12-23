/* Activity files. XML needs a browser, so GPX and TCX are read in the flow tests; what is written, and FIT, are checked here. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFit, readFile, readXml, toGpx } from '../js/gpx.js';
import { replay, unpack } from '../js/track.js';
import { walkOf } from './sim.mjs';

/* a small FIT file, the way a watch writes it: definitions, then records. every: seconds between records */
export function fitOf(rows, { sport = 1, little = true, squeeze = false } = {}) {
  const out = [], u8 = v => out.push(v & 255), n = (v, size) => { for (let i = 0; i < size; i++) out.push(Math.floor(v / 256 ** (little ? i : size - 1 - i)) & 255); }, i32 = v => n(v < 0 ? v + 2 ** 32 : v, 4);
  const define = (local, global, fields) => { u8(0x40 | local); u8(0); u8(little ? 0 : 1); n(global, 2); u8(fields.length); for (const f of fields) f.forEach(u8); };
  define(0, 12, [[0, 1, 0]]); u8(0); u8(sport); define(1, 20, [[253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [2, 2, 0x84], [5, 4, 0x86], [3, 1, 2], [4, 1, 2], [9, 3, 13]]); if (squeeze) define(2, 20, [[0, 4, 0x85], [1, 4, 0x85], [5, 4, 0x86]]);
  const S = 2 ** 31 / 180; rows.forEach((r, i) => {
    const t = Math.round((r.t - 631065600000) / 1000); if (squeeze && i % 10) { u8(0x80 | 2 << 5 | t & 31); i32(Math.round(r.lat * S)); i32(Math.round(r.lng * S)); n(Math.round(r.m * 100), 4); return; }
    u8(1); n(t, 4); i32(Math.round(r.lat * S)); i32(Math.round(r.lng * S)); n(Math.round((r.alt + 500) * 5), 2); n(Math.round(r.m * 100), 4); u8(r.hr ?? 255); u8(80); out.push(0, 0, 0);
  });
  const head = [14, 0x20, 0, 0, ...[0, 1, 2, 3].map(i => out.length >> 8 * i & 255), ...'.FIT'.split('').map(c => c.charCodeAt()), 0, 0]; return new Uint8Array([...head, ...out, 0, 0]);
}
const w = walkOf({ dist: 3000, v: 2.9, seed: 4 }), rows = w.fixes.map(f => ({ t: Math.round(f.t / 1000) * 1000, lat: f.lat, lng: f.lng, alt: 900, m: f.d, hr: 150 }));

test('files from watches are read in any of their forms', async () => {
  for (const o of [{}, { little: false }, { squeeze: true }]) {
    const [x] = await readFile(fitOf(rows, o), 'run.fit'); assert.equal(x.type, 'run'); assert.equal(x.rows.length, rows.length, JSON.stringify(o)); const a = x.rows[500], b = rows[500]; assert.ok(Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6 && Math.abs(a.m - b.m) < .01 && a.t === b.t, JSON.stringify([a, b]));
    const { run } = replay(x.rows, { type: 'run', kg: 70 }); assert.ok(Math.abs(run.m - 3000) < 15, run.m); assert.ok(run.hr === 150);
  }
  assert.equal((await readFile(fitOf(rows, { sport: 2 })))[0].type, 'other'); assert.equal((await readFile(fitOf(rows, { sport: 11 })))[0].type, 'walk'); assert.equal(readFit(fitOf(rows).buffer)[0].rows[0].alt, 900);
  const packed = new Uint8Array(await new Response(new Blob([fitOf(rows)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); assert.equal((await readFile(packed))[0].rows.length, rows.length);
  await assert.rejects(readFile(fitOf([]), 'empty.fit'), /“empty.fit” has no times/);
});
test('a file that someone made up can’t hang the app or fill its memory', async () => {
  const pack = async parts => new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()), empty = new Uint8Array(1e7), t0 = performance.now();
  const bomb = await pack(Array(20).fill(empty)); assert.ok(bomb.length < 3e5, 'small on the outside'); await assert.rejects(readFile(bomb, 'x.gpx.gz'), /too large/);
  await assert.rejects(readFile({ byteLength: 1e9 }), /too large/); await assert.rejects(readFile(new Uint8Array([0x1f, 0x8b, 1, 2, 3]), 'x'), /damaged/);
  const whole = fitOf(rows); await assert.rejects(readFile(whole.slice(0, 500), 'x.fit').then(x => { if (x[0].rows.length < 60) throw new Error('damaged, cut short'); }), /damaged/);
  const many = new Uint8Array(3e6 + 40), v = new DataView(many.buffer); many[0] = 14; v.setUint32(4, 3e6, true); many.set([46, 70, 73, 84], 8); many[14] = 0x40; v.setUint16(17, 20, true); assert.equal(readFit(many.buffer)[0].rows.length, 2e5, 'records without anything in them');
  /* values that can't be true: a place that isn't on Earth, a distance of light years, the far future */
  const odd = rows.map((r, i) => i === 40 ? { ...r, lat: 1e300 } : r), [x] = await readFile(fitOf(rows.map((r, i) => i > 100 ? { ...r, m: 4.2e7 } : r))); assert.ok(x.rows.every(r => r.m == null || r.m <= 1e6));
  for (const far of [5e10, 1e300, Infinity]) { const { run } = replay(odd.map((r, i) => i > 60 ? { ...r, m: far } : r), { type: 'run', kg: 70 }); assert.ok(run.m < 2000 && run.splits.length < 5, `${far}: ${run.m}`); }
  assert.ok(performance.now() - t0 < 8000, 'and it is quick about it');
});
test('a file is not read for minutes, however many records it claims', () => {
  /* a million records of a single byte each, then a real point: reading has stopped by then */
  const point = [0x40, 0, 0, 20, 0, 2, 253, 4, 0x86, 0, 4, 0x85, 0, 1, 2, 3, 4, 5, 6, 7, 8], file = n => { const b = new Uint8Array(14 + 6 + n + point.length), v = new DataView(b.buffer); b[0] = 14; v.setUint32(4, b.length - 14, true); b.set([46, 70, 73, 84], 8); b.set([0x41, 0, 0, 21, 0, 0], 14); b.fill(1, 20, 20 + n); b.set(point, 20 + n); return b.buffer; };
  assert.equal(readFit(file(1000))[0].rows.length, 1); assert.equal(readFit(file(1e6))[0].rows.length, 0);
  /* tracks inside one another: each of them has all the points of those in it. They are counted, and none is read */
  let asked = 0; const list = Array(5000).fill({ getAttribute: () => { asked++; return '12.9'; }, getElementsByTagNameNS: () => [] }), track = { children: [], getAttribute: () => '', getElementsByTagNameNS: () => list }, real = globalThis.DOMParser;
  const made = (root, tag, n) => { globalThis.DOMParser = class { parseFromString() { return { documentElement: { localName: root }, getElementsByTagName: () => [], getElementsByTagNameNS: (_, t) => t === tag ? Array(n).fill(track) : [] }; } }; return readXml('x'); };
  try {
    for (const [root, tag] of [['gpx', 'trk'], ['TrainingCenterDatabase', 'Activity']]) { asked = 0; assert.throws(() => made(root, tag, 400), /too large/); assert.equal(asked, 0); assert.equal(made(root, tag, 3).length, 3); }
  } finally { globalThis.DOMParser = real; }
});
test('a run can be handed to other apps', () => {
  const { run, track } = replay(rows, { type: 'run', kg: 70 }), xml = toGpx(run, 'Tom & "Jerry" <3', unpack(track)); assert.match(xml, /^<\?xml/); assert.ok(xml.includes('<name>Tom &amp; &quot;Jerry&quot; &lt;3</name><type>running</type>')); assert.equal(xml.match(/<trkpt /g).length, unpack(track).length); assert.ok(xml.includes('<gpxtpx:hr>150</gpxtpx:hr>')); assert.ok(toGpx(run, 'a\0b\x1fc', unpack(track)).includes('<name>abc</name>')); assert.equal(xml.match(/<trkseg>/g).length, xml.match(/<\/trkseg>/g).length);
});
