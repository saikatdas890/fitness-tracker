/* Activity files. XML needs a browser, so GPX and TCX are read in the flow tests; what is written, and FIT, are checked here. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFit, readFile, toGpx } from '../js/gpx.js';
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
test('a file that is cut off, or made to fill the memory, is turned away in plain words', async () => {
  const whole = fitOf(rows); for (const n of [15, 20, 40]) await assert.rejects(readFile(whole.slice(0, n)), e => e.message === 'This file is damaged, so it can’t be read.', `${n} bytes`);
  const zeros = new Uint8Array(1 << 20); let left = 80; const bomb = new Uint8Array(await new Response(new ReadableStream({ pull(c) { left-- ? c.enqueue(zeros) : c.close(); } }).pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  assert.ok(bomb.length < 1e5); await assert.rejects(readFile(bomb), /too big/); await assert.rejects(readFile({ byteLength: 1e9 }), /too big/); await assert.rejects(readFile(bomb.slice(0, 5000)), /damaged/, 'cut off in the middle');
  /* a million records of no bytes at all: only their headers */
  const none = new Uint8Array(1.1e6); none.set([14, 0x20, 0, 0, ...[0, 1, 2, 3].map(i => 1.09e6 >> 8 * i & 255), ...'.FIT'.split('').map(c => c.charCodeAt()), 0, 0, 0x40, 0, 0, 21, 0, 0]); await assert.rejects(readFile(none), /too big/);
  await assert.rejects(readFile(new TextEncoder().encode('<!DOCTYPE gpx [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><gpx><trk><name>&b;</name></trk></gpx>')), /damaged/);
});
test('a run can be handed to other apps', () => {
  const { run, track } = replay(rows, { type: 'run', kg: 70 }), xml = toGpx(run, 'Tom & "Jerry" <3', unpack(track)); assert.match(xml, /^<\?xml/); assert.ok(xml.includes('<name>Tom &amp; &quot;Jerry&quot; &lt;3</name><type>running</type>')); assert.equal(xml.match(/<trkpt /g).length, unpack(track).length); assert.ok(xml.includes('<gpxtpx:hr>150</gpxtpx:hr>')); assert.equal(xml.match(/<trkseg>/g).length, xml.match(/<\/trkseg>/g).length);
});
