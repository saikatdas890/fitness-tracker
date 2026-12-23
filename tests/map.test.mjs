/* The map itself needs a browser. What it is given doesn't. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesOf, nightOf } from '../js/map.js';

test('a route becomes a new line wherever the recording was interrupted', () => {
  const at = (i, fresh = 0) => [i, 12.97 + i / 1e4, 77.59, null, i * 11, 0, 0, fresh, i];
  assert.deepEqual(linesOf([at(0, 1), at(1), at(2), at(9, 1), at(10)]).map(l => l.length), [3, 2]);
  assert.deepEqual(linesOf([at(0, 1), at(5, 1), at(6)]).map(l => l.length), [2], 'one point is no line');
  assert.deepEqual(linesOf([[0, 0, 0, null, 0, 0, 0, 1, 0]]), [], 'indoors there are no places');
  assert.deepEqual(linesOf([at(0, 1), at(1)])[0][0], [77.59, 12.97], 'longitude first, as maps want it');
});
test('every kind of layer has a colour for the night', () => {
  const paint = (id, type, of) => nightOf({ id, type, 'source-layer': of });
  const [road, main, fast, edge] = ['highway_minor', 'highway_major_inner', 'highway_motorway_bridge_inner', 'highway_motorway_bridge_casing'].map(id => paint(id, 'line', 'transportation')['line-color']);
  assert.equal(new Set([road, main, fast, edge]).size, 4, 'big roads stand out from small ones'); assert.equal(edge, paint('background', 'background')['background-color']);
  assert.notEqual(paint('water', 'fill', 'water')['fill-color'], paint('landcover_wood', 'fill', 'landcover')['fill-color']); assert.ok(paint('building', 'fill', 'building')['fill-outline-color']);
  assert.ok(paint('label_city', 'symbol', 'place')['text-color']); assert.notEqual(paint('water_name_point_label', 'symbol', 'water_name')['text-color'], paint('label_city', 'symbol', 'place')['text-color']);
  assert.equal(paint('highway-shield-non-us', 'symbol', 'transportation_name'), null); assert.equal(paint('shade', 'raster'), null);
  for (const l of [['a', 'fill', 'unknown'], ['b', 'line', 'unknown'], ['c', 'symbol', 'unknown']]) for (const c of Object.values(paint(...l))) assert.match(c, /^#[0-9a-f]{6}$/);
});
