/* A real map under a route. The map program (MapLibre, kept with this app) and its pictures (OpenFreeMap, from OpenStreetMap data) are only loaded when a map is shown.
     const map = await drawMap(box, { rows, dark, still });     rows: from unpack() in track.js; still: a picture that opens on a tap, not something to push around
     map.move([[lat, lng], ...]); map.remove() */
const HOST = 'https://tiles.openfreemap.org/styles/', INK = { route: ['#19873c', '#30d158'], edge: ['#fff', '#000'] };
let lib = null;
const load = () => lib ||= import('../vendor/maplibre/maplibre-gl.mjs').then(m => { m.setWorkerUrl(new URL('../vendor/maplibre/maplibre-gl-worker.mjs', import.meta.url).href); return m; }).catch(e => { lib = null; throw e; });

/* the points as lines, a new one wherever the recording was interrupted */
export const linesOf = rows => { const out = []; for (const r of rows) { if (!r[1] && !r[2]) continue; if (r[7] || !out.length) out.push([]); out.at(-1).push([r[2], r[1]]); } return out.filter(l => l.length > 1); };
const shape = lines => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } });
const dots = lines => ({ type: 'FeatureCollection', features: lines.length ? [[lines[0][0], 'start'], [lines.at(-1).at(-1), 'end']].map(([coordinates, what]) => ({ type: 'Feature', properties: { what }, geometry: { type: 'Point', coordinates } })) : [] });
const around = lines => { let a = [180, 90], b = [-180, -90]; for (const l of lines) for (const p of l) for (const i of [0, 1]) { a[i] = Math.min(a[i], p[i]); b[i] = Math.max(b[i], p[i]); } return [a, b]; };

export async function drawMap(box, { rows, dark, still, colour }) {
  const lines = linesOf(rows); if (!lines.length) throw new Error('no route'); const { Map: MapView } = await load(), k = dark ? 1 : 0;
  const map = new MapView({ container: box, style: HOST + (dark ? 'dark' : 'positron'), bounds: around(lines), fitBoundsOptions: { padding: still ? 28 : 44, maxZoom: 16.5 }, interactive: !still, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: still ? 0 : 200 });
  const own = { colour: colour || INK.route[k] };
  await new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error('slow')), 15000); map.on('error', e => { if (!map.isStyleLoaded()) { clearTimeout(late); no(e.error || new Error('map')); } else console.warn(e.error?.message); });
    map.on('style.load', () => {
      const round = { 'line-cap': 'round', 'line-join': 'round' };
      map.addSource('route', { type: 'geojson', data: shape(lines) }); map.addSource('ends', { type: 'geojson', data: dots(lines) });
      map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout: round, paint: { 'line-color': INK.edge[k], 'line-width': 7, 'line-opacity': .85 } }); map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': own.colour, 'line-width': 4 } });
      map.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': 5.5, 'circle-color': ['match', ['get', 'what'], 'start', INK.edge[k], own.colour], 'circle-stroke-width': 2.5, 'circle-stroke-color': ['match', ['get', 'what'], 'start', own.colour, INK.edge[k]] } });
      clearTimeout(late); ok();
    });
  }).catch(e => { map.remove(); throw e; });
  return { map, remove: () => map.remove() };
}
