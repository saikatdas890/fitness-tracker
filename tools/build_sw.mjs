/* Writes the list of files that sw.js keeps for offline use, and a version made from their contents.
   Run it after any change to the app, before publishing:  node tools/build_sw.mjs
   Without it, phones that already have the app never see the change. tests/pwa.test.mjs fails while the list is out of date. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

/* Every file in the repository must match one of these, so a new one can't be left out by accident. */
const RULES = [
  ['skip', /(^|\/)(\.|LICENSE|README|CLAUDE)|^(sw\.js$|ios\/|docs\/|tools\/|tests\/|screenshots\/|node_modules\/|package)/],
  ['skip', /^vision\/.+\.(bin|json)$/],                        // 25 MB; vision-worker.js keeps its own copy
  ['later', /^vendor\//],                                       // kept once it has been used
  ['files', /^(index\.html|foods\.json|manifest\.webmanifest|icon[\w-]*\.(svg|png)|[\w-]+\.js|vision\/ort\.mjs)$/],
  ['files', /^(css\/.+\.css|js\/.+\.js|fonts\/.+\.woff2)$/]
];

const walk = (root, dir = '') => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(f => {
  const path = dir + f.name;
  return f.isDirectory() ? /^(\.|node_modules)/.test(f.name) ? [] : walk(root, path + '/') : f.isFile() || f.isSymbolicLink() ? [path] : [];
});
const hash = (data, as) => createHash('sha256').update(data).digest(as);

/* { version, files: { path: SHA-256 }, later: { path: SHA-256 } } */
export function scan(root = ROOT) {
  const out = { files: {}, later: {} };
  for (const path of walk(root).sort()) {
    const rule = RULES.find(([, re]) => re.test(path));
    if (!rule) throw new Error(`${path}: say in tools/build_sw.mjs whether this file is kept for offline use`);
    if (rule[0] !== 'skip') out[rule[0]][path] = hash(readFileSync(join(root, path)), 'base64');
  }
  return { version: hash(JSON.stringify(out), 'hex').slice(0, 10), ...out };
}

const START = '/* written by tools/build_sw.mjs, do not edit */\n', END = '/* end of the written part */';
const table = o => Object.keys(o).length ? `{\n${Object.entries(o).map(([k, v]) => `  '${k}': '${v}'`).join(',\n')}\n}` : '{}';
export const block = ({ version, files, later }) => `${START}const VERSION = '${version}';\nconst FILES = ${table(files)};\nconst LATER = ${table(later)};\n${END}`;
export function written(code) { const a = code.indexOf(START), b = code.indexOf(END); if (a < 0 || b < a) throw new Error('sw.js has lost its marked part'); return code.slice(a, b + END.length); }

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = process.argv[2] ?? ROOT, at = join(root, 'sw.js'), code = readFileSync(at, 'utf8'), found = scan(root), next = code.replace(written(code), () => block(found));
  if (next !== code) writeFileSync(at, next);
  console.log(`${next === code ? 'sw.js was already up to date' : 'sw.js updated'}: version ${found.version}, ${Object.keys(found.files).length} files, ${Object.keys(found.later).length} kept on first use`);
}
