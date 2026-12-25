/* The map graph: every run and walk recorded here, and each route that somebody sent, laid over each other. Where two of them meet one can turn from one into the other,
   so a new round can be made of pieces of several. It is made on the phone whenever it is needed, and stays there. Pure, so tests can run it without a map.

     lineOf(rows, e)              the way of a run: { pts: [[lat, lng, 1 where a new piece begins], ...], m: metres }. With e, points that lie within so many metres of the way are left out
     graph(lines, at, rest)       lines near a place, at: [lat, lng]. sent: true on a line that came from somebody else
     routes(graph, m, n, rest)    up to n routes of about m metres close to the place, the best first
     offWay(pts, at)              how many metres somebody is from a route
     linkOf(route), readLink()    a route as a link that somebody else can open

   The land is divided into squares of 40 m. The graph keeps where the lines cross the sides of these squares, as the average of all that cross a side: such a place lies on the
   real way, and runs of different days meet in the same ones. Two places that follow each other on a line are linked, and a link knows how many lines took it. Where lines begin and
   end there is a place too: mostly it is the same door, and through it one can go on from any of them to any other.

   With hundreds of runs this takes a phone a second or two. rest() is awaited in between, so that the screen can be used meanwhile, and throws once nobody waits for the answer any more. */
import { onEarth, thin } from './track.js';

const SIDE = 40, REACH = 15000, M = 111195;   // m: of a square, how far away a line still matters, and one degree north
const flat = ([lat, lng]) => { const k = M * Math.cos(lat * Math.PI / 180); return { to: p => [(p[1] - lng) * k, (p[0] - lat) * M], back: ([x, y]) => [lat + y / M, lng + x / k] }; };
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), length = l => l.reduce((s, p, i) => i && !p[2] ? s + gap(p, l[i - 1]) : s, 0);

/* A break in the recording is no way: nobody knows how it went on there */
export function lineOf(rows, e = 0) {
  const pts = [], xy = []; let f = null;
  for (const r of rows) { if (!onEarth(r[1], r[2]) || (!r[1] && !r[2])) continue; f ||= flat([r[1], r[2]]); const p = f.to([r[1], r[2]]), was = xy.at(-1), fresh = !was || r[7] || gap(was, p) > 120 ? 1 : 0; xy.push([p[0], p[1], fresh, pts.length]); pts.push([r[1], r[2], fresh]); }
  const few = e ? thin(xy, e) : xy; return pts.length > 1 ? { pts: few.map(p => pts[p[3]]), m: length(few) } : null;
}

/* ---------- the graph ---------- */
const key = (across, i, j) => ((i + 512) * 1024 + j + 512) * 2 + across;   // the left side of square i, j, or the lower one when across is 1
export async function graph(lines, at, rest) {
  const f = flat(at), sides = new Map(), near = [], doors = [], door = (p, s) => { let d = doors.find(d => gap(d.p, p) < 30); if (!d) doors.push(d = { k: -1 - doors.length, p }); return { k: d.k, x: p[0], y: p[1], s }; };
  const side = k => { let s = sides.get(k); if (!s) sides.set(k, s = { x: 0, y: 0, n: 0, to: new Map() }); return s; };
  const link = (a, b, line, who) => { const A = side(a), l = A.to.get(b) || { n: 0, who: 0, last: -1 }; if (l.last === line) return; l.last = line; l.n += who ? 1 : 0; l.who |= who; A.to.set(b, l); side(b).to.set(a, l); };
  for (const [n, line] of lines.entries()) {
    await rest?.(); const pts = line.pts.map(p => [...f.to(p), p[2]]); if (!pts.some(p => Math.hypot(p[0], p[1]) < REACH)) continue; near.push({ ...line, xy: pts });
    let seen = [], s = 0, was = null; const done = () => { seen.forEach((v, i) => { const x = side(v.k); x.x += v.x; x.y += v.y; x.n++; if (i && seen[i - 1].k !== v.k) link(seen[i - 1].k, v.k, n, line.sent ? 2 : 1); }); seen = []; };
    for (const p of pts) {
      const away = Math.max(Math.abs(p[0]), Math.abs(p[1])) > REACH; if (p[2] || !was || away) { done(); was = away ? null : p; if (p === pts[0] && !away) seen.push(door(p, 0)); continue; }
      const d = [p[0] - was[0], p[1] - was[1]], hits = [];
      for (const c of [0, 1]) for (let i = Math.floor(Math.min(was[c], p[c]) / SIDE) + 1, end = Math.floor(Math.max(was[c], p[c]) / SIDE); i <= end; i++) { const t = (i * SIDE - was[c]) / d[c], o = was[1 - c] + d[1 - c] * t, j = Math.floor(o / SIDE); hits.push({ t, k: c ? key(1, j, i) : key(0, i, j), x: c ? o : i * SIDE, y: c ? i * SIDE : o }); }
      const l = gap(p, was); for (const h of hits.sort((a, b) => a.t - b.t)) { h.s = s + l * h.t; const top = seen.at(-1); if (top?.k === h.k && h.s - top.s < SIDE) seen.pop(); else seen.push(h); }   // a position that jumps over a side and back again
      s += l; was = p; if (p === pts.at(-1)) seen.push(door(p, s));
    }
    done();
  }
  for (const s of sides.values()) { s.x /= s.n; s.y /= s.n; }
  /* Two lines that cross inside a square meet there, even if nobody has turned yet. And around a corner of the squares one and the same street can lead over different sides */
  for (const [k, s] of sides) {
    if (k < 0) continue; const c = k % 2, j = (k - c) / 2 % 1024 - 512, i = Math.floor(k / 2048) - 512;
    if (!c) { const e = key(0, i + 1, j), low = key(1, i, j), up = key(1, i, j + 1); if (s.to.has(e) && sides.get(low)?.to.has(up)) for (const a of [k, e]) for (const b of [low, up]) if (!sides.get(a).to.has(b)) link(a, b, -2, 0); }
    for (const [a, b] of c ? [[i, j], [i + 1, j]] : [[i, j], [i, j + 1]]) for (const o of [key(1, a - 1, b), key(1, a, b), key(0, a, b - 1), key(0, a, b)]) { const t = sides.get(o); if (t && t !== s && !s.to.has(o) && Math.hypot(s.x - t.x, s.y - t.y) < 15) link(k, o, -2, 0); }
  }
  const ids = new Map([...sides.keys()].map((k, i) => [k, i])), xy = [...sides.values()].map(s => [s.x, s.y]);
  return { at, lines: near, xy, to: [...sides.values()].map((s, a) => [...s.to].map(([k, l]) => { const b = ids.get(k); return { b, m: gap(xy[a], xy[b]), n: l.n, who: l.who }; })) };
}

/* ---------- finding routes ---------- */
/* The best way from one place to all others, or until one is reached: well-trodden ones are preferred a little. dear: places to keep away from while there is another way */
function spread({ to }, from, most, dear, until) {
  const cost = new Float64Array(to.length).fill(Infinity), m = new Float64Array(to.length), before = new Int32Array(to.length).fill(-1), heap = [[0, from]]; cost[from] = 0;
  while (heap.length) {
    const [c, a] = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= last[0]) break; heap[i] = heap[k]; i = k; } heap[i] = last; }
    if (a === until) break; if (c > cost[a] || m[a] > most) continue;
    for (const l of to[a]) { const d = c + l.m * (l.n ? 1 + .4 / l.n : 2) * (dear?.[l.b] ? 6 : 1); if (d >= cost[l.b]) continue; cost[l.b] = d; m[l.b] = m[a] + l.m; before[l.b] = a; let i = heap.push(0) - 1; while (i && heap[(i - 1) >> 1][0] > d) { heap[i] = heap[(i - 1) >> 1]; i = (i - 1) >> 1; } heap[i] = [d, l.b]; }
  }
  return { cost, m, way(b) { const out = []; for (; b >= 0; b = before[b]) out.push(b); return out.reverse(); } };
}
/* the ground that a line covers, in squares of 25 m and those around them, and how much of another line lies on it */
const steps = l => { const out = []; l.forEach((p, i) => { const q = l[i - 1], n = i && !p[2] ? Math.max(1, Math.ceil(gap(p, q) / 15)) : 1; for (let j = 1; j < n; j++) out.push([q[0] + (p[0] - q[0]) * j / n, q[1] + (p[1] - q[1]) * j / n, 0]); out.push(p); }); return out; };
const spot = (x, y) => Math.floor(x / 25) * 65536 + Math.floor(y / 25), ground = l => { const s = new Set(); for (const [x, y] of steps(l)) for (const i of [-25, 0, 25]) for (const j of [-25, 0, 25]) s.add(spot(x + i, y + j)); return s; };
const share = (l, on) => { const p = steps(l); return p.filter(([x, y]) => on.has(spot(x, y))).length / p.length; }, alike = (a, b) => Math.min(share(a.xy, b.on ||= ground(b.xy)), share(b.xy, a.on ||= ground(a.xy)));
/* how much of a line is walked twice: steps that come close to another one from at least 120 m earlier or later on. back: count only those that go the other way there, which laps don't */
function twice(l, back) {
  const p = steps(l), by = new Map(), head = i => { const a = p[Math.max(0, i - 2)], b = p[Math.min(p.length - 1, i + 2)]; return [b[0] - a[0], b[1] - a[1]]; }, turned = (i, j) => { const a = head(i), b = head(j); return a[0] * b[0] + a[1] * b[1] < 0; }; p.forEach(([x, y], i) => { const k = spot(x, y); if (!by.has(k)) by.set(k, []); by.get(k).push(i); }); let n = 0;
  p.forEach(([x, y], i) => { for (const a of [-25, 0, 25]) for (const b of [-25, 0, 25]) for (const j of by.get(spot(x + a, y + b)) || []) { const d = Math.abs(i - j); if (d > 8 && d < p.length - 8 && gap(p[j], [x, y]) < 25 && (!back || turned(i, j))) { n++; return; } } }); return n / p.length;
}
/* a, b, c, b, d: into a dead end and out again, which nobody needs */
const straight = way => { const out = []; for (const a of way) { if (out.at(-2) === a) out.pop(); else if (out.at(-1) !== a) out.push(a); } return out; };

/* Resolves to nothing it can't show: [{ pts, m, shape: 'round' | 'back' | 'way' or '' when it ends not far from its start, away: metres to its start, of: the line it is, or undefined for a new one, sent: how much of it others brought }] */
export async function routes(g, want, most = 4, rest) {
  const { xy, to, at } = g, f = flat(at), found = [], add = (l, x) => { const m = length(l); if (m < want * .72 || m > want * 1.35) return; const off = Math.abs(m / want - 1), again = x.shape === 'back' ? 1 : twice(l); found.push({ ...x, xy: l, m, away: Math.hypot(l[0][0], l[0][1]), bad: 2.2 * off + 8 * Math.max(0, off - .12) + 1.2 * again + Math.hypot(l[0][0], l[0][1]) / Math.max(want, 3000) * .8 + (x.of ? x.of.sent ? -.2 : -.1 : 0) }); };
  /* what somebody did as a whole. One that ends where it began can be joined anywhere, so it starts at its nearest point */
  for (const line of g.lines) {
    let l = line.xy; if (line.m < want * .72 || line.m > want * 1.35) continue; await rest?.(); const ends = gap(l[0], l.at(-1)), d = l.map(p => Math.hypot(p[0], p[1])), near = d.indexOf(Math.min(...d)); if (d[near] > 3000) continue;
    if (ends < 150 && !l.some((p, i) => i && p[2])) l = [...l.slice(near), ...l.slice(0, near + 1)].map(p => [p[0], p[1], 0]); else if (d.at(-1) < d[0]) l = [...l].reverse().map((p, i, r) => [p[0], p[1], i && r[i - 1][2]]);
    add(l, { shape: ends < 150 ? 'round' : ends > line.m * .25 ? 'way' : '', of: line });
  }
  /* what nobody did as a whole: out to a place, and back by another way if there is one */
  const part = new Int32Array(xy.length).fill(-1), parts = []; for (let a = 0; a < xy.length; a++) if (part[a] < 0) { const id = parts.length, todo = [a]; part[a] = id; let m = 0, start = a; while (todo.length) { const b = todo.pop(); if (Math.hypot(...xy[b]) < Math.hypot(...xy[start])) start = b; for (const l of to[b]) { m += l.m / 2; if (part[l.b] < 0) { part[l.b] = id; todo.push(l.b); } } } parts.push({ m, start }); }
  const close = new Map(); xy.forEach(([x, y], i) => { const k = spot(x, y); if (!close.has(k)) close.set(k, []); close.get(k).push(i); });
  const avoid = (way, had) => { const dear = had ? had.slice() : new Uint8Array(xy.length); for (const a of way) for (const i of [-25, 0, 25]) for (const j of [-25, 0, 25]) for (const b of close.get(spot(xy[a][0] + i, xy[a][1] + j)) || []) if (gap(xy[a], xy[b]) < 30) dear[b] = 1; return dear; };
  for (const { start } of parts.filter(p => p.m > want * .35 && Math.hypot(...xy[p.start]) < 3000).sort((a, b) => Math.hypot(...xy[a.start]) - Math.hypot(...xy[b.start])).slice(0, 3)) {
    const angle = v => Math.atan2(xy[v][1] - xy[start][1], xy[v][0] - xy[start][0]), out = spread(g, start, want * .62), via = new Map(), who = way => { let m = 0, by = 0; way.forEach((b, i) => { const l = i && to[way[i - 1]].find(l => l.b === b); if (l) { m += l.m; if (l.who === 2) by += l.m; } }); return m ? by / m : 0; };
    for (let v = 0; v < xy.length; v++) if (out.cost[v] < Infinity && out.m[v] > want * .2 && out.m[v] < want * .6) { const turn = Math.floor((angle(v) / Math.PI + 1) * 7.999), k = turn * 4 + Math.floor((out.m[v] / want - .2) * 9.99), x = out.cost[v] / gap(xy[v], xy[start]); if (!(via.get(k)?.x <= x)) via.set(k, { v, x }); }
    for (const { v } of via.values()) {
      await rest?.(); const there = out.way(v), dear = avoid(there);
      const back = spread(g, v, want * 1.1, dear), round = (...ways) => { const way = straight([...there, ...ways.flat()]); if (way.length > 8) add(way.map(a => xy[a]), { shape: 'round', sent: who(way) }); }; if (back.cost[start] < Infinity) round(back.way(start).slice(1));
      /* wider ones go over a second place, and keep away from both ways on the last one home */
      let next = -1, off = .15; for (const { v: w } of via.values()) { const o = Math.abs((out.m[v] + back.m[w] + out.m[w]) / want - 1); if (o < off && back.cost[w] < Infinity && Math.cos(angle(v) - angle(w)) < .87) { next = w; off = o; } }
      if (next >= 0) { await rest?.(); const on = back.way(next), last = spread(g, next, want, avoid(on, dear), start); if (last.cost[start] < Infinity) round(on.slice(1), last.way(start).slice(1)); }
      if (Math.abs(out.m[v] * 2 / want - 1) < .2) add([...there, ...there.slice(0, -1).reverse()].map(a => xy[a]), { shape: 'back', sent: who(there) });
    }
  }
  /* All of them different. What somebody has run themselves is no news to them, so only one of those is shown while there is something else, and there is room for a new round. What is put together from
     pieces and comes out as a line that is known already, isn't called new */
  const best = [], known = r => r.of && !r.of.sent, had = r => !r.of && g.lines.some(l => Math.abs(l.m / r.m - 1) < .12 && alike(r, l) > .85); found.sort((a, b) => a.bad - b.bad);
  for (const [own, whole] of [[1, most - 1], [most, most]]) for (const r of found) {
    await rest?.(); if (best.length === most || best.includes(r) || (known(r) && best.filter(known).length >= own) || (r.of && best.filter(b => b.of).length >= whole)) continue; if (best.some(b => alike(r, b) > .7) || had(r)) continue;
    if (r.shape === 'round' && twice(r.xy, true) > .6) r.shape = 'back'; best.push(r);
  }
  return best.sort((a, b) => a.bad - b.bad).map(({ xy, bad, on, ...r }) => ({ ...r, pts: thin(xy.map(p => [p[0], p[1], p[2] || 0]), 4).map(p => [...f.back(p), p[2] || 0]) }));
}

/* how many metres somebody is from a route */
export function offWay(pts, at) {
  const f = flat(at), l = pts.map(p => [...f.to(p), p[2]]); let best = Infinity;
  l.forEach((p, i) => { const q = i && !p[2] ? l[i - 1] : p, d = [p[0] - q[0], p[1] - q[1]], t = Math.max(0, Math.min(1, -(q[0] * d[0] + q[1] * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1))); best = Math.min(best, Math.hypot(q[0] + d[0] * t, q[1] + d[1] * t)); }); return best;
}

/* ---------- a route as a link ---------- */
const SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', MOST = 600;   // that no messenger changes, and points in a link
const check = t => { let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 46656; return h.toString(36).padStart(3, '0'); };   // shows a link that was cut short
export function packWay(pts) {
  let out = '', was = [0, 0]; const put = d => { let u = d < 0 ? -2 * d - 1 : 2 * d; while (u >= 32) { out += SIGNS[32 + u % 32]; u = Math.floor(u / 32); } out += SIGNS[u]; };
  pts.forEach((p, i) => { if (i && p[2]) out += '~'; for (const c of [0, 1]) { const v = Math.round(p[c] * 1e5); put(v - was[c]); was[c] = v; } }); return out;
}
/* null for anything that is no route. A link can come from anybody */
export function unpackWay(text) {
  if (typeof text !== 'string' || text.length > 12000 || !/^[\w~-]+$/.test(text)) return null; const pts = [], was = [0, 0]; let i = 0;
  while (i < text.length) {
    const fresh = text[i] === '~' ? 1 : 0; i += fresh; for (const c of [0, 1]) { let u = 0, f = 1, x; do { x = SIGNS.indexOf(text[i++]); if (x < 0 || f > 1e9) return null; u += (x & 31) * f; f *= 32; } while (x >= 32); was[c] += u % 2 ? -(u + 1) / 2 : u / 2; }
    const p = [was[0] / 1e5, was[1] / 1e5, pts.length ? fresh : 1]; if (!onEarth(p[0], p[1]) || pts.length >= MOST * 2) return null; pts.push(p);
  }
  if (pts.length < 2) return null; const f = flat(pts[0]), m = length(pts.map(p => [...f.to(p), p[2]])); return m >= 100 && m <= 2e5 ? { pts, m: Math.round(m) } : null;
}
/* route: { type: 'run' | 'walk', name, pts } */
export function linkOf({ type, name = '', pts }, page) {
  const f = flat(pts[0]), l = pts.map(p => [...f.to(p), p[2]]); let e = 4, few = thin(l, e); while (few.length > MOST) few = thin(l, e *= 1.5);
  const text = [type === 'walk' ? 'w1' : 'r1', packWay(few.map(p => [...f.back(p), p[2]])), encodeURIComponent(name.trim().slice(0, 60)).replace(/[.~!*'()]/g, c => '%' + c.charCodeAt(0).toString(16))].filter(Boolean).join('.'); return `${page}#route=${text}.${check(text)}`;
}
/* text: the link, also inside a message. Null when there is none in it that is whole */
export function readLink(text) {
  const [, body, sum] = /#route=([rw]1\.[\w~-]+(?:\.[\w%-]+)?)\.([0-9a-z]{3})(?![\w%-])/.exec(String(text || '').slice(0, 30000)) || []; if (!body || check(body) !== sum) return null;
  const [what, way, name = ''] = body.split('.'), r = unpackWay(way); let said = ''; try { said = decodeURIComponent(name); } catch {} return r && { type: what === 'w1' ? 'walk' : 'run', name: said.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60), way, ...r };
}
/* Without what lies around its start and its end, so that a link doesn't lead to somebody's door. How far is left to chance, or it could be calculated back. Null when too little is left */
export function withoutEnds({ pts, ...line }, chance = Math.random) {
  const f = flat(pts[0]), l = steps(pts.map(p => [...f.to(p), p[2]])), ends = [l[0], l.at(-1)].map(p => [p, 250 + 150 * chance()]), out = []; let cut = true;
  for (const p of l) { const off = ends.some(([e, r]) => gap(p, e) < r); if (!off) out.push([p[0], p[1], cut || p[2] ? 1 : 0]); cut = off; } const m = length(out); return m > 500 ? { ...line, pts: out.map(p => [...f.back(p), p[2]]), m } : null;
}
