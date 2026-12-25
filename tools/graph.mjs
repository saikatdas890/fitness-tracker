/* The knowledge graph of this project's code: what there is, where it is, and how it hangs together.
   It answers in a few lines what would otherwise take opening whole files, which is what costs an AI most of its tokens.

     node tools/graph.mjs                      every file and what it is for
     node tools/graph.mjs saveRun trackOf      parts: their code, what they use, what uses them, which tests try them
     node tools/graph.mjs store.js             what is in a file, without its code
     node tools/graph.mjs begin ft-look .strip a message between the web app and the iPhone app, something that is saved, a style
     node tools/graph.mjs "same as yesterday"  anything else is searched for, also in the words people see
     node tools/graph.mjs code recorder        all of a part that is too long to be shown without asking; recorder.fix for one piece of it

   The files are read each time, so there is nothing to keep up to date. JavaScript is followed exactly: tests/graph.test.mjs checks that.
   Swift is followed by name, and only where the code says which type is meant: a missing link is possible there, a wrong one is not likely. */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { posix } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/* long, and written by others or by a script: known by name, never opened */
export const CLOSED = /^(vendor|js\/vendor|vision|fonts|screenshots)\/|^js\/icons\.js$|^foods\.json$|^tools\/dishes\/.*\.json$|\.(png|svg|woff2|wasm|pbxproj|xcscheme|colorset|appiconset|storekit)\b|\.xcassets\/|LICENSE/;
const list = (dir = '') => readdirSync(ROOT + dir, { withFileTypes: true }).flatMap(f => {
  const path = dir + f.name; return f.isDirectory() ? (/^(\.git|node_modules)$/.test(f.name) ? [] : list(path + '/')) : /^\.(git|DS)/.test(f.name) ? [] : [path];
});
export const tokens = n => Math.round((n.length ?? n) / 4);   // near enough to compare with
const clip = (s, n) => s.length > n ? s.slice(0, n - 1).replace(/[\s,;:.]+$/, '') + '…' : s;
const words = s => s.replace(/^[/*#\s]+|[\s*/]+$/g, '').replace(/\s*\n\s*(?:\*|\/\/\/?|#)?\s*/g, ' ').trim();
const first = s => words(s).match(/^.*?(?:\.(?=\s|$)|\?(?=\s+\p{Lu}|$))/u)?.[0].replace(/\.$/, '') ?? words(s);   // the first sentence

/* ---------- code into words, strings and signs ---------- */
const WORD = /[\p{ID_Start}$_#@][\p{ID_Continue}$]*/uy, NUMBER = /0[xob][\da-f_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?n?/iy, SPACE = /\s+/y;
const SIGN = /=>|\.\.\.|\?\.(?!\d)|[=!]==?|&&=?|\|\|=?|\?\?=?|\+\+|--|\*\*=?|<<=?|>>>?=?|[-+*/%&|^<>]=|[^\s\w]/uy;
const VALUE_NEXT = new Set('return typeof case in of delete void throw new else do instanceof await yield'.split(' '));   // after these a slash starts a pattern
/* { T: [{ t: 'word' | 'text' | 'part' | 'sign' | 'other', v, a, b }], notes: [{ a, b, v }] }. a and b: where it starts and ends. 'part' is a piece of a template, and what stands in its ${ } is code */
export function cut(src, swift) {
  const T = [], notes = [], open = []; let i = 0;
  const put = (t, v, a) => T.push({ t, v, a, b: i }), take = re => { re.lastIndex = i; const m = re.exec(src); if (m) i = re.lastIndex; return m?.[0]; };
  const INTO = swift ? '\\(' : '${', OUT = swift ? ')' : '}';
  /* a template, or a text in Swift, up to its end or to the next piece of code in it */
  const text = (end, a, on) => {
    const from = i; while (i < src.length && !src.startsWith(end, i)) { if (src.startsWith(INTO, i)) { const v = src.slice(from, i); i += 2; put('part', v, a); T.push({ t: 'sign', v: '${', a: i - 2, b: i }); open.push(end); return; } i += src[i] === '\\' ? 2 : 1; }
    const v = src.slice(from, i); i += end.length; put(on || !swift ? 'part' : 'text', v, a);
  };
  while (i < src.length) {
    const a = i, c = src[i], two = src.slice(i, i + 2);
    if (take(SPACE)) continue;
    if (two === '//' || two === '/*') { const e = two === '//' ? src.indexOf('\n', i) : src.indexOf('*/', i) + 2; i = e < 2 ? src.length : e; notes.push({ a, b: i, v: src.slice(a, i) }); continue; }
    if (swift ? c === '"' : c === '`') { const end = swift && src.startsWith('"""', i) ? '"""' : c; i += end.length; text(end, a); continue; }
    if (c === '"' || c === "'") { i++; while (i < src.length && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1; const v = src.slice(a + 1, i++); put('text', v, a); continue; }
    if (c === '/' && !swift) {
      const p = T.at(-1), after = !p || (p.t === 'sign' ? !/^[)\]}]$/.test(p.v) || (p.v === ')' && /^(if|while|for)$/.test(T[p.o - 1]?.v)) : p.t === 'word' && VALUE_NEXT.has(p.v));
      if (after) { let set = false; for (i++; i < src.length && (set || src[i] !== '/'); i++) { if (src[i] === '\\') i++; else if (src[i] === '[') set = true; else if (src[i] === ']') set = false; } i++; take(/[a-z]*/y); put('other', src.slice(a, i), a); continue; }
    }
    if (take(NUMBER)) { put('other', src.slice(a, i), a); continue; }
    const w = take(WORD); if (w) { put('word', w, a); continue; }
    const s = take(SIGN); if (!s) { i++; continue; } put('sign', s, a);
    if (s === '(' || s === '[' || s === '{') open.push(T.length - 1);
    if (s === ')' || s === ']' || s === '}') { const o = open.pop(); if (typeof o === 'string' && s === OUT) text(o, i, true); else T.at(-1).o = o; }
  }
  return { T, notes };
}

const HEAD = /^\/\* -{4}|^\/\/ MARK:/;   // the title of a section, and not about the next line

/* ---------- which names a piece of JavaScript means ---------- */
const KEY = new Set(('async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield get set as '
  + 'null undefined true false').split(' ')), SOFT = new Set('async from get of set static as'.split(' '));   // soft: also names
/* Reads one file. Gives { parts, imports, from: names that come from other files, lazy: files loaded later } */
export function script(path, src) {
  const { T, notes } = cut(src), mate = [], up = [], stack = [], v = p => T[p]?.v, sign = (p, s) => T[p]?.t === 'sign' && T[p].v === s;
  T.forEach((k, p) => {
    if (k.t === 'sign' && /^(\(|\[|\{|\$\{)$/.test(k.v)) { up[p] = stack.at(-1) ?? -1; stack.push(p); }
    else { if (k.t === 'sign' && /^[)\]}]$/.test(k.v)) { const o = stack.pop(); mate[o] = p; mate[p] = o; } up[p] = stack.at(-1) ?? -1; }
  });
  const name = p => T[p]?.t === 'word' && (!KEY.has(v(p)) || SOFT.has(v(p)));
  /* the first sign after an expression that starts at p; a comma ends it too, unless all is true */
  const past = (p, all) => { for (; p < T.length; p++) { if (T[p].t !== 'sign') continue; if (mate[p] > p) { p = mate[p]; continue; } if (/^[)\]};]$/.test(v(p)) || (!all && v(p) === ',')) break; } return p; };
  /* the names that a pattern such as { a, b: c = 1, ...d } gives */
  const given = (from, to) => { const out = []; for (let p = from; p < to; p++) { if (sign(p, '=')) { p = past(p + 1) - 1; continue; } if (name(p) && !(sign(p + 1, ':') && sign(up[p], '{'))) out.push(p); } return out; };

  /* names that only count inside a function or a block: { name: [[from, to]] } */
  const inner = new Map(), names = new Set(), keep = (p, a, b) => { names.add(p); if (!inner.has(v(p))) inner.set(v(p), []); inner.get(v(p)).push([a, b]); };
  const head = p => { let q = p + 1; if (sign(q, '{') || sign(q, '[')) return [q, mate[q] + 1]; return [q, q + 1]; };   // what stands right after const
  for (let p = 0; p < T.length; p++) {
    if (sign(p, '=>')) { const o = sign(p - 1, ')') ? mate[p - 1] : p - 1, end = sign(p + 1, '{') ? mate[p + 1] : past(p + 1); for (const q of given(sign(o, '(') ? o + 1 : o, sign(o, '(') ? p - 1 : p)) keep(q, o, end); }
    else if (sign(p, '(') && sign(mate[p] + 1, '{') && T[p - 1]?.t === 'word' && !/^(if|for|while|switch|with|await)$/.test(v(p - 1))) { for (const q of given(p + 1, mate[p])) keep(q, p, mate[mate[p] + 1]); }   // function, method, catch
    if (T[p].t !== 'word' || sign(p - 1, '.') || sign(p - 1, '?.')) continue;
    if (/^(const|let|var)$/.test(v(p)) && up[p] >= 0) {
      const o = up[p], loop = sign(o, '(') && /^(for|await)$/.test(v(o - 1)), end = loop ? (sign(mate[o] + 1, '{') ? mate[mate[o] + 1] : past(mate[o] + 1, true)) : mate[o];
      for (let q = p; ;) { const [a, b] = head(q); for (const x of given(a, b)) keep(x, o, end); const e = sign(b, '=') ? past(b + 1) : b; if (!sign(e, ',') || up[e] !== o) break; q = e; }
    }
    if (/^(function|class)$/.test(v(p)) && up[p] >= 0) { const q = sign(p + 1, '*') ? p + 2 : p + 1; if (name(q) && !sign(q, '(')) keep(q, up[p], mate[up[p]]); }
  }
  const local = p => inner.get(v(p))?.some(([a, b]) => p >= a && p <= b);

  /* the outermost statements */
  const line = at => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; starts[m] <= at ? lo = m : hi = m - 1; } return lo + 1; }, starts = [0]; for (let i = 0; (i = src.indexOf('\n', i) + 1);) starts.push(i);
  const parts = [], from = new Map(), imports = new Set(), lazy = new Set(), again = [], at = p => v(p)[0] === '.' ? posix.join(posix.dirname(path), v(p)) : v(p), loose = [];
  const part = (nameAt, kind, a, b, more) => parts.push({ file: path, name: v(nameAt), kind, at: nameAt, a, b, ...more });
  const STARTS = /^(import|export|const|let|var|function|class|async|if|for|while|switch|try|return|await)$/;
  for (let p = 0; p < T.length;) {
    if (sign(p, ';')) { p++; continue; }
    const s = p; let out = false, end;
    if (v(p) === 'import' && !sign(p + 1, '(') && !sign(p + 1, '.')) {
      let q = p + 1; while (T[q].t !== 'text') q++; const f = at(q); imports.add(f);
      for (let x = p + 1; x < q; x++) if (name(x) && !sign(x - 1, '*') && v(x) !== 'from') {
        if (sign(up[x], '{')) { const as = v(x + 1) === 'as' ? x + 2 : x; from.set(v(as), [f, v(x)]); x = as; } else if (v(x - 1) === 'as' || v(x) !== 'as') from.set(v(x), [f, v(x - 1) === 'as' ? '*' : 'default']);
      }
      p = q + 1; continue;
    }
    if (v(p) === 'export') {
      out = true; p++; if (v(p) === 'default') p++;
      if (sign(p, '{') || sign(p, '*')) {   // passed on from another file, or named at the end
        const e = sign(p, '{') ? mate[p] : p, f = v(e + 1) === 'from' ? at(e + 2) : null; if (f) imports.add(f);
        for (let x = p + 1; x < e; x++) if (name(x)) { const as = v(x + 1) === 'as' ? x + 2 : x; again.push([v(as), f, v(x)]); x = as; }
        if (sign(p, '*')) again.push(['*', f, '*']); p = f ? e + 3 : e + 1; continue;
      }
    }
    const w = v(p) === 'async' && v(p + 1) === 'function' ? p + 1 : p;
    if (/^(function|class)$/.test(v(w)) && T[w].t === 'word') {
      const n = sign(w + 1, '*') ? w + 2 : w + 1; let q = n; while (!sign(q, '{') || (v(w) === 'function' && !sign(q - 1, ')'))) q = mate[q] > q ? mate[q] + 1 : q + 1;
      end = mate[q] + 1; part(n, v(w), s, end, { out });
    } else if (/^(const|let|var)$/.test(v(p)) && T[p].t === 'word') {
      const found = []; for (let q = p; ;) {
        const [a, b] = head(q); let e = b;
        if (sign(b, '=')) for (e = b + 1; e < T.length; e++) { if (mate[e] > e) { e = mate[e]; continue; } if (sign(e, ',') || sign(e, ';')) break; if (e > b + 1 && T[e].t === 'word' && STARTS.test(v(e)) && line(T[e].a) > line(T[e - 1].b) && !(T[e - 1].t === 'sign' && !/^[)\]}]$/.test(v(e - 1)))) break; }
        const g = given(a, b); g.forEach(x => names.add(x)); found.push([g, a, e, b]); end = e; if (!sign(e, ',')) break; q = e;
      }
      for (const [i, [g, a, e, b]] of found.entries()) {
        const body = b + 1, fn = /^(async|function)$/.test(v(body)) || sign(body + (v(body) === 'async' ? 1 : 0), '(') && sign(mate[body + (v(body) === 'async' ? 1 : 0)] + 1, '=>') || sign(body + 1, '=>');
        const whole = found.length === 1; for (const x of g) part(x, fn ? 'function' : sign(body, '{') ? 'table' : 'value', whole ? s : a, whole && sign(e, ';') ? e + 1 : e, { out, head: i ? null : s });
        if (g.length > 1 && T[b + 1]?.t === 'word') for (const x of g) if (from.get(v(b + 1))?.[1] === '*') { from.set(v(x), [from.get(v(b + 1))[0], sign(x - 1, ':') ? v(x - 2) : v(x)]); parts.splice(parts.findIndex(y => y.name === v(x)), 1); }   // const { a, b } = everything from a file
      }
    } else {   // something that is done when the file starts
      let e = p; for (; e < T.length; e++) { if (mate[e] > e) { e = mate[e]; if (sign(e, '}') && line(T[e + 1]?.a ?? 0) > line(T[e].a) && !/^(else|catch|finally)$/.test(v(e + 1)) && !(T[e + 1]?.t === 'sign' && /^[.,?)]/.test(v(e + 1)))) { e++; break; } continue; } if (sign(e, ';')) { e++; break; } }
      end = e; const test = /^(test|describe|it)$/.test(v(s)) && ['text', 'part'].includes(T[s + 2]?.t); test ? parts.push({ file: path, name: v(s + 2), kind: 'test', a: s, b: e }) : loose.push([s, e]);
    }
    p = Math.max(end, s + 1);
  }
  if (loose.length) parts.push({ file: path, name: '(start)', kind: 'start', a: loose[0][0], b: loose.at(-1)[1], ranges: loose });

  /* what each part uses, and the texts in it */
  const loop = p => v(p) === 'of' && sign(up[p], '(') && /^(for|await)$/.test(v(up[p] - 1)) && (p === up[p] + 2 || p === head(up[p] + 1)[1]);   // for (const x of list): no name
  const own = new Set(parts.filter(x => x.kind !== 'test').map(x => x.name)), above = new Map(notes.map(n => [line(n.b - 1), n]));
  for (const x of parts) {
    x.uses = new Map(); x.texts = []; x.ranges ??= [[x.a, x.b]];
    for (const [a, b] of x.ranges) for (let p = a; p < b; p++) {
      const k = T[p]; if (k.t === 'text' || k.t === 'part') { x.texts.push([k.v, p]); if (v(p - 1) === '(' && v(p - 2) === 'import') lazy.add(at(p)); }
      if (!name(p) || names.has(p) || sign(p - 1, '.') || sign(p - 1, '?.') || local(p) || loop(p)) continue;
      const inside = sign(up[p], '{') && (sign(p - 1, '{') || sign(p - 1, ',')); if (inside && sign(p + 1, ':')) continue;   // the name of a field
      if (sign(p + 1, '(') && sign(mate[p + 1] + 1, '{') && !/^(if|for|while)$/.test(v(p - 1)) && up[p] >= 0) continue;   // the name of a method
      const n = v(p), f = from.get(n); if (f) { const to = f[1] === '*' ? sign(p + 1, '.') ? [f[0], v(p + 2)] : [f[0], '*'] : f; x.uses.set(to.join(' '), to); } else if (own.has(n) && n !== x.name) x.uses.set(path + ' ' + n, [path, n]);
    }
    const [A, B] = [T[x.a].a, T[x.b - 1].b]; x.from = line(A); x.to = line(B - 1); x.code = x.kind === 'start' ? x.ranges.map(([a, b]) => src.slice(T[a].a, T[b - 1].b)).join('\n') : src.slice(A, B);
    const H = x.head === null ? -1 : T[x.head ?? x.a].a, up1 = notes.find(n => n.b <= H && !src.slice(n.b, H).trim() && line(n.b - 1) >= x.from - 1 && !src.slice(starts[line(n.a) - 1], n.a).trim() && !HEAD.test(n.v)), same = notes.find(n => n.a >= B && line(n.a) === x.to && !/[^\s;,]/.test(src.slice(B, n.a)));   // the comment above it, on lines of its own, and the one behind it
    x.about = [up1 && !(line(up1.a) === 1 && /\n\n/.test(src.slice(up1.b, H))) ? words(up1.v) : '', same ? words(same.v) : ''].filter(Boolean).join(' ');
  }
  /* functions inside a long part, so that they can be asked for: recorder.fix */
  for (const x of parts) if (x.code.length > 3000) {
    x.inner = []; for (const [a, b] of x.ranges) for (let p = a; p < b; p++) {
      if (x.at === p || (x.kind !== 'start' && p < x.at) || !name(p) || sign(p - 1, '.')) continue;
      const call = sign(p + 1, '(') && sign(mate[p + 1] + 1, '{') && !/^(if|for|while|switch|catch)$/.test(v(p)), known = v(p - 1) === 'function' || (v(p - 1) === '*' && v(p - 2) === 'function'), eq = sign(p + 1, '=') && names.has(p) ? p + 2 : sign(p + 1, ':') && sign(up[p], '{') ? p + 2 : 0, fn = eq && (/^(async|function)$/.test(v(eq)) || (sign(eq, '(') && sign(mate[eq] + 1, '=>')) || sign(eq + 1, '=>'));
      if (!(call && (known || /^[{,};]$|^(async|get|set|static)$/.test(v(p - 1)))) && !fn) continue;
      const end = fn ? past(eq) : mate[mate[p + 1] + 1] + 1; x.inner.push({ name: v(p), a: p, b: end, from: line(T[p].a), to: line(T[end - 1].b - 1), code: src.slice(T[p].a, T[end - 1].b) }); p = end - 1;
    }
  }
  const heads = notes.filter(n => HEAD.test(n.v)).map(n => [line(n.a), words(n.v).replace(/^-+\s*|\s*-+.*$/gs, '')]);
  return { path, src, T, mate, up, parts, imports, from, lazy, again, heads, line, about: notes[0]?.a < 3 ? words(notes[0].v) : '' };
}

/* ---------- Swift: types and what they hold, followed by name ---------- */
const HOLDS = /^(class|struct|enum|protocol|extension|actor)$/, MEMBER = /^(func|var|let|case|init)$/;
export function swift(path, src) {
  const { T, notes } = cut(src, true), mate = [], up = [], stack = [], v = p => T[p]?.v, starts = [0]; for (let i = 0; (i = src.indexOf('\n', i) + 1);) starts.push(i);
  T.forEach((k, p) => { if (k.t === 'sign' && /^(\(|\[|\{|\$\{)$/.test(k.v)) { up[p] = stack.at(-1) ?? -1; stack.push(p); } else { if (k.t === 'sign' && /^[)\]}]$/.test(k.v)) { const o = stack.pop(); mate[o] = p; mate[p] = o; } up[p] = stack.at(-1) ?? -1; } });
  const line = at => { let n = 0; while (starts[n + 1] <= at) n++; return n + 1; }, parts = [], texts = (a, b) => T.slice(a, b).flatMap((k, i) => k.t === 'text' || k.t === 'part' ? [[k.v, a + i]] : []);
  const note = (a, b) => { const l = notes.filter(n => !HEAD.test(n.v) && n.b <= T[a].a && !src.slice(n.b, T[a].a).replace(/\/\/.*|[\s]+/g, '')).map(n => n.v), t = notes.find(n => n.a >= T[b - 1].b && line(n.a) === line(T[b - 1].b - 1)); return words([...l.map(words), t ? words(t.v) : ''].join(' ')); };
  /* where a member ends: its braces, or the last line of its value */
  const finish = p => { let q = p, from = line(T[p].a); for (; q < T.length; q++) { if (mate[q] > q) { const brace = v(q) === '{'; q = mate[q]; from = line(T[q].a); if (brace && !/^(,|\.|\)|didSet)$/.test(v(q + 1)) && line(T[q + 1]?.a ?? 0) >= from && !(v(q + 1) === 'else')) return q + 1; continue; } if (mate[q] < q) return q; if (q > p && line(T[q].a) > from && !/^[.?:&|+]/.test(v(q)) && !/^([=,(+?:]|&&|\|\||\?\?|->)$/.test(v(q - 1))) return q; from = Math.max(from, line(T[q].b - 1)); } return q; };
  const start = p => { while (T[p - 1] && up[p - 1] === up[p] && (/^(static|private|fileprivate|final|override|mutating|nonisolated|lazy|weak|unowned|public|internal|indirect|async|convenience|required|open)$/.test(v(p - 1)) || /^@/.test(v(p - 1)))) p--; return p; };
  const read = (lo, hi, holder) => {
    for (let p = lo; p < hi; p++) {
      if (mate[p] > p) { p = mate[p]; continue; }
      if (T[p].t !== 'word' || v(p - 1) === '.') continue;
      if (HOLDS.test(v(p)) && T[p + 1]?.t === 'word' && !MEMBER.test(v(p + 1))) {
        const n = v(p + 1); let q = p; while (v(q) !== '{') q++; const a = start(p), x = { file: path, name: n, kind: v(p), a, b: mate[q] + 1, holder: holder?.name, holds: [] }; parts.push(x); if (holder) holder.holds.push(x); read(q + 1, mate[q], x); p = mate[q];
      } else if (MEMBER.test(v(p))) {
        const n = v(p) === 'init' ? 'init' : T[p + 1]?.t === 'word' ? v(p + 1) : ''; const a = start(p), b = finish(p + 1); if (n) { const x = { file: path, name: n, kind: v(p) === 'func' ? 'function' : v(p) === 'init' ? 'function' : 'value', a, b, holder: holder?.name }; parts.push(x); holder?.holds.push(x); } p = Math.max(p, b - 1);
      }
    }
  };
  read(0, T.length, null);
  for (const x of parts) { x.from = line(T[x.a].a); x.to = line(T[x.b - 1].b - 1); x.code = src.slice(T[x.a].a, T[x.b - 1].b).replaceAll('\n' + ' '.repeat(T[x.a].a - starts[x.from - 1]), '\n'); x.about = note(x.a, x.b); x.texts = texts(x.a, x.b); x.uses = new Map(); x.out = !/\bprivate\b/.test(x.code.split(/\b(func|var|let|class|struct|enum|init)\b/)[0]); if (/^test/.test(x.name) && x.kind === 'function') x.kind = 'test'; }
  return { path, src, T, mate, up, parts, line, imports: new Set(), lazy: new Set(), again: [], from: new Map(), heads: notes.filter(n => HEAD.test(n.v)).map(n => [line(n.a), words(n.v).replace(/^MARK:\s*-?\s*/, '')]), about: words(notes.find(n => /^\/\/\//.test(n.v))?.v || notes[0]?.v || '') };
}

/* ---------- Python and style sheets: only what is where ---------- */
function python(path, src) {
  const lines = src.split('\n'), tops = lines.flatMap((l, i) => { const m = l.match(/^(?:async )?(def|class) (\w+)|^([A-Z][A-Z\d_]*)(?:, [A-Z\d_, ]+)? = /); return m ? [[i, m[2] || m[3], m[1] ? 'function' : 'table']] : /^\S/.test(l) && !/^[)\]}#'"]/.test(l) ? [[i, '', '']] : []; });
  const parts = tops.map(([i, name, kind], n) => { let to = (tops[n + 1]?.[0] ?? lines.length) - 1; while (to > i && /^\s*(#.*)?$/.test(lines[to])) to--; const code = lines.slice(i, to + 1).join('\n'), above = /^#/.test(lines[i - 1] || '') ? words(lines[i - 1]) : ''; return { file: path, name, kind, from: i + 1, to: to + 1, code, about: above || words(code.match(/^.*\n\s+"""(.*?)(?:"""|\n)/)?.[1] || ''), uses: new Map(), texts: [], out: true }; }).filter(x => x.name);
  return { path, src, parts, imports: new Set(), lazy: new Set(), again: [], from: new Map(), heads: [], about: words(src.match(/^"""(.*?)"""/s)?.[1] || '') };
}
export function styles(src) {
  const plain = src.replace(/\/\*[^]*?\*\/|"[^"\n]*"/g, s => s.replace(/[^\n]/g, ' ')), out = new Map();
  for (const m of plain.matchAll(/([^{};]*)\{/g)) if (!/^\s*@(?!media|supports|container)/.test(m[1])) for (const c of m[1].matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)) { const n = plain.slice(0, m.index + c.index).split('\n').length; if (!out.has(c[1])) out.set(c[1], new Set()); out.get(c[1]).add(n); }
  return out;
}

/* ---------- everything together ---------- */
const full = x => (x.holder ? x.holder + '.' : '') + x.name;
export function build() {
  const files = new Map(), parts = [], links = { message: new Map(), saved: new Map(), site: new Map(), style: new Map() }, paths = list().sort();
  const said = new Map((paths.includes('README.md') ? readFileSync(ROOT + 'README.md', 'utf8') : '').split('\n').flatMap(l => { const m = l.match(/^\| (`.+?`.*?) \| (.+?) \|$/); return m ? [...m[1].matchAll(/`([^`]+)`/g)].map(x => [x[1], m[2]]) : []; }));   // the README has a table of files
  for (const path of paths) {
    const data = readFileSync(ROOT + path), closed = CLOSED.test(path) || data.includes(0), src = closed ? '' : data.toString('utf8');
    const f = closed ? { path, src } : /\.m?js$/.test(path) ? script(path, src) : /\.swift$/.test(path) ? swift(path, src) : /\.py$/.test(path) ? python(path, src) : { path, src, about: /\.css$/.test(path) ? words(src.match(/^\/\*(.*?)\*\//s)?.[1] || '') : /\.(ya?ml|sh)$/.test(path) ? words(src.match(/^(#(?!!).*\n?)+/m)?.[0] || '') : /\.md$/.test(path) ? words(src.match(/^# .*/m)?.[0] || '') : '' };
    files.set(path, { parts: [], imports: new Set(), lazy: new Set(), again: [], from: new Map(), heads: [], about: '', ...f, closed, size: tokens(data), rows: src.split('\n').length }); parts.push(...(f.parts || []));
  }
  said.set('js/icons.js', 'The icons. tools/build_icons.mjs writes them and has the list of their names');
  for (const f of files.values()) f.about ||= said.get(f.path) || said.get(posix.dirname(f.path) + '/') || '';

  /* names to parts, also through files that only pass them on */
  const find = (path, name, deep = 0) => {
    const f = files.get(path); if (!f || deep > 4) return null; const x = f.parts.find(x => x.name === name && x.kind !== 'test' && !x.holder); if (x) return x;
    for (const [as, from, was] of f.again) if (as === '*' || (as === name && (from || was !== name))) { const y = find(from || path, as === '*' ? name : was, deep + 1); if (y) return y; }
    const i = f.from.get(name); return i && i[1] !== '*' ? find(i[0], i[1], deep + 1) : null;
  };
  for (const x of parts) { x.to_ = new Set(); x.by = new Set(); x.links = []; }
  const tie = (a, b) => { if (a && b && a !== b) { a.to_.add(b); b.by.add(a); } };
  for (const x of parts) for (const [path, name] of x.uses.values()) tie(x, find(path, name));
  /* js/sheets/index.js opens a sheet by the name of its file and of its function */
  for (const x of files.get('js/sheets/index.js')?.parts || []) { const m = x.code.match(/\bopen\('(\w+)', '(\w+)'\)/); if (m) tie(x, find(`js/sheets/${m[1]}.js`, m[2])); }

  /* Swift: a type by its name, and what it holds where the code says which type it is about: Store.save, self.save, or run.save after "let run: Run" or "let run = Run()" */
  const inSwift = parts.filter(x => /\.swift$/.test(x.file)), types = new Map(inSwift.filter(x => x.holds && x.kind !== 'extension').map(x => [x.name, x])), held = new Map(); for (const x of inSwift) if (x.holder && x.name !== 'init') held.set(x.name, [...(held.get(x.name) || []), x]);
  for (const f of files.values()) if (/\.swift$/.test(f.path)) {
    const is = new Map(), { T } = f; T.forEach((k, i) => { if (types.has(k.v) && k.t === 'word' && /^[:=]$/.test(T[i - 1]?.v) && T[i - 2]?.t === 'word') is.set(T[i - 2].v, k.v); });
    for (const x of f.parts) if (!x.holds) for (let i = x.a; i < x.b; i++) {
      const k = T[i], dot = T[i - 1]?.v === '.', all = held.get(k.v); if (k.t !== 'word' || (!dot && T[i + 1]?.v === ':' && /^[(,]$/.test(T[i - 1]?.v))) continue;   // the label of a value
      if (types.has(k.v) && !dot) { tie(x, types.get(k.v)); continue; } if (!all) continue;
      const of = T[i - 2]?.v === '?' ? T[i - 3] : T[i - 2], type = !dot || of?.v === 'self' ? x.holder : of?.v === 'shared' ? T[i - 4]?.v : types.has(of?.v) ? of.v : is.get(of?.v);
      const one = all.length === 1 && !type && (!types.has(all[0].holder) || (/^case\b/.test(all[0].code) && of?.t !== 'text' && (of?.t !== 'word' || /^(case|return|in)$/.test(of.v)))) ? all[0] : null;   // what was added to a type of the system, and .walk
      tie(x, all.find(y => y.holder === type) || one);
    }
  }

  /* messages, saved things, websites and styles */
  const spot = (x, p) => { const y = x?.inner?.find(y => p >= y.a && p < y.b); return full(x) + (y ? '.' + y.name : ''); };
  const link = (kind, key, what, x, where) => { const m = links[kind]; if (!m.has(key)) m.set(key, []); if (!m.get(key).some(l => l.what === what && l.x === x && l.where === where)) m.get(key).push({ what, x, where }); if (x && !x.links.some(l => l[0] === kind && l[1] === key && l[2] === what)) x.links.push([kind, key, what]); };
  for (const f of files.values()) if (/\.css$/.test(f.path) && !f.closed) for (const [c, l] of styles(f.src)) link('style', c, 'drawn', null, `${f.path}:${[...l].slice(0, 8).join(',')}${l.size > 8 ? '…' : ''}`);
  for (const x of parts) {
    const f = files.get(x.file), T = f.T; if (!T || x.holds || x.kind === 'test' && /\.swift$/.test(x.file)) continue; const v = p => T[p]?.v, web = !/\.swift$|^tests\/|^tools\//.test(x.file);
    const text = p => T[p]?.t === 'text' || T[p]?.t === 'part' ? v(p) : T[p]?.t === 'word' ? f.src.match(new RegExp(`\\b${v(p)}\\s*=\\s*['"]([^'"]+)['"]`))?.[1] : null;   // a text, or the name of one
    for (const [s, p] of x.texts) {
      const at = `${x.file}:${f.line(T[p].a)} ${spot(x, p)}`;
      if (web) {
        const site = s.match(/^https:\/\/([\w.-]+\.\w+)/)?.[1]; if (site) link('site', site, 'named', x, at);
        if (v(p - 1) === '(' && /^(ask|on)$/.test(v(p - 2)) && ((/^\??\.$/.test(v(p - 3)) && v(p - 4) === 'phone') || (v(p - 2) === 'ask' && !/^\??\.$/.test(v(p - 3)) && f.from.has('phone')))) link('message', s, v(p - 2) === 'ask' ? 'web asks' : 'web hears', x, at);
        if (v(p - 1) === ':' && v(p - 2) === 'k' && v(p - 3) === '{' && v(p - 5) === 'postMessage') link('message', s, 'web asks', x, at);
        /* class="a b", and the texts in class=${...} */
        for (const m of T[p].t === 'part' ? s.matchAll(/\bclass="([^"]*)"/g) : []) for (const c of m[1].split(/\s+/)) if (links.style.has(c)) link('style', c, 'used', x, at);
        let o = f.up[p]; while (o >= 0 && !(v(o) === '${' && T[o].t === 'sign')) o = f.up[o]; if (T[p].t === 'text' && o > 0 && /\bclass=$/.test(v(o - 1))) for (const c of s.split(/\s+/)) if (links.style.has(c)) link('style', c, 'used', x, at);
      } else if (/\.swift$/.test(x.file)) {
        if (v(p - 1) === 'case' && x.file.endsWith('Bridge.swift')) link('message', s, 'iPhone answers', x, at);
        if (v(p - 1) === '(' && v(p - 2) === 'send') link('message', s, 'iPhone tells', x, at);
        for (const m of s.matchAll(/postMessage\(\{ k: '(\w+)'/g)) link('message', m[1], 'web asks', x, at);   // a script that the app puts on the page
        if (v(p - 1) === ':' && v(p - 2) === 'forKey') link('saved', s, 'UserDefaults', x, at);
      }
    }
    if (web) for (const [a, b] of x.ranges || []) for (let p = a; p < b; p++) {
      const way = { getItem: 'read', setItem: 'written', removeItem: 'removed', open: 'opened', delete: 'removed', has: 'looked for', deleteDatabase: 'removed' }[v(p)]; if (!way || v(p - 1) !== '.' || !/^(localStorage|sessionStorage|caches|indexedDB)$/.test(v(p - 2)) || v(p + 1) !== '(') continue;
      const key = text(p + 2); if (key) link('saved', key, `${v(p - 2)}, ${way}`, x, `${x.file}:${f.line(T[p].a)} ${spot(x, p)}`);
    }
  }
  for (const f of files.values()) { f.by = new Set(); for (const i of f.lazy) f.imports.add(i); }
  for (const f of files.values()) for (const i of f.imports) files.get(i)?.by.add(f.path);
  return { files, parts, links, find };
}

/* ---------- answers ---------- */
const MOST = 3600;   // characters of code that are shown without asking
const grouped = (list, from) => { const by = new Map(); for (const x of list) by.set(x.file, [...(by.get(x.file) || []), x]); return [...by].map(([f, l]) => `${f === from ? 'here' : f}: ${[...new Set(l.map(x => (x.holder && x.holder !== x.name ? x.holder + '.' : '') + x.name))].join(', ')}`); };
const row = (label, items, most = 14) => items.length ? `${label}  ${items.slice(0, most).join(' · ')}${items.length > most ? ` · and ${items.length - most} more` : ''}` : '';
const where = x => `${x.file}:${x.from}${x.to > x.from ? '-' + x.to : ''}`;

/* the tests that try a part: those that name it, and those that name something that uses it */
export function tested(x) {
  const near = [...x.by].filter(y => y.kind === 'test'), seen = new Set([x]), far = new Set(); let ring = [x];
  for (let i = 0; i < 6 && ring.length; i++) { const next = []; for (const y of ring) for (const z of y.by) if (!seen.has(z)) { seen.add(z); if (/^tests\/|Tests?\//.test(z.file)) far.add(z.file); else next.push(z); } ring = next; }
  return { near, files: [...far] };
}
export function card(g, x, all) {
  const t = tested(x), uses = [...x.to_].filter(y => y.kind !== 'test'), by = [...new Set([...x.by, ...(x.holds || []).flatMap(y => [...y.by])])].filter(y => y.kind !== 'test' && !/^tests\//.test(y.file) && !x.holds?.includes(y)), long = !all && x.code.length > MOST, held = x.holds && !all;
  const inside = held ? x.holds.map(y => `${y.name}${y.kind === 'function' ? '()' : ''} :${y.from}`) : long && x.inner?.length ? x.inner.map(y => `${y.name} :${y.from}`) : [];
  return [`## ${full(x)}  ${where(x)}  ${x.kind}${x.out && !x.holder ? ', exported' : ''}, ${tokens(x.code)} tokens`, x.about && !x.code.includes(x.about.slice(0, 40)) && clip(x.about, 420),
    held || long ? `${row('holds', inside, 60) || clip(x.code, 900)}\n(whole code: node tools/graph.mjs code ${full(x)}${inside.length && !held ? `, or one piece: code ${x.name}.${x.inner[0].name}` : ''})` : '```\n' + x.code + '\n```',
    row('uses', grouped(uses, x.file)), row('used by', grouped(by, x.file)), ...['message', 'saved', 'site'].map(k => row({ message: 'messages', saved: 'saved', site: 'websites' }[k], [...new Set(x.links.filter(l => l[0] === k).map(l => `${l[1]} (${l[2]})`))])),
    row('tests', [...t.near.slice(0, 5).map(y => `${y.file}:${y.from} “${clip(y.name, 60)}”`), ...t.files.filter(f => !t.near.some(y => y.file === f)).slice(0, 4)])].filter(Boolean).join('\n');
}
export function outline(g, f) {
  const t = [...new Set(f.parts.flatMap(x => tested(x).files))], rows = [], heads = [...f.heads];
  for (const x of f.parts.filter(x => !x.holder)) {
    while (heads[0]?.[0] <= x.from) rows.push(`-- ${heads.shift()[1]}`);
    rows.push(`${x.from}  ${x.kind === 'test' ? `“${clip(x.name, 90)}”` : x.name}${x.kind === 'function' && !x.holds ? '()' : ''}${x.out === false && f.parts.some(y => y.out) ? ' (inside only)' : ''}${x.about ? `  ${clip(first(x.about), 110)}` : ''}${x.holds ? `\n    ${x.holds.map(y => y.name + (y.kind === 'function' ? '()' : '') + ' :' + y.from).join(', ')}` : ''}`);
  }
  return [`## ${f.path}  ${f.rows} lines, ${f.size} tokens`, f.closed ? `${f.about ? f.about + '. ' : ''}Long, and written by others or by a script: don’t open it.` : clip(f.about, 700), row('uses', [...f.imports].filter(p => g.files.has(p))), row('used by', [...(f.by || [])], 30), row('tests', t), rows.join('\n')].filter(Boolean).join('\n');
}
const KINDS = { message: 'message between the web app and the iPhone app', saved: 'saved on the phone', site: 'website', style: 'style' };
const linked = (g, kind, key) => { const by = new Map(); for (const l of g.links[kind].get(key)) by.set(l.what, [...(by.get(l.what) || []), l.where]); return [`## ${kind === 'style' ? '.' : ''}${key}  ${KINDS[kind]}`, ...[...by].map(([w, l]) => row(w, [...new Set(l)], 16))].join('\n'); };

/* What a word means here: parts, files, messages, saved things, websites and styles of that name */
export function named(g, q) {
  const dotted = q.match(/^([\w$]+)\.([\w$]+)$/), path = [...g.files.keys()].filter(p => p === q || p.endsWith('/' + q)), [file, inFile] = q.includes(':') ? q.split(':') : [];
  if (inFile) return g.parts.filter(x => (x.file === file || x.file.endsWith('/' + file)) && x.name === inFile);
  if (path.length) return path.map(p => g.files.get(p));
  const out = g.parts.filter(x => x.kind !== 'test' && (x.name === q || (dotted && x.holder === dotted[1] && x.name === dotted[2])));
  if (dotted && !out.length) for (const x of g.parts) { const y = x.name === dotted[1] && x.inner?.find(y => y.name === dotted[2]); if (y) out.push({ ...y, file: x.file, holder: x.name, kind: 'function', to_: new Set(), by: new Set(), links: [], about: '' }); }
  const keys = ['message', 'saved', 'site', 'style'].filter(k => k !== 'style' || q[0] === '.' || !out.length).map(k => [k, k === 'style' ? q.replace(/^\./, '') : q]).filter(([k, n]) => g.links[k].has(n) && (k !== 'style' || q[0] === '.')).map(([kind, key]) => ({ kind, key, link: true }));
  return [...out, ...keys];
}
/* every place that has all the words, best first: in a name, in what is said about it, in the words on screen, in the code */
export function search(g, q) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean), split = s => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase(), has = (s, l = w) => l.every(x => s.includes(x)), out = [];
  for (const f of g.files.values()) if (has(split(f.path)) || (f.about && has(f.about.toLowerCase()))) out.push([has(split(f.path)) ? 9 : 5, `${f.path}  ${clip(first(f.about), 110)}`]);
  for (const x of g.parts) {
    if (x.holds) continue; const name = split(full(x)), said = x.about.toLowerCase(), shown = x.texts.map(t => t[0]).join('\n').toLowerCase(), code = x.code.toLowerCase(), s = has(name) ? 10 : has(name + ' ' + said) ? 7 : shown.includes(w.join(' ')) ? 6 : has(shown) ? 4 : has(code) ? 2 : 0; if (!s) continue;
    const i = x.code.toLowerCase().indexOf(shown.includes(w.join(' ')) ? w.join(' ') : w[0]), row = i < 0 ? x.from : x.from + x.code.slice(0, i).split('\n').length - 1;
    out.push([s - (x.kind === 'test' ? 3 : 0) - (/^t(est|ool)s\//.test(x.file) ? 1 : 0), `${x.file}:${s < 7 && x.kind !== 'start' ? row : x.from} ${x.kind === 'test' ? `“${clip(x.name, 80)}”` : full(x)}${x.about ? `  ${clip(first(x.about), 90)}` : s < 7 && i >= 0 ? `  …${clip(x.code.slice(Math.max(0, i - 30), i + 70).replace(/\s+/g, ' '), 100)}` : ''}`]);
  }
  for (const k of ['message', 'saved', 'site', 'style']) for (const key of g.links[k].keys()) if (has(split(key)) && (k !== 'style' || w.length === 1)) out.push([k === 'style' ? 3 : 8, `${k === 'style' ? '.' : ''}${key}  ${KINDS[k]}`]);
  return out.sort((a, b) => b[0] - a[0]).map(x => x[1]);
}
const AREAS = [['The page', /^(index\.html|manifest|sw\.js|standalone|scan-worker|vision-worker)/], ['Logic and data', /^js\/[^/]+$/], ['Tabs', /^js\/views\//], ['Sheets that open on top', /^js\/sheets\//], ['Styles', /^css\//], ['iPhone app', /^ios\/(App|Live|Shared)\/[^/]+\.swift$/], ['Tests', /^(tests|ios\/(UI)?Tests)\//], ['Tools', /^(tools\/[^/]+|tools\/dishes\/[^/]+|ios\/[^/]+\.sh|\.github\/.+)$/], ['How it is built, and why', /^docs\/.+\.md$/]];
export function map(g) {
  const all = [...g.files.values()], out = AREAS.flatMap(([title, re]) => ['# ' + title, ...all.filter(f => re.test(f.path)).map(f => `${f.path}  ${f.closed ? 'long, don’t open. ' : ''}${clip(first(f.about), 92)}`)]);
  return [...out, '# Also here, and too long to open', [...new Set(all.filter(f => f.closed && f.size > 2000 && !/\.(png|woff2|wasm|bin)$/.test(f.path)).map(f => f.path))].join(', ')].join('\n');
}

/* Each argument is a question of its own: a name, or words to look for. Words without quotes are taken together */
export function answer(g, args) {
  if (!args.length) return map(g);
  const at = args.indexOf('code'), ask = args.filter(q => q !== 'code'), hits = ask.map(q => named(g, q)), most = 14;   // what stands behind the word code is shown in full
  if (at < 0 && ask.length > 1 && hits.some(l => !l.length) && ask.every(q => /^[a-z\d'’]+$/.test(q))) return answer(g, [ask.join(' ')]);
  return hits.flatMap((l, i) => {
    const q = ask[i]; if (!l.length) {
      const found = search(g, q), each = found.length ? [] : q.split(/\s+/).flatMap((x, i, w) => w.length > 1 ? search(g, x).slice(0, 4) : []);
      return found.length ? [`${found.slice(0, most).join('\n')}${found.length > most ? `\nand ${found.length - most} more: add a word` : ''}`] : [each.length ? `Nothing has all of these words. With one of them:\n${[...new Set(each)].join('\n')}` : `Nothing here is called “${q}” or mentions it.`];
    }
    /* many parts can have the same name: then only where they are */
    if (l.length > 3) return [`${q} is in several places. Ask for one, such as ${l.find(x => !x.link && !x.parts)?.file ?? 'js/app.js'}:${q}\n${l.slice(0, 20).map(x => x.link ? `${x.key}  ${KINDS[x.kind]}` : x.parts ? x.path : `${where(x)} ${full(x)}${x.about ? `  ${clip(first(x.about), 90)}` : ''}`).join('\n')}`];
    return l.map(x => x.link ? linked(g, x.kind, x.key) : x.parts ? outline(g, x) : card(g, x, at >= 0 && i >= at));
  }).join('\n\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(answer(build(), process.argv.slice(2)));
