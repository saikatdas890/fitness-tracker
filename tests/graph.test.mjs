/* tools/graph.mjs answers questions about this code, and a wrong answer sends whoever asked the wrong way. So its answers are compared with the code itself. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { answer, build, card, named, outline, script, styles, swift, tokens } from '../tools/graph.mjs';

const root = new URL('../', import.meta.url), read = p => readFileSync(new URL(p, root), 'utf8'), g = build();
const code = [...g.files.values()].filter(f => !f.closed && f.parts.length), ours = path => !/^(node:|playwright$)/.test(path);

test('it lists what each module really offers', async () => {
  let loaded = 0; for (const f of code.filter(f => /^js\//.test(f.path))) {
    let real; try { real = await import(new URL(f.path, root)); } catch { continue; }   // some only load in a browser
    loaded++; assert.deepEqual([...new Set([...f.parts.filter(x => x.out).map(x => x.name), ...f.again.map(x => x[0])])].sort(), Object.keys(real).sort(), f.path);
  }
  assert.ok(loaded > 45, `only ${loaded} modules could be loaded`);
});

test('every part is where it says, and every link leads somewhere', () => {
  for (const f of code) {
    const lines = f.src.split('\n'); for (const x of f.parts) {
      const at = `${f.path}:${x.from} ${x.name}`; assert.ok(x.from >= 1 && x.to >= x.from && x.to <= lines.length, at);
      if (x.kind !== 'start') assert.ok(lines.slice(x.from - 1, x.to).join('\n').includes(x.name), at);
      for (const y of x.inner || []) assert.ok(lines[y.from - 1].includes(y.name), `${at}.${y.name}`);
      for (const [path, name] of x.uses.values()) if (name !== '*' && ours(path) && !g.files.get(path)?.closed) assert.ok(g.find(path, name), `${at} uses ${name} of ${path}`);
    }
    for (const path of f.imports) if (ours(path)) assert.ok(g.files.has(path), `${f.path} loads ${path}`);
  }
  const by = name => [...named(g, name)[0].by].map(x => x.file); assert.ok(by('AddSheet').includes('js/sheets/index.js'), 'sheets are opened by the name of their file');
});

test('a message between the web app and the iPhone app has someone who sends it and someone who hears it', () => {
  assert.ok(g.links.message.size > 20); for (const [name, l] of g.links.message) {
    const is = new Set(l.map(x => x.what)); assert.ok(is.has('web asks') === is.has('iPhone answers') && is.has('web hears') === is.has('iPhone tells'), `${name}: ${[...is].join(', ')}`);
  }
});

test('JavaScript is read the way a browser reads it', () => {
  const uses = src => [...script('x.js', src).parts.find(x => x.name === 'a').uses.values()].map(u => u.join(' ')).sort(), top = 'const b = 1, c = 2;\n';
  assert.deepEqual(uses("import { b, c as d } from './m.js';\nconst a = x => `b ${x(`${d} b`)} ${{ b }}`;"), ['m.js b', 'm.js c'], 'templates in templates');
  assert.deepEqual(uses("import * as m from './m.js';\nconst { b, x: y } = m;\nconst a = () => m.z(b, y);"), ['m.js b', 'm.js x', 'm.js z'], 'everything from a file');
  assert.deepEqual(uses(top + "const a = { b: 2, d: x.b, e: 'b', /* b */ f: /b/g, g: x?.c, c() {} };"), [], 'fields, texts, comments and patterns');
  assert.deepEqual(uses(top + 'const a = 8 / b / c;'), ['x.js b', 'x.js c'], 'a slash that divides');
  assert.deepEqual(uses(top + 'const a = ({ b, x: c = 3 }, ...d) => b + c;'), [], 'names of its own');
  assert.deepEqual(uses(top + 'function a() { for (const b of []) f(b); try { } catch (c) { f(c); } }'), [], 'names of a loop and of a catch');
  assert.deepEqual(uses(top + 'function a() { { const b = 3; f(b); } return b; }'), ['x.js b'], 'a name of its own in only one block');
  for (const [loop, used] of [['const x of y', []], ['const { x } of y', []], ['x of y', []], ['const x of of(y)', ['x.js of']]]) assert.deepEqual(uses(`const of = 1;\nfunction a() { for (${loop}) f(x); }`), used, `the word in a loop is no name: ${loop}`);
  assert.deepEqual(uses(top + 'const a = ({ d = b }) => { const e = () => c, f = 1; return f; };'), ['x.js b', 'x.js c'], 'values that stand in for missing ones');
  const parts = script('x.js', '/* The file */\n\n/* what a does */\nexport const a = 1,   // one\n  b = 2;   // two\nexport default function c() {}\nstart();\ntest(\'it works\', () => {});\n').parts;
  assert.deepEqual(parts.map(x => [x.name, x.from, x.to, x.about, !!x.out]), [['a', 4, 4, 'what a does one', true], ['b', 5, 5, 'two', true], ['c', 6, 6, '', true], ['it works', 8, 8, '', false], ['(start)', 7, 7, '', false]]);
});

test('Swift is read by type, and nothing is guessed', () => {
  const f = swift('x.swift', '/// Keeps runs\nfinal class Store {\n    static let shared = Store()\n    /// one run\n    func save(_ run: Int) -> String { "\\(name(run)) }" }\n    private func name(_ n: Int) -> String {\n        return "a"\n    }\n    var size = 0 { didSet { note("x") } }\n    enum Kind: String { case run, walk }\n}\nextension Date { var ms: Double { 1 } }\n');
  assert.deepEqual(f.parts.map(x => [x.holder, x.name, x.from, x.to, x.about]), [[undefined, 'Store', 2, 11, 'Keeps runs'], ['Store', 'shared', 3, 3, ''], ['Store', 'save', 5, 5, 'one run'], ['Store', 'name', 6, 8, ''], ['Store', 'size', 9, 9, ''], ['Store', 'Kind', 10, 10, ''], ['Kind', 'run', 10, 10, ''], [undefined, 'Date', 12, 12, ''], ['Date', 'ms', 12, 12, '']]);
  const uses = name => [...named(g, name)[0].to_].map(x => `${x.holder}.${x.name}`);
  assert.ok(uses('Bridge.answer').includes('Recorder.begin')); assert.ok(!uses('Bridge.share').includes('Recorder.resume'), 'something else there is called resume too');
});

test('styles are found in rules, not in texts or comments', () => {
  assert.deepEqual([...styles('/* .no */\n.a, .b:hover > .a { background: url("x.no"); margin: .5em }\n@media (x) {\n  .c-d { } }\n')].map(([k, l]) => [k, [...l]]), [['a', [2]], ['b', [2]], ['c-d', [4]]]);
});

/* The point of all this is to be short: what is printed once is paid for again with every later request of the same session */
test('answers are right and short', () => {
  const says = (q, ...all) => { const a = answer(g, q); for (const x of all) assert.ok(a.includes(x), `${q.join(' ')}: ${x} is missing in\n${a.slice(0, 600)}`); };
  says(['saveRun'], '## saveRun  js/store.js:', 'export function saveRun(', 'js/live.js', 'js/model.js'); says(['store.js'], '## js/store.js', 'saveRun()');
  says(['begin'], 'ios/App/Bridge.swift', 'js/live.js', 'iPhone answers'); says(['ft-look'], 'js/app.js', 'js/boot.js'); says(['.strip'], 'css/', 'js/app.js'); says(['heart', 'rate'], 'js/', 'ios/App/');
  says(['saveRun', 'zz'.repeat(3)], '## saveRun', 'Nothing here'); says(['js/icons.js'], 'don’t open it'); says(['code', 'recorder.pause'], 'js/track.js:'); says(['recorder.pause'], 'js/track.js:');
  assert.ok(tokens(answer(g, [])) < 3500, 'the list of files is too long'); assert.ok(tokens(read('CLAUDE.md')) < 450, 'CLAUDE.md is read in every session, so it has to be short');
  for (const f of g.files.values()) assert.ok(tokens(outline(g, f)) < 1500, `too much about ${f.path}`); for (const x of g.parts) assert.ok(tokens(card(g, x)) < 1500, `too much about ${x.name} in ${x.file}`);
});

test('what is written about the code names things that exist', () => {
  for (const doc of ['CLAUDE.md', ...readdirSync(new URL('docs/', root)).filter(f => /\.md$/.test(f)).map(f => 'docs/' + f)]) for (const [, name] of read(doc).matchAll(/`([^`\n]+)`/g)) {
    if (/^[\w./-]+\/$|^[\w./-]+\.(m?js|css|html|swift|py|md|json|yml|sh|svg)$/.test(name)) assert.ok(existsSync(new URL(name, root)) || named(g, name).length, `${doc}: ${name}`);
    else if (/^[\w$.-]+$/.test(name)) assert.ok(named(g, name).length, `${doc}: ${name}`);
  }
});
