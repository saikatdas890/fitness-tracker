/* A name that is imported but no longer there only shows when somebody opens that screen. This looks at all of them at once. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const files = (dir, out = []) => { for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) if (e.isDirectory()) { if (e.name !== 'vendor') files(join(dir, e.name), out); } else if (/\.m?js$/.test(e.name)) out.push(join(ROOT, dir, e.name)); return out; };
const code = f => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const names = list => list.split(',').map(s => s.trim()).filter(Boolean).map(s => s.split(/\s+as\s+/));

/* what a module offers; null for one that can't be read this way */
const offers = new Map();
function exportsOf(f) {
  if (offers.has(f)) return offers.get(f); const has = new Set(), src = code(f); offers.set(f, has);
  for (const [, n] of src.matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|class)\s+([\w$]+)/g)) has.add(n);
  for (const [, l] of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const [a, b] of names(l)) has.add(b || a);
  if (/export\s+default/.test(src)) has.add('default');
  /* const a = ..., b = ...: every name that stands before an equals sign at the top level of the statement */
  for (const m of src.matchAll(/export\s+(?:const|let|var)\s+/g)) {
    let i = m.index + m[0].length, depth = 0, word = '', want = true, quote = '';
    for (; i < src.length; i++) {
      const c = src[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
      if (want) { if (/[\w$]/.test(c)) { word += c; continue; } if (c === '{' || c === '[') { const end = src.indexOf(c === '{' ? '}' : ']', i); for (const n of src.slice(i + 1, end).split(',')) has.add(n.split(/[:=]/).pop().trim()); i = end; want = false; word = ''; continue; } if (word) { has.add(word); word = ''; want = false; } else continue; }
      if ('\'"`'.includes(c)) quote = c; else if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--; else if (c === ',' && !depth) want = true; else if (c === ';' && !depth) break; else if (c === '\n' && !depth && /[;}\n]/.test(src[i - 1])) break;
    }
  }
  return has;
}

test('everything that is imported is there', () => {
  const missing = [];
  for (const f of files('js')) {
    const src = code(f), need = (path, list) => {
      if (!path.startsWith('.')) return; const to = join(dirname(f), path); if (!existsSync(to)) return missing.push(`${relative(ROOT, f)}: no file ${path}`);
      const has = exportsOf(to); for (const [n] of list) if (!has.has(n)) missing.push(`${relative(ROOT, f)}: ${n} from ${path}`);
    };
    for (const [, def, list, path] of src.matchAll(/import\s+(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}\s*)?from\s*['"]([^'"]+)['"]/g)) need(path, [...names(list || ''), ...def ? [['default']] : []]);
    for (const [, list, path] of src.matchAll(/export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) need(path, names(list));
    for (const [, path] of src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) need(path, []);
    /* m.name after import('./x.js').then(m => ...) */
    for (const [, path, v, rest] of src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)\.then\(\s*\(?([\w$]+)\)?\s*=>\s*([^\n]{0,200})/g)) need(path, [...rest.matchAll(new RegExp(`(?<![\\w$.])${v}\\.([\\w$]+)`, 'g'))].map(x => [x[1]]));
    for (const [, list, path] of src.matchAll(/\{([^{}]*)\}\s*=\s*await\s+import\(\s*['"]([^'"]+)['"]\s*\)/g)) need(path, list.split(',').map(s => [s.split(':')[0].trim()]).filter(x => x[0]));
  }
  assert.deepEqual(missing, []);
});
