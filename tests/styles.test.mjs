/* Each screen has its own style sheet, and all of them are on the page together: a name used in two of them would change a screen nobody is looking at. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('no style sheet restyles what another one named', () => {
  const by = new Map(), twice = [];
  for (const f of readdirSync(new URL('../css/', import.meta.url)).filter(f => f !== 'app.css')) {
    const css = readFileSync(new URL('../css/' + f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, list] of css.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g)) for (const s of list.split(',')) { const n = s.trim().match(/^\.([\w-]+)(?:::?[\w-]+)?$/)?.[1]; if (!n || /^(sheet|row|list|card|btn|state|chart|figure|maplibregl)/.test(n)) continue; if (by.has(n) && by.get(n) !== f) twice.push(`.${n} in ${by.get(n)} and ${f}`); by.set(n, f); }
  }
  assert.deepEqual([...new Set(twice)], []);
});
