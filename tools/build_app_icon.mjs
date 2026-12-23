/* Draws the app icon in every size it is needed in: someone running inside the day's ring, green and white on black.
   Usage: node tools/build_app_icon.mjs      needs rsvg-convert (librsvg). Run tools/build_sw.mjs afterwards. */
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ICONS } from '../js/icons.js';

const DARK = '<linearGradient id="g" x2="0" y2="1"><stop stop-color="#2b2c2f"/><stop offset="1" stop-color="#0c0c0e"/></linearGradient>';
const FIGURE = `<g fill="#fff" transform="translate(128 128)"><path d="${ICONS['person-simple-run'][2]}"/><circle cx="152" cy="56" r="20"/></g>`;   // the head is an open ring in the icon set
const MARK = `<g fill="none" stroke="#30d158" stroke-width="42" stroke-linecap="round"><circle cx="256" cy="256" r="172" opacity=".3"/><path d="M256 84a172 172 0 1 1-172 172"/></g>${FIGURE}`;
const svg = body => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>\n`;
const tile = corner => svg(`${DARK}<rect width="512" height="512"${corner ? ` rx="${corner}"` : ''} fill="url(#g)"/>${MARK}`);
const smaller = (body, by) => `<g transform="translate(${256 - 256 * by} ${256 - 256 * by}) scale(${by})">${body}</g>`;
const png = (name, size, source, ...more) => execFileSync('rsvg-convert', ['-w', size, '-h', size, ...more, '-o', name], { input: source });

const round = tile(114);                                     // the corner iPhones use
writeFileSync('icon.svg', round);
png('icon-192.png', 192, round);
png('icon-512.png', 512, round);
png('icon-180.png', 180, tile(0), '-b', '#1b1c1e');          // iPhones cut the corners themselves, and show see-through ones as black
png('icon-maskable-512.png', 512, svg(`${DARK}<rect width="512" height="512" fill="url(#g)"/>${smaller(MARK, .92)}`));   // Android cuts this into its own shape
png('icon-mono-512.png', 512, svg(smaller(MARK, .92)));      // only the shape counts: Android fills it with the theme's colour

execFileSync('rsvg-convert', ['-w', 1024, '-h', 1024, '-b', '#1b1c1e', '-o', 'ios/App/Assets.xcassets/AppIcon.appiconset/icon-1024.png'], { input: tile(0) });

/* what the home screen icon offers on a long press */
const glyph = (name, weight) => svg(`<circle cx="256" cy="256" r="256" fill="#f2f2f7"/><path transform="translate(120 120) scale(1.0625)" fill="#19873c" d="${ICONS[name][weight]}"/>`);
for (const [name, icon, weight] of [['run', 'person-simple-run', 1], ['walk', 'person-simple-walk', 1], ['add', 'plus', 2], ['water', 'drop', 1]]) png(`icon-${name}-192.png`, 192, glyph(icon, weight));
