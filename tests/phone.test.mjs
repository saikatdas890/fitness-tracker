/* The two sides of the bridge between the screens and the iPhone app. Swift only builds on a Mac, so here both are compared as text. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url)), read = path => readFileSync(ROOT + path, 'utf8');
const app = Object.fromEntries(readdirSync(ROOT + 'ios/App').filter(f => f.endsWith('.swift')).map(f => [f, read('ios/App/' + f)]));
const screens = ['js/app.js', 'js/live.js', 'js/files.js', 'js/views/activity.js', 'js/sheets/welcome.js', 'js/sheets/moveset.js', 'js/sheets/data.js'].map(read).join('\n');

test('the iPhone app answers everything the screens ask for', () => {
  const asked = [...new Set([...screens.matchAll(/\bask\('(\w+)'/g)].map(m => m[1]))], known = [...app['Bridge.swift'].matchAll(/case "(\w+)":/g)].map(m => m[1]);
  assert.ok(asked.length > 15, 'the search itself works'); assert.deepEqual(asked.filter(k => !known.includes(k)), []);
});
test('deleting everything reaches all that the iPhone app keeps', () => {
  const kept = new Set(Object.entries(app).filter(([f]) => f !== 'Rehearsal.swift').flatMap(([, text]) => [...text.matchAll(/forKey: "(\w+)"/g)].map(m => m[1]))), forget = app['Store.swift'].match(/static func forget\(\)[\s\S]*?\n {4}\}/)[0];
  assert.ok(kept.has('rest') && kept.has('auto') && kept.has('health'), 'the search itself works'); assert.deepEqual([...kept].filter(k => !forget.includes(`"${k}"`)), []);
  const asked = app['Bridge.swift'].match(/case "forget":[\s\S]*?case /)[0]; for (const part of ['recorder.drop()', 'AutoRecorder.shared.turn(false', 'Health.shared.turn(false', 'Strap.shared.use(nil', 'Store.forget()']) assert.ok(asked.includes(part), part);
  assert.match(read('js/sheets/data.js'), /async function forget\(\) \{[^}]*removeItem\(k\)[\s\S]*await drop\(\); await phone\?\.ask\('forget'\);\s*\}/, 'the keys go first, so none stays when the phone can’t delete its part');
});
