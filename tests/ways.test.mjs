/* The map graph: made-up runs through a town whose streets are known, so that every suggestion can be compared with them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineOf, graph, routes, offWay, packWay, unpackWay, linkOf, readLink, withoutEnds } from '../js/ways.js';
import { cleanProf } from '../js/model.js';

/* streets every 200 m, north to south and west to east, and runs along them from corner to corner. The phone is a few metres off, by a little more or less from step to step */
const HOME = [12.9763, 77.5929], M = 111195, K = M * Math.cos(HOME[0] * Math.PI / 180), geo = (x, y) => [HOME[0] + y / M, HOME[1] + x / K], xy = ([lat, lng]) => [(lng - HOME[1]) * K, (lat - HOME[0]) * M];
let seed = 7; const luck = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (...corners) => { const rows = [], o = [0, 0], off = i => o[i] = o[i] * .95 + (luck() - .5) * 2.6; corners.forEach(([x, y], i) => { const [a, b] = corners[i - 1] || [x, y], n = Math.max(1, Math.round(Math.hypot(x - a, y - b) * 200 / 8)); for (let j = 1; j <= n; j++) { const [lat, lng] = geo((a + (x - a) * j / n) * 200 + off(0), (b + (y - b) * j / n) * 200 + off(1)); rows.push([rows.length * 3, lat, lng, null, 0, 0, 0, rows.length ? 0 : 1, 0]); } }); return rows; };
const street = p => { const [x, y] = xy(p); return Math.min(...[x, y].map(v => Math.abs(v - Math.round(v / 200) * 200))); }, worst = pts => Math.max(...pts.map(street)), from = (p, x, y) => Math.hypot(xy(p)[0] - x, xy(p)[1] - y);
const NORTH = run([0, 0], [0, 6], [3, 6], [3, 0], [0, 0]), EAST = run([0, 0], [6, 0], [6, 3], [0, 3], [0, 0]), of = (rows, more) => ({ ...lineOf(rows), ...more });

test('a run becomes a line, and a break in it is no way', () => {
  const all = lineOf(NORTH), few = lineOf(NORTH, 3); assert.ok(Math.abs(few.m - 3600) < 40, String(few.m)); assert.ok(all.m >= few.m && all.m < 3800, String(all.m)); assert.ok(few.pts.length < all.pts.length / 4, String(few.pts.length)); for (const p of all.pts) assert.ok(offWay(few.pts, p) <= 3.01);
  const [a, b] = [run([0, 0], [0, 3]), run([3, 3], [3, 0])], torn = lineOf([...a, ...b.map((r, i) => [...r.slice(0, 7), 0, 0])]); assert.equal(torn.pts.filter(p => p[2]).length, 2, 'a jump of 600 m, although nothing marks it'); assert.ok(torn.m < 1500, String(torn.m));
  assert.equal(lineOf([]), null); assert.equal(lineOf([[0, 0, 0, null, 0, 0, 0, 0, 0], [1, 0, 0, null, 0, 0, 0, 0, 0]]), null, 'a run without positions');
});
test('new rounds are made of pieces of several runs', async () => {
  const g = await graph([of(NORTH, { d: 'a' }), of(EAST, { d: 'b' })], HOME), found = await routes(g, 4800); assert.ok(found.length >= 2, String(found.length)); const made = found.filter(r => !r.of); assert.ok(made.length, 'something that nobody has run as a whole');
  for (const r of found) { assert.ok(r.m > 4800 * .7 && r.m < 4800 * 1.36, String(r.m)); assert.ok(worst(r.pts) < 15, `${worst(r.pts)} m from any street`); assert.ok(r.away < 60, String(r.away)); }
  /* both runs share the block next to home, and cross at its far corner. Only by turning there one gets the big round about both, of 4.8 km */
  const big = made.find(r => r.shape === 'round' && Math.abs(r.m - 4800) < 150); assert.ok(big, found.map(r => `${r.shape} ${r.m}`).join()); assert.ok(big.pts.some(p => from(p, 0, 1200) < 30 || from(p, 600, 1200) < 30) && big.pts.some(p => from(p, 1200, 0) < 30 || from(p, 1200, 600) < 30), 'which leads over both');
});
test('a route that somebody sent is suggested, also to somebody without any runs', async () => {
  const [r] = await routes(await graph([of(EAST, { sent: true, name: 'Lake loop' })], geo(200, 40)), 3600); assert.equal(r.of.name, 'Lake loop'); assert.equal(r.shape, 'round'); assert.ok(r.away < 60, 'it starts where the round comes closest, and not where the other person lives');
  const mixed = await routes(await graph([of(NORTH), of(EAST, { sent: true })], HOME), 4800); assert.ok(mixed.some(r => !r.of && r.sent > .2 && r.sent < .8), 'and parts of it become parts of new ones');
});
test('what somebody has run themselves is only offered once, and never as new', async () => {
  const again = Array.from({ length: 6 }, (_, i) => of(NORTH, { d: String(i) })), found = await routes(await graph([...again, of(EAST)], HOME), 3600), made = found.filter(r => !r.of); assert.equal(found.length - made.length, 1, 'one of the seven'); assert.ok(made.length >= 2, String(made.length));
  for (const r of made) for (const rows of [NORTH, EAST]) assert.ok(r.pts.some(p => offWay(lineOf(rows).pts, p) > 60) || lineOf(rows).pts.some(p => offWay(r.pts, p) > 60), 'it differs from both');
});
test('the length that was asked for counts more than new ground', async () => {
  const laps = of(run([0, 0], [0, 4], [2, 4], [2, 0], [0, 0], [0, 4], [2, 4])), [first] = await routes(await graph([laps], HOME), 3300); assert.ok(first.of && Math.abs(first.m / 3300 - 1) < .12, `one and a half times around, of ${Math.round(laps.m)} m, and not once around: ${Math.round(first.m)} m`);
});
test('runs that begin at the same door lead on into each other', async () => {   // no run has ever led past it
  const [r] = await routes(await graph([of(NORTH), of(EAST)], HOME), 2400); assert.equal(r.shape, 'round'); assert.ok(Math.abs(r.m - 2400) < 60, String(r.m)); for (const [x, y] of [[0, 0], [600, 0], [600, 600], [0, 600]]) assert.ok(r.pts.some(p => from(p, x, y) < 40), `around the block, over ${x}, ${y}`);
});
test('a way that ends goes there and back, and towards the person when it leads past', async () => {
  const line = of(run([0, 0], [0, 10])), [back] = await routes(await graph([line], HOME), 3000); assert.equal(back.shape, 'back'); assert.ok(Math.abs(back.m - 3000) < 700, String(back.m)); assert.ok(from(back.pts.at(-1), 0, 0) < 60);
  const [way] = await routes(await graph([line], geo(0, 2000)), 2000); assert.equal(way.shape, 'way'); assert.ok(from(way.pts[0], 0, 2000) < 60, 'it starts at the end that is close');
  const [open] = await routes(await graph([of(run([0, 0], [0, 6], [3, 6], [3, 0], [2, 0]))], HOME), 3400); assert.equal(open.shape, '', 'neither round nor one way: it ends 400 m from its start');
  const [laps] = await routes(await graph([of(run([0, 0], [0, 3], [3, 3], [3, 0], [0, 0], [0, 3], [3, 3], [3, 0], [0, 0]))], HOME), 4800); assert.ok(laps.of && laps.shape === 'round', 'twice around the block is no way back: ' + laps.shape);
  const [same] = await routes(await graph([of(run([0, 0], [0, 6], [0, 0]))], HOME), 2400); assert.ok(same.of && same.shape === 'back', 'and out and home again is no round: ' + same.shape);
});
test('only what is near counts, and nothing comes of nothing', async () => {
  assert.deepEqual(await routes(await graph([], HOME), 5000), []); assert.deepEqual(await routes(await graph([of(NORTH)], geo(30000, 0)), 3600), []); assert.deepEqual(await routes(await graph([of(NORTH)], geo(9000, 0)), 3600), [], 'nobody goes 9 km to run 4');
  assert.deepEqual(await routes(await graph([of(NORTH)], HOME), 40000), []);
});
test('it lets the screen go on in between, and stops when nobody waits any more', async () => {
  let n = 0; const lines = [of(NORTH), of(EAST)], g = await graph(lines, HOME, async () => { n++; }); assert.equal(n, 2); await routes(g, 4800, 4, async () => { n++; }); assert.ok(n > 10, String(n));
  const stop = async () => { throw new Error('over'); }; await assert.rejects(graph(lines, HOME, stop), /over/); await assert.rejects(routes(g, 4800, 4, stop), /over/);
});
test('how far somebody is from a route', () => { const { pts } = lineOf(NORTH); assert.ok(offWay(pts, geo(0, 500)) < 7); assert.ok(Math.abs(offWay(pts, geo(-150, 500)) - 150) < 7); assert.ok(Math.abs(offWay([[...geo(0, 0), 1], [...geo(0, 100), 0], [...geo(0, 900), 1], [...geo(0, 1000), 0]], geo(0, 500)) - 400) < 1, 'a break is no way'); });

/* ---------- links ---------- */
const PAGE = 'https://example.org/fitness-tracker/';
test('a route survives a link, also inside a message', () => {
  const { pts, m } = lineOf(EAST), link = linkOf({ type: 'walk', name: 'Ama’s loop. (Sundays!) 100% ~flat~', pts }, PAGE); assert.ok(link.startsWith(PAGE + '#route=w1.')); assert.ok(link.length < 700, String(link.length)); assert.match(link, /^[\w:/.%#=~-]+$/, 'nothing that a messenger would cut off');
  for (const text of [link, `Try this one: ${link} See you!`, `(${link})`, `${link}.`, `“${link}”`]) { const r = readLink(text); assert.equal(r?.name, 'Ama’s loop. (Sundays!) 100% ~flat~', text.slice(0, 30)); assert.equal(r.type, 'walk'); assert.ok(Math.abs(r.m - m) < m * .06); for (const p of pts) assert.ok(offWay(r.pts, p) < 6); }
  const torn = readLink(linkOf({ type: 'run', pts: [...lineOf(run([0, 0], [0, 3])).pts, ...lineOf(run([3, 3], [3, 0])).pts] }, PAGE)); assert.equal(torn.pts.filter(p => p[2]).length, 2, 'with its breaks'); assert.equal(torn.name, ''); assert.equal(torn.type, 'run');
  assert.deepEqual(unpackWay(packWay([[-33.86785, 151.20732, 1], [-33.8712, 151.2, 0]])).pts, [[-33.86785, 151.20732, 1], [-33.8712, 151.2, 0]]);
});
test('a link holds the way and not when or how fast it was run', () => { const slow = EAST.map(r => [r[0] * 3, r[1], r[2], 900, 5, 180, 90, r[7], r[0] * 4]); assert.equal(linkOf({ type: 'run', name: 'x', pts: lineOf(slow).pts, t: 1.7e12, d: '2026-01-01', hr: 180, id: 'secret' }, PAGE), linkOf({ type: 'run', name: 'x', pts: lineOf(EAST).pts }, PAGE)); });
test('a link that was cut short or made up leads nowhere', () => {
  const link = linkOf({ type: 'run', name: 'Lake', pts: lineOf(EAST).pts }, PAGE), at = link.indexOf('#'); for (let n = at; n < link.length; n += 3) assert.equal(readLink(link.slice(0, n)), null, String(n));
  for (const bad of [undefined, null, '', 'hello', {}, '#route=', '#route=r1', '#route=r1..000', '#route=r1.AAAA.000', '#route=x9.' + link.slice(at + 10), link.replace('.Lake', '.Late'), '#route=r1.' + 'A'.repeat(50000)]) assert.equal(readLink(bad), null, String(bad).slice(0, 40));
  for (const bad of [undefined, 5, [], '', '~', '~~~~', 'A', '////', '_'.repeat(400), '-'.repeat(12001), packWay([[95, 10, 1], [95.1, 10, 0]]), packWay([[10, 200, 1], [10.1, 200, 0]]), packWay([[1, 1, 1], [1.0001, 1, 0]]), packWay([[1, 1, 1], [9, 9, 0]]), packWay(Array.from({ length: 1300 }, (_, i) => [10 + i * 1e-4, 10, 0]))]) assert.equal(unpackWay(bad), null, String(bad).slice(0, 30));
});
test('a name from a link is short and plain', () => { const { pts } = lineOf(EAST), name = readLink(linkOf({ type: 'run', name: '  a\n\u202Eb\u0000  <b>c</b> ' + 'x'.repeat(200), pts }, PAGE)).name; assert.ok(name.startsWith('a b <b>c</b> x')); assert.ok(name.length <= 60); });
test('the way to somebody’s door stays out of a link', () => {
  /* once around, past home in the middle, and around on the other side. Also when only the corners are left of it */
  const rows = run([0, 0], [0, 6], [3, 6], [3, 0], [0, 0], [0, -6], [-3, -6], [-3, 0], [0, 0]);
  for (const line of [lineOf(rows), lineOf(rows, 3)]) for (const luck of [0, .5, .999]) { const r = withoutEnds(line, () => luck), least = 250 + 150 * luck; for (const p of r.pts) assert.ok(from(p, 0, 0) > least - 15, `${from(p, 0, 0)} m from home`); assert.equal(r.pts.filter(p => p[2]).length, 2, 'two pieces are left'); assert.ok(r.m > 4500 && r.m < line.m - 4 * (least - 15), String(r.m)); assert.ok(Math.min(...r.pts.map(p => from(p, 0, 0))) < least + 45); }
  assert.equal(withoutEnds(lineOf(run([0, 0], [0, 2], [0, 0]))), null, 'too little would be left');
});
test('routes that were sent are kept once, and nothing else with them', () => {
  const way = packWay(lineOf(EAST, 3).pts), one = { way, type: 'walk', name: 'Lake loop', t: 5 }; assert.deepEqual(cleanProf({ routes: [{ ...one, evil: 1 }, { ...one, name: 'again' }, { way: '<script>' }, { way: 5 }, null, 'x'] }).routes, [one]);
  assert.equal(cleanProf({ routes: [{ way, type: 'swim' }] }).routes[0].type, 'run'); assert.ok(!('routes' in cleanProf({ routes: 'x' }))); assert.equal(cleanProf({ routes: Array.from({ length: 300 }, (_, i) => ({ way: way + 'A'.repeat(i) })) }).routes.length, 100);
});
