/* The page's security policy (in index.html) keeps the browser from ever turning text into a program or into parts of the page, whatever a file, a website or
   a mistake here puts into it. Two things need an exception, and get it here: the names of this app's own background programs, and reading the XML of an activity file. */
const PROGRAMS = ['sw.js', 'scan-worker.js', 'vendor/maplibre/maplibre-gl-worker.mjs'], ROOT = new URL('../', import.meta.url).href;
const rules = {
  createScriptURL(url) { const at = new URL(url, ROOT).href; if (!PROGRAMS.some(p => at === ROOT + p)) throw new TypeError('Not a program of this app'); return at; },
  createHTML: text => text   // only for xml() below
};
const own = globalThis.trustedTypes?.createPolicy('fitness', rules) || rules;
export const program = name => own.createScriptURL(name);
/* The document in a text, for reading. It is never shown, and XML that is read like this runs nothing */
export const xml = text => new DOMParser().parseFromString(own.createHTML(text), 'text/xml');
/* what the map program (MapLibre) may do. It has no need for HTML here */
export const mapRules = { createScriptURL: program, createHTML: () => { throw new TypeError('No HTML on the map'); } };
