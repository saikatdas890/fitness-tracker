/* A real map under a route. The map program (MapLibre, kept with this app) and its pictures (OpenFreeMap, from OpenStreetMap data) are only loaded when a map is shown.
     const map = await drawMap(box, { rows, dark, still });     rows: from unpack() in track.js; still: a picture that opens on a tap, not something to push around
     map.me([lat, lng], off)     where the person is now, and how many metres from the route. The map follows, wide enough for the route to stay on it, but not for a while after it was moved by hand
     map.remove()
   It resolves once the map has been painted with everything on it, so whatever stands in for it can stay until then. */
import { mapRules } from './trust.js';

const STYLE = 'https://tiles.openfreemap.org/styles/positron', INK = { route: ['#19873c', '#30d158'], edge: ['#fff', '#000'], me: ['#0a66d8', '#0a84ff'] };
let lib = null;
const load = () => lib ||= import('../vendor/maplibre/maplibre-gl.mjs').then(m => { m.setTrustedTypesPolicy(mapRules); m.setWorkerUrl(new URL('../vendor/maplibre/maplibre-gl-worker.mjs', import.meta.url).href); return m; }).catch(e => { lib = null; throw e; });

/* the points as lines, a new one wherever the recording was interrupted */
export const linesOf = rows => { const out = []; for (const r of rows) { if (!r[1] && !r[2]) continue; if (r[7] || !out.length) out.push([]); out.at(-1).push([r[2], r[1]]); } return out.filter(l => l.length > 1); };
const shape = lines => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } });
const dots = lines => ({ type: 'FeatureCollection', features: lines.length ? [[lines[0][0], 'start'], [lines.at(-1).at(-1), 'end']].map(([coordinates, what]) => ({ type: 'Feature', properties: { what }, geometry: { type: 'Point', coordinates } })) : [] });
const around = lines => { let a = [180, 90], b = [-180, -90]; for (const l of lines) for (const p of l) for (const i of [0, 1]) { a[i] = Math.min(a[i], p[i]); b[i] = Math.max(b[i], p[i]); } return [a, b]; };

/* The same map for dark mode, in the greys of this app. OpenFreeMap has a dark one too, but its streets can hardly be made out behind a route. */
const NIGHT = { land: '#1c1c1e', town: '#202023', green: '#1f2b22', water: '#15232f', house: '#28282b', path: '#323236', road: '#3b3b40', main: '#4c4c52', fast: '#5c5c63', rail: '#303034', border: '#55555b', text: '#a1a1a8', sea: '#6f93b5' };
const AREA = { water: 'water', park: 'green', landcover: 'green', landuse: 'town', building: 'house', aeroway: 'road' }, WAY = [[/casing/, 'land'], [/rail/, 'rail'], [/motorway/, 'fast'], [/major/, 'main'], [/path|pier/, 'path']];
export const nightOf = ({ id, type, 'source-layer': of = '' }) => type === 'background' ? { 'background-color': NIGHT.land } : type === 'fill' ? { 'fill-color': NIGHT[AREA[of] || 'land'], ...of === 'building' && { 'fill-outline-color': NIGHT.path } }
  : type === 'line' ? { 'line-color': NIGHT[of === 'transportation' ? WAY.find(([is]) => is.test(id))?.[1] || 'road' : of === 'boundary' ? 'border' : of === 'waterway' ? 'water' : 'road'] }
    : type === 'symbol' && !/shield/.test(id) ? { 'text-color': NIGHT[/^water/.test(of) ? 'sea' : 'text'], 'text-halo-color': NIGHT.land } : null;   // null: left out, like the white signs with road numbers

/* The closest zoom at which something that many metres away is still on a map of so many pixels. In half steps, so that it doesn't change with each position */
export const zoomFor = (m, side, lat) => Math.floor(2 * Math.log2(40075017 / 512 * Math.cos(lat * Math.PI / 180) * side / (2.5 * Math.max(1, m)))) / 2;

export async function drawMap(box, { rows, dark, still, colour }) {
  const lines = linesOf(rows); if (!lines.length) throw new Error('no route'); const { Map: MapView } = await load(), k = dark ? 1 : 0;
  const map = new MapView({ container: box, style: STYLE, bounds: around(lines), fitBoundsOptions: { padding: still ? 28 : 44, maxZoom: 16.5 }, interactive: !still, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: still ? 0 : 200 });
  const own = { colour: colour || INK.route[k] };
  await new Promise((ok, no) => {
    let styled = false; const late = setTimeout(() => no(new Error('slow')), 30000), stop = e => { clearTimeout(late); no(e || new Error('map')); };
    map.on('error', e => styled ? console.warn('Map:', e.error?.message) : stop(e.error)); map.on('webglcontextlost', () => stop());
    map.on('style.load', () => {
      styled = true; if (dark) for (const l of map.getStyle().layers) { const paint = nightOf(l); if (!paint) map.setLayoutProperty(l.id, 'visibility', 'none'); else for (const [k, v] of Object.entries(paint)) map.setPaintProperty(l.id, k, v); }
      const round = { 'line-cap': 'round', 'line-join': 'round' };
      map.addSource('route', { type: 'geojson', data: shape(lines) }); map.addSource('ends', { type: 'geojson', data: dots(lines) });
      map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout: round, paint: { 'line-color': INK.edge[k], 'line-width': 7, 'line-opacity': .85 } }); map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': own.colour, 'line-width': 4 } });
      map.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': 5.5, 'circle-color': ['match', ['get', 'what'], 'start', INK.edge[k], own.colour], 'circle-stroke-width': 2.5, 'circle-stroke-color': ['match', ['get', 'what'], 'start', own.colour, INK.edge[k]] } });
    });
    map.once('load', () => { clearTimeout(late); ok(); });
  }).catch(e => { map.remove(); throw e; });
  let here = false, moved = 0, zoom = 16; map.on('movestart', e => { if (e.originalEvent) moved = Date.now(); }); map.on('zoomend', e => { if (e.originalEvent) zoom = map.getZoom(); }); const point = at => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [at[1], at[0]] } });
  const me = (at, off = 0) => {
    if (here) map.getSource('me').setData(point(at)); else { map.addSource('me', { type: 'geojson', data: point(at) }); map.addLayer({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': INK.me[k], 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' } }); }
    if (Date.now() - moved > 9000) map.easeTo({ center: [at[1], at[0]], zoom: Math.min(zoom, zoomFor(off, Math.min(box.clientWidth, box.clientHeight), at[0])), duration: here ? 900 : 0 }); here = true;
  };
  return { map, me, remove: () => map.remove() };
}
