import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/worlddef.js';
import { RoadGraph } from '../src/nav.js';
import { SURFACE } from '../src/car.js';

const graph = new RoadGraph(W.roads);

test('every road can be reached and none ends in the open', () => {
  const seen = new Set([graph.nodes[0]]), todo = [graph.nodes[0]];
  while (todo.length) for (const e of todo.pop().edges) for (const n of [e.a, e.b]) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  assert.equal(seen.size, graph.nodes.length);
  for (const n of graph.nodes) assert.ok(n.edges.length > 1, `dead end at ${n.x | 0}, ${n.z | 0}`);
});

test('roads stay on land and are never too steep', () => {
  for (const { id, path: p } of W.roads) for (let i = 1; i < p.n; i++) {
    assert.ok(W.inland(p.X[i], p.Z[i]) > 25, `${id} runs into the sea at ${p.X[i] | 0}, ${p.Z[i] | 0}`);
    assert.ok(Math.abs(p.Y[i] - p.Y[i - 1]) / p.ds < 0.14, `${id} is too steep at ${p.X[i] | 0}, ${p.Z[i] | 0}`);
  }
});

test('the island is about 6 km across and has everything on it', () => {
  let x0 = 1e9, x1 = -1e9;
  for (let x = -W.HALF; x < W.HALF; x += 24) for (let z = -W.HALF; z < W.HALF; z += 24) if (W.inland(x, z) > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  assert.ok(x1 - x0 > 5800 && x1 - x0 < 6400, `${x1 - x0} m`);
  const count = (t) => W.places.filter((p) => p.type === t).length;
  assert.deepEqual(['race', 'stage', 'champ', 'trap', 'drift', 'avg', 'garage'].map(count), [16, 4, 4, 10, 7, 4, 4]);
  assert.equal(W.boards.length, 40);
  for (const p of [...W.places, ...W.boards]) {
    assert.ok(W.inland(p.x, p.z) > 20);
    if (p.r || !p.type) assert.ok(W.waterAt(p.x, p.z).edge > 5, `${p.id} stands in water`);
  }
  for (const p of W.boards) assert.ok(W.index.near(p.x, p.z).edge !== undefined);
});

test('rivers only run downhill, and bridges clear the water', () => {
  for (const r of W.rivers) for (let i = 1; i < r.L.length; i++) assert.ok(r.L[i] <= r.L[i - 1] + 1e-9, r.name);
  let bridges = 0;
  for (const r of W.roads) for (const [a, b] of r.bridges) {
    bridges++;
    for (let i = a; i <= b; i++) { const x = r.path.X[i], z = r.path.Z[i], w = W.waterAt(x, z); if (w.edge < 0) assert.ok(W.base(x, z) > w.level + 1.6, `${r.id} is awash at ${x | 0}, ${z | 0}: ${(W.base(x, z) - w.level).toFixed(1)} m`); }
  }
  assert.ok(bridges > 40);
});

test('city buildings stand on their blocks, clear of the streets', () => {
  const B = W.buildings;
  assert.ok(B.length / 7 > 250);
  for (let i = 0; i < B.length; i += 7) {
    const [x, z, w, d, h] = B.slice(i, i + 5), c = Math.cos(h), s = Math.sin(h);
    assert.ok(W.lotAt(x, z), `building at ${x}, ${z}`);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const px = x + (a * w * c + b * d * s) / 2, pz = z + (-a * w * s + b * d * c) / 2;
      assert.ok(W.index.near(px, pz).edge > 1, `building at ${x}, ${z} blocks a street`);
    }
  }
});

test('GPS finds a way from the garage to every place', () => {
  for (const p of W.places) {
    if (p === W.HQ) continue;
    const road = W.ROAD[p.road], r = graph.route(graph.locate(W.ROAD[W.HQ.road], W.HQ.s), graph.locate(road, p.s));
    assert.ok(r && r.pts.length > 1, p.id);
  }
});

test('there are tarmac, dirt, snow, sand and cobbled roads, each where it belongs', () => {
  const km = {}, at = {};
  for (const r of W.roads) {
    assert.ok(SURFACE[r.surface], r.id);
    km[r.surface] = (km[r.surface] || 0) + r.path.length / 1000;
    for (let i = 0; i < r.path.n; i++) { const k = r.surface + ' ' + W.regionAt(r.path.X[i], r.path.Z[i]); at[k] = (at[k] || 0) + r.path.ds / 1000; }
  }
  assert.ok(km.dirt > 6 && km.packed > 3 && km.hardsand > 1.5 && km.cobble > 1, JSON.stringify(km));
  assert.ok(at['packed alpine'] > km.packed * 0.9 && at['cobble city'] > km.cobble * 0.9);
});

test('park fountains and paths stay off the streets', () => {
  assert.ok(W.parks.length >= 4);
  for (const p of W.parks) {
    assert.ok(W.index.near(p.x, p.z).edge > p.r + 1);
    for (const [ax, az, x, z] of p.paths) for (const w of [-1.5, 1.5]) {
      const d = Math.hypot(x - ax, z - az), px = x + ((z - az) / d) * w, pz = z - ((x - ax) / d) * w;
      assert.ok(W.index.near(px, pz).edge > 0, `path at ${px | 0}, ${pz | 0} crosses the kerb`);
    }
  }
});
