// The open world: builds the island scene and answers what the ground is like anywhere on it.
import * as THREE from 'three';
import * as W from './worlddef.js';
import { Terrain, ribbon, roadCols } from './terrain.js';
import { Sky } from './sky.js';
import { Scatter, Buildings, vertexMat, SOLID, SOFT, BOXES, WASH } from './scenery.js';
import { Builder, rgb } from './geo.js';
import { LOOK, regionDetail, regionColor, pickProp, roadMaterial, sea, waterMaterial } from './trackscene.js';
import { VERGE } from './trackenv.js';
import { hitCircle, hitBox, bounceOff } from './crash.js';
import { ROAD_U0, ROAD_U1, brandTexture, labelTexture, beamTexture } from './textures.js';
import { rng, fbm, lerp, smoothstep, clamp } from './util.js';
import { bakedCar, bakedMaterial } from './carmodel.js';
import { CAR } from './data.js';

const OFF = { city: 'grass', meadow: 'grass', forest: 'grass', desert: 'sand', alpine: 'snow', coast: 'sand' };
const inCity = (x, z, m = 0) => W.cityDist(x, z) < m;
const wet = {};

export const MARK = { race: '#ff4b2b', stage: '#ff8a1f', champ: '#ffc83d', garage: '#19c2b0', trap: '#4aa3ff', drift: '#c36bff', avg: '#4aa3ff' };

/** Grid of fixed obstacles. */
class Colliders {
  constructor() { this.size = 24; this.map = new Map(); }
  _k(a, b) { return (a + 1024) * 2048 + b + 1024; }
  add(c, r) {
    const s = this.size;
    for (let i = Math.floor((c.x - r) / s); i <= Math.floor((c.x + r) / s); i++) for (let j = Math.floor((c.z - r) / s); j <= Math.floor((c.z + r) / s); j++) {
      const k = this._k(i, j);
      if (!this.map.has(k)) this.map.set(k, []);
      this.map.get(k).push(c);
    }
  }
  at(x, z) { return this.map.get(this._k(Math.floor(x / this.size), Math.floor(z / this.size))); }
}

export class World {
  constructor(engine) {
    this.engine = engine;
    this.scene = new THREE.Scene();
    this.col = new Colliders();
    this.spin = [];
    this.near = {};
    this.wet = {};
    this.smashed = [];
  }

  /** Builds in steps so the loading bar can move. */
  *build() {
    yield ['Raising the island', 0.05];
    this.sky = new Sky(this.scene, 'world', this.engine);
    this._terrain();
    yield ['Colouring the ground', 0.3];
    this.scene.add(this.terrain.build());
    this.water = waterMaterial();
    this.sea = sea(24000, 0, this.water);
    this.scene.add(this.sea);
    yield ['Filling the rivers', 0.42];
    this.solid = new Builder();
    this._water();
    yield ['Laying 70 km of road', 0.5];
    this._roads();
    this._bridges();
    yield ['Building Punawadi', 0.62];
    this._city();
    yield ['Opening the festival', 0.7];
    this._landmarks();
    this._places();
    yield ['Planting trees', 0.8];
    this._nature();
    yield ['Final checks', 0.96];
    const m = new THREE.Mesh(this.solid.geometry(), vertexMat());
    m.castShadow = m.receiveShadow = true;
    // Parapets are too thin to receive the shadow map cleanly: it left a sawtooth along their tops.
    const rails = new THREE.Mesh(this.rails.geometry(), vertexMat());
    rails.castShadow = true;
    this.scene.add(m, rails);
  }

  _terrain() {
    const n = (W.HALF * 2) / W.CELL;
    const c = [0, 0, 0];
    this.terrain = new Terrain({
      minX: -W.HALF, minZ: -W.HALF, nx: n, nz: n, cell: W.CELL, base: W.base, paths: W.roads.map((r) => r.path),
      detail: (x, z, d, b) => {
        const e = W.inland(x, z);
        let h = 0;
        if (e > 0) {
          W.blendRegions(x, z, (r, w) => { h += w * regionDetail(r, x, z, d); });
          h *= smoothstep(0, 260, e);
          if (inCity(x, z, 60)) h = 0;
          else { const w = W.waterAt(x, z, wet); if (w.edge < 46) h *= smoothstep(6, 46, w.edge); }
        }
        // The beach runs into the sea.
        return e < 90 ? lerp(-13 - b, h, smoothstep(-90, 90, e)) : h;
      },
      carve: (x, z, y) => {
        // Beds of rivers and lakes. City blocks are laid as slabs, so the ground stays below them.
        const w = W.waterAt(x, z, wet);
        if (w.edge < 16) y = Math.min(y, lerp(w.level - (w.lake ? 2.2 + 4 * smoothstep(-2, -26, w.edge) : 1.9), y, smoothstep(-5, 15, w.edge)));
        if (W.padAt(x, z, 14)) y = Math.min(y, W.base(x, z) - 0.35);
        return inCity(x, z) && W.lotAt(x, z) ? y - 1.1 : y;
      },
      keep: (x, z, d, top) => top > -9,
      color: (x, z, y, ny, d, out) => {
        if (y < 3.2 && W.inland(x, z) < 130) { const s = rgb(y < 0.4 ? '#cdb987' : '#ecdba9'); out[0] = s[0]; out[1] = s[1]; out[2] = s[2]; return; }
        const wa = W.waterAt(x, z, wet);
        if (wa.edge < 9 && y < wa.level + 1.5) { const s = rgb(y < wa.level - 0.3 ? '#8d8a63' : '#c4b07c'); out[0] = s[0]; out[1] = s[1]; out[2] = s[2]; return; }
        let r0 = 0, g0 = 0, b0 = 0, s = 0;
        W.blendRegions(x, z, (r, w) => { regionColor((r === 'coast' && y > 14) || r === 'city' ? 'meadow' : r, x, z, y, ny, d, c); r0 += c[0] * w; g0 += c[1] * w; b0 += c[2] * w; s += w; });
        out[0] = r0 / s; out[1] = g0 / s; out[2] = b0 / s;
      },
    });
  }

  _roads() {
    this.pieces = [];
    const c = [0, 0, 0], verge = (x, z) => {
      if (inCity(x, z, 12)) return rgb('#8e9091');
      this.terrain.o.color(x, z, W.base(x, z), 1, 0, c);
      const v = 0.97 + 0.12 * fbm(x / 13, z / 13, 2);
      return [c[0] * v, c[1] * v, c[2] * v];
    };
    const order = { dirt: 0, lane: 1, street: 2, coast: 3, highway: 4 }, mats = {};
    for (const r of W.roads) {
      const mat = (mats[r.kind + r.top] ||= roadMaterial(r.top, order[r.kind]));
      const p = r.path, end = p.closed ? p.n : p.n - 1;
      // Bridges have no grass verge.
      const cols = roadCols(p.hw, VERGE).map(([lat, ...c]) => [Math.abs(lat) > p.hw ? (i) => (r.onBridge[i] ? Math.sign(lat) * Math.min(Math.abs(lat), p.hw + 0.4) : lat) : lat, ...c]);
      for (let a = 0; a < end; a += 48) {
        const m = new THREE.Mesh(ribbon(p, cols, { from: a, to: Math.min(end, a + 48), lift: r.lift, color: verge }), mat);
        m.receiveShadow = true;
        m.matrixAutoUpdate = false;
        this.scene.add(m);
        this.pieces.push(m);
      }
    }
  }

  _water() {
    const add = (pos, ix) => {
      const g = new THREE.BufferGeometry(), nor = new Float32Array(pos.length);
      for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(ix);
      const m = new THREE.Mesh(g, this.water);
      m.receiveShadow = true;
      this.scene.add(m);
    };
    for (const r of W.rivers) {
      const p = r.path;
      for (let a = 0; a < p.n - 1; a += 60) {
        const b = Math.min(p.n - 1, a + 60), pos = [], ix = [];
        for (let i = a; i <= b; i++) {
          // The banks hide the edges of the ribbon.
          const w = W.riverWidth(r, i) + 6.5, x = p.X[i], z = p.Z[i], n = (i - a) * 2;
          pos.push(x + p.TZ[i] * w, r.L[i], z - p.TX[i] * w, x - p.TZ[i] * w, r.L[i], z + p.TX[i] * w);
          if (i > a) ix.push(n - 2, n - 1, n, n - 1, n + 1, n);
        }
        add(pos, ix);
      }
    }
    for (const l of W.lakes) {
      // A little wider than the lake for the same reason.
      let pts = l.pts.map((p) => new THREE.Vector2(p[0], p[1]));
      if (THREE.ShapeUtils.isClockWise(pts)) pts = pts.reverse();
      const out = pts.map((p, i) => {
        const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length], dx = b.x - a.x, dz = b.y - a.y, d = Math.hypot(dx, dz) || 1;
        return new THREE.Vector2(p.x + (dz / d) * 4, p.y - (dx / d) * 4);
      });
      const pos = [], ix = [];
      for (const p of out) pos.push(p.x, l.level + 0.02, p.y);
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(out, [])) ix.push(a, c, b);
      add(pos, ix);
    }
  }

  /** Give-way lines where a smaller road meets a bigger one, and clean tarmac where equals cross. */
  _junctions(graph) {
    const b = new Builder(), pads = {}, o = {}, p0 = {};
    const plain = (r) => !['dirt', 'snow', 'sand', 'cobble'].includes(r.top);
    for (const n of graph.nodes) {
      const roads = [...new Set(n.edges.map((e) => e.road))];
      if (roads.length < 2) continue;
      const main = roads.reduce((a, r) => (r.lift > a.lift || (r.lift === a.lift && r.path.hw > a.path.hw) ? r : a)), equals = roads.filter((r) => r.lift === main.lift && plain(r));
      if (equals.length > 1 && plain(main)) {
        // Strips of the main road's own surface, taken from between its painted lines.
        const R = Math.min(...equals.map((r) => r.path.hw)) - 0.3, N = 14, pad = (pads[main.top] ||= new Builder());
        const at = (x, z) => [n.x + x, this.height(n.x + x, n.z + z) + 0.012, n.z + z];
        for (let k = 0; k < N; k++) {
          const x0 = -R + (2 * R * k) / N, x1 = x0 + (2 * R) / N, c0 = Math.sqrt(Math.max(0, R * R - x0 * x0)), c1 = Math.sqrt(Math.max(0, R * R - x1 * x1));
          const ua = ROAD_U0 + (ROAD_U1 - ROAD_U0) * (k % 2 ? 0.2 : 0.08), ub = ROAD_U0 + (ROAD_U1 - ROAD_U0) * (k % 2 ? 0.08 : 0.2), v = (z) => (n.z + z) / 14;
          for (let q = 0; q < 6; q++) {
            const a = -1 + q / 3, d = a + 1 / 3, A = at(x0, c0 * a), B = at(x1, c1 * a), C = at(x1, c1 * d), D = at(x0, c0 * d);
            pad.tri(A, D, C, '#ffffff', [ua, v(c0 * a)], [ua, v(c0 * d)], [ub, v(c1 * d)]); pad.tri(A, C, B, '#ffffff', [ua, v(c0 * a)], [ub, v(c1 * d)], [ub, v(c1 * a)]);
          }
        }
      }
      for (const e of n.edges) {
        const r = e.road;
        if (r === main || !plain(r)) continue;
        const sgn = e.a === n ? 1 : -1, s0 = sgn > 0 ? e.s0 : e.s1;
        // Walk away from the junction until the side road is clear of the main one.
        let d = 2;
        for (; d < 40 && d < e.len; d += 0.5) { r.path.at(s0 + sgn * d, o); main.path.project(o.x, o.z, -1, p0); if (p0.dist > main.path.hw + 1.1) break; }
        if (d >= 40 || d >= e.len) continue;
        const hw = r.path.hw, P = (lat, ds) => { const q = r.path.point(s0 + sgn * (d + ds), sgn * lat, {}); return [q.x, this.height(q.x, q.z) + 0.012, q.z]; };
        for (let l = 0.4; l < hw - 0.7; l += 0.95) for (const row of [0, 0.55]) {
          const a = P(l, row), c = P(l + 0.6, row), f = P(l + 0.6, row + 0.32), g = P(l, row + 0.32);
          if ((c[0] - a[0]) * (g[2] - a[2]) - (c[2] - a[2]) * (g[0] - a[0]) < 0) b.quad(a, c, f, g, '#f1efe8'); else b.quad(g, f, c, a, '#f1efe8');
        }
      }
    }
    const put = (k, mat, uv) => { const m = new THREE.Mesh(k.geometry(uv), mat); m.receiveShadow = true; this.scene.add(m); };
    for (const top in pads) put(pads[top], roadMaterial(top, 5), true);
    if (!b.empty) put(b, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -27 }));
  }

  /** Parapets, sides and piers wherever a road crosses water. */
  _bridges() {
    const s = this.solid, w = (this.rails = new Builder()), LOOKS = { highway: '#d3cec2', coast: '#d3cec2', street: '#d9c6a4', lane: '#a89a80', dirt: '#7b5a3b' };
    for (const r of W.roads) for (const [a, b] of r.bridges) {
      const p = r.path, col = LOOKS[r.kind], tall = r.kind === 'dirt' ? 0.7 : 0.95, deep = 1.15;
      s.at(0, 0, 0);
      for (let i = a; i < b; i++) {
        const j = i + 1, P = (k, lat, dy) => { const x = p.X[k] + p.TZ[k] * lat, z = p.Z[k] - p.TX[k] * lat; return [x, W.base(x, z) + dy, z]; };
        s.quad(P(i, -p.hw - 0.4, -deep), P(i, p.hw + 0.4, -deep), P(j, p.hw + 0.4, -deep), P(j, -p.hw - 0.4, -deep), '#6d6a63');
        for (const side of [1, -1]) {
          const m = P(i, side * (p.hw + 0.55), 0), n = P(j, side * (p.hw + 0.55), 0);
          // Leave gaps where another road joins.
          const open = W.index.near(m[0], m[2], this.near).edge < 0.35 || W.index.near(n[0], n[2], this.near).edge < 0.35, top = open ? 0.02 : tall;
          const q = (u, v, m2, x) => (side > 0 ? w.quad(u, v, m2, x, col) : w.quad(x, m2, v, u, col));
          const inn = side * (p.hw + 0.25), outr = side * (p.hw + 0.75);
          q(P(i, inn, -0.1), P(i, inn, top), P(j, inn, top), P(j, inn, -0.1));
          q(P(i, inn, top), P(i, outr, top), P(j, outr, top), P(j, inn, top));
          q(P(i, outr, top), P(i, outr, -deep), P(j, outr, -deep), P(j, outr, top));
          if (open) continue;
          const x = (m[0] + n[0]) / 2, z = (m[2] + n[2]) / 2, dx = n[0] - m[0], dz = n[2] - m[2], len = Math.hypot(dx, dz) / 2;
          this.col.add({ x, z, deck: (m[1] + n[1]) / 2, box: { x, z, hx: 0.3, hz: len, h: Math.atan2(dx, dz) } }, len + 3);
        }
        if ((i - a) % 3 === 1 && W.waterAt(p.X[i], p.Z[i], wet).edge < 1) {
          const y = W.base(p.X[i], p.Z[i]), h = Math.atan2(p.TX[i], p.TZ[i]);
          s.at(p.X[i], y, p.Z[i], h).box(0, -9, 0, p.width * 0.78, 9 - deep, 1.3, '#a9a498').at(0, 0, 0);
        }
      }
    }
  }

  /** Flat ground with a kerb round it. Follows the gentle fall of the land towards the rivers. */
  _slab(pts, lift, top, side) {
    const b = this.solid.at(0, 0, 0), y = (p, d) => [p.x, W.base(p.x, p.y) + d, p.y];
    let c = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    if (THREE.ShapeUtils.isClockWise(c)) c = c.reverse();
    const lay = (p, q, r, n) => {
      const d = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)], m = Math.max(...d);
      if (m > 20 && n < 9) {
        const [u, v, w] = m === d[0] ? [p, q, r] : m === d[1] ? [q, r, p] : [r, p, q], k = new THREE.Vector2((u.x + v.x) / 2, (u.y + v.y) / 2);
        lay(u, k, w, n + 1); lay(k, v, w, n + 1);
      } else b.tri(y(p, lift), y(r, lift), y(q, lift), top);
    };
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(c, [])) lay(c[i], c[j], c[k], 0);
    c.forEach((p, i) => {
      const q = c[(i + 1) % c.length], n = Math.ceil(p.distanceTo(q) / 20);
      for (let k = 0; k < n; k++) { const u = p.clone().lerp(q, k / n), v = p.clone().lerp(q, (k + 1) / n); b.quad(y(v, -1.6), y(u, -1.6), y(u, lift), y(v, lift), side); }
    });
  }

  _city() {
    const R = rng(99), bl = new Buildings(), B = W.buildings, s = this.solid;
    for (const l of W.lots) this._slab(l.pts, 0.14, l.green ? '#7fa04a' : '#b9b7b0', '#a5a39c');
    for (const p of W.parks) {
      const ring = (r) => Array.from({ length: 20 }, (_, i) => [p.x + Math.cos(i * 0.31416) * r, p.z + Math.sin(i * 0.31416) * r]);
      this._slab(ring(p.r + 3), 0.2, '#d9cfb4', '#c9bfa4');
      for (const [ax, az, bx, bz] of p.paths) {
        const d = Math.hypot(bx - ax, bz - az), u = ((bz - az) / d) * 1.5, v = (-(bx - ax) / d) * 1.5;
        this._slab([[ax + u, az + v], [bx + u, bz + v], [bx - u, bz - v], [ax - u, az - v]], 0.18, '#d9cfb4', '#c9bfa4');
      }
      const y = W.base(p.x, p.z) + 0.1;
      s.at(p.x, y, p.z).cyl(0, -0.6, 0, p.r, p.r, 1.4, 20, '#cfc9ba', { capColor: '#57a5bf' });
      s.cyl(0, 0.8, 0, 1.3, 0.6, 2.2, 10, '#d9d3c4').cyl(0, 2.8, 0, 0.7, 2.4, 0.5, 12, '#d9d3c4', { capColor: '#8fd0e2' }).cyl(0, 3.3, 0, 0.35, 0.1, 1.5, 8, '#dff3f8');
      this._circle(p.x, p.z, p.r);
    }
    for (let i = 0; i < B.length; i += 7) bl.add(B[i], W.base(B[i], B[i + 1]) + 0.1, B[i + 1], B[i + 2], B[i + 3], B[i + 5], B[i + 4], B[i + 6], R);
    for (const b of bl.colliders) this.col.add({ box: b, x: b.x, z: b.z }, Math.hypot(b.hx, b.hz) + 3);
    this.scene.add(bl.build());
  }

  _circle(x, z, r, extra) { this.col.add({ x, z, r, ...extra }, r + 3); }
  _box(x, z, hx, hz, h) { this.col.add({ x, z, box: { x, z, hx, hz, h } }, Math.hypot(hx, hz) + 3); }

  _sprite(tex, w, h) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(w, h, 1);
    return s;
  }

  _panel(x, y, z, h, w, ht, tex, both = false) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, ht), new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 }));
    m.position.set(x, y, z);
    m.rotation.y = h;
    this.scene.add(m);
    if (both) this._panel(x - Math.sin(h) * 0.12, y, z - Math.cos(h) * 0.12, h + Math.PI, w, ht, tex);
    return m;
  }

  _landmarks() {
    const s = this.solid, gy = (x, z) => this.height(x, z);
    for (const p of W.pads) this._slab(p.pts, 0.05, '#8f9193', '#a9aaa8');
    const local = (p, dx, dz) => [p.x + Math.cos(p.a) * dx + Math.sin(p.a) * dz, p.z - Math.sin(p.a) * dx + Math.cos(p.a) * dz];
    for (const p of W.places) {
      if (p.type !== 'garage') continue;
      // `a` faces the road; the forecourt lies between the building and the road.
      const a = Math.atan2(p.rx - p.x, p.rz - p.z), q = { x: p.x, z: p.z, a }, y = W.base(p.x, p.z);
      const at = (dx, dz) => s.at(...((v) => [v[0], y, v[1]])(local(q, dx, dz)), a);
      const hall = p.kind === 'dealer' ? ['#f4f1e8', '#7fa9b8', 26] : p.kind === 'hq' ? ['#ff4b2b', '#fff4e0', 30] : ['#2c3a48', '#ffc83d', 22];
      const b = at(0, -22);
      b.box(0, -2, 0, hall[2], 9, 13, p.kind === 'hq' ? '#fff4e0' : hall[0], { top: '#5a6066' });
      b.box(0, 6.2, 6.6, hall[2] + 0.6, 1.9, 0.5, hall[0]);
      const doors = p.kind === 'dealer' ? 4 : 3;
      for (let i = 0; i < doors; i++) b.box((i - (doors - 1) / 2) * (hall[2] / doors), 0, 6.55, (hall[2] / doors) * 0.8, 4.6, 0.12, p.kind === 'dealer' ? '#9cc7d6' : '#39424b');
      const [bx, bz] = local(q, 0, -22);
      this._box(bx, bz, hall[2] / 2 + 0.3, 6.8, a);
      const [sx, sz] = local(q, 0, -22 + 6.95);
      this._panel(sx, y + 7.15, sz, a, hall[2] * 0.72, 1.7, labelTexture('g-' + p.id, p.name.toUpperCase(), hall[0], p.kind === 'dealer' ? '#ff4b2b' : p.kind === 'hq' ? '#fff4e0' : '#ffc83d', 1024, 96));
      if (p.kind === 'dealer') ['falco', 'vento', 'strada'].forEach((id, i) => {
        const [x, z] = local(q, (i - 1) * 8.5 + (i === 1 ? 0 : 0), i === 1 ? -11.5 : -8);
        const m = new THREE.Mesh(bakedCar(CAR[id], CAR[id].color, { wheels: true, tails: true }), bakedMaterial());
        m.position.set(x, y + 0.36, z);
        m.rotation.y = a + 0.5;
        m.castShadow = true;
        this.scene.add(m);
        s.at(x, y, z).cyl(0, 0, 0, 3.1, 3, 0.36, 20, '#f4f1e8');
        this._circle(x, z, 2.6);
      });
      if (p.kind === 'tuning') { at(-12, -10).box(0, 0, 0, 2.4, 2.4, 5.8, '#d8372a'); const [cx, cz] = local(q, -12, -10); this._box(cx, cz, 1.2, 2.9, a); for (let i = 0; i < 4; i++) at(10 + (i % 2) * 0.8, -12 + (i >> 1) * 0.9).cyl(0, 0, 0, 0.36, 0.36, 1.1, 10, '#1f2124'); }
    }

    // The festival ground behind the HQ.
    const hq = W.HQ, a = Math.atan2(hq.rx - hq.x, hq.rz - hq.z), q = { x: hq.x, z: hq.z, a };
    const cols = ['#ff4b2b', '#ffc83d', '#19c2b0', '#fff4e0', '#3a56c5'];
    [[-34, -20], [-40, -36], [34, -22], [42, -38], [-28, -48], [26, -52]].forEach(([dx, dz], i) => {
      const [x, z] = local(q, dx, dz), y = gy(x, z);
      if (W.index.near(x, z).edge < 12 || W.waterAt(x, z, wet).edge < 12) return;
      s.at(x, y, z, a + i).cyl(0, -1, 0, 5.4, 5.2, 3.6, 10, i % 2 ? '#fff4e0' : cols[i % 5], { cap: false }).cyl(0, 2.6, 0, 6.2, 0.2, 3.2, 10, cols[(i + 1) % 5]);
      s.cyl(0, 5.6, 0, 0.06, 0.05, 2.2, 4, '#d9dde0').quad([0, 7.8, 0], [0, 7, 0], [1.3, 7.2, 0], [1.3, 7.7, 0], cols[(i + 2) % 5]).quad([1.3, 7.7, 0], [1.3, 7.2, 0], [0, 7, 0], [0, 7.8, 0], cols[(i + 2) % 5]);
      this._circle(x, z, 5.4);
    });
    const [wx, wz] = local(q, -4, -62), wy = gy(wx, wz);
    if (W.index.near(wx, wz).edge > 14 && W.waterAt(wx, wz, wet).edge > 14) {
      const rim = new Builder(), RR = 19;
      for (let i = 0; i < 16; i++) {
        const t0 = (i / 16) * 6.28319, t1 = ((i + 1) / 16) * 6.28319, P = (t, zz, r = RR) => [Math.cos(t) * r, Math.sin(t) * r, zz];
        for (const zz of [-1.1, 1.1]) { rim.beam(P(t0, zz), P(t1, zz), 0.35, '#f4f1e8'); rim.beam([0, 0, zz], P(t0, zz), 0.16, '#d9dde0'); }
        rim.beam(P(t0, -1.1), P(t0, 1.1), 0.2, '#d9dde0');
        const c = P(t0, 0); rim.blob(c[0], c[1] - 0.6, 0, 1.15, 1.25, 1.15, cols[i % 5], { jag: 0, detail: 1 });
      }
      const w = new THREE.Mesh(rim.geometry(), vertexMat());
      w.position.set(wx, wy + 22, wz);
      w.rotation.order = 'YXZ';
      w.rotation.y = a;
      w.castShadow = true;
      this.scene.add(w);
      this.spin.push([w, 0.12]);
      const leg = s.at(wx, wy, wz, a);
      for (const zz of [-2.2, 2.2]) for (const xx of [-9, 9]) leg.beam([xx, -1, zz], [0, 22, zz * 0.8], 0.55, '#ff4b2b');
      this._circle(wx, wz, 6);
    }

    // Wind turbines, a lighthouse on each side of the island and roadside billboards.
    for (const [x0, z0] of [[-1560, 1420], [-1700, 1560], [-420, -930], [-620, -1230], [420, 1120], [560, 1010], [1900, 1700], [2280, 2060]]) {
      let x = x0, z = z0;
      for (let k = 0; k < 20 && (W.index.near(x, z).edge < 30 || W.waterAt(x, z, wet).edge < 20); k++) { x += 14; z += 9; }
      const y = gy(x, z), bl = new Builder();
      s.at(x, y, z).cyl(0, -3, 0, 1.5, 0.7, 45, 10, '#eef0ee');
      s.box(0, 41.3, 0.6, 1.7, 1.7, 4.2, '#e2e5e4');
      for (let i = 0; i < 3; i++) { const t = (i / 3) * 6.28319, c = Math.cos(t), n = Math.sin(t); bl.tri([-n * 0.9, c * 0.9, 0], [n * 0.7, -c * 0.7, 0], [c * 19, n * 19, 0.2], '#f4f6f5').tri([n * 0.7, -c * 0.7, 0], [-n * 0.9, c * 0.9, 0], [c * 19, n * 19, 0.2], '#f4f6f5'); }
      bl.blob(0, 0, 0, 1, 1, 1, '#e2e5e4', { jag: 0 });
      const m = new THREE.Mesh(bl.geometry(), vertexMat());
      m.position.set(x, y + 42.2, z + 3.2);
      m.castShadow = true;
      this.scene.add(m);
      this.spin.push([m, 0.9 + ((x * 7) % 5) * 0.06]);
      this._circle(x, z, 1.6);
    }
    // Start out at sea and walk inland to the shore.
    for (const [x0, z0, dx, dz] of [[-3150, 330, 1, 0], [-1520, -2800, 0, 1], [420, -1980, -1, 0.05], [2950, 2300, -1, 0], [-1650, 2500, 0, -1]]) {
      let x = x0, z = z0;
      for (let k = 0; k < 400 && W.inland(x, z) < 42; k++) { x += dx * 5; z += dz * 5; }
      const y = gy(x, z), b = s.at(x, y, z);
      for (let i = 0; i < 6; i++) b.cyl(0, i * 4 - 1, 0, 3.4 - i * 0.3, 3.1 - i * 0.3, 4, 14, i % 2 ? '#f4f1e8' : '#d8372a', { cap: false });
      b.cyl(0, 23, 0, 2.6, 2.6, 0.4, 14, '#39424b').cyl(0, 23.4, 0, 1.2, 1.2, 2.2, 10, '#ffe9a8').cyl(0, 25.6, 0, 1.9, 0, 1.6, 14, '#d8372a');
      this._circle(x, z, 3.4);
    }
    const R = rng(7);
    for (const r of W.roads) {
      if (r.kind !== 'highway' && r.kind !== 'coast') continue;
      for (let i = 40; i < r.path.n - 20; i += R.int(70, 130)) {
        const p = r.path, side = R() < 0.5 ? 1 : -1, lat = side * (p.hw + 11), x = p.X[i] + p.TZ[i] * lat, z = p.Z[i] - p.TX[i] * lat;
        if (W.index.near(x, z).edge < 9 || Math.abs(p.K[i]) > 0.003 || W.waterAt(x, z, wet).edge < 14 || inCity(x, z, 14) || W.clearings.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 14)) continue;
        const y = gy(x, z), h = Math.atan2(p.TX[i], p.TZ[i]) + (side > 0 ? 0 : Math.PI) + Math.PI + (side > 0 ? 0.6 : Math.PI + -0.6) * 1;
        this._panel(x, y + 6.3, z, h, 13, 3.25, brandTexture(R.int(0, 7)), true);
        s.at(x - Math.sin(h) * 0.06, y, z - Math.cos(h) * 0.06, h).box(0, 4.55, 0, 13.3, 3.5, 0.09, '#2f353b');
        for (const o of [-4, 4]) s.box(o, -2, 0, 0.35, 6.6, 0.35, '#4a5058');
        this._circle(x, z, 0.5);
      }
    }
  }

  _places() {
    this.marks = [];
    const beam = beamTexture();
    for (const p of W.places) {
      const col = MARK[p.type], road = W.ROAD[p.road].path;
      p.y = this.height(p.x, p.z);
      if (['race', 'stage', 'champ', 'garage'].includes(p.type)) {
        const g = new THREE.Group(), r = p.r;
        const mat = new THREE.MeshBasicMaterial({ color: col, map: beam, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 5, 36, 1, true).translate(0, 2.5, 0), mat);
        const uv = cyl.geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
        const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.55, r, 44).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -20 }));
        ring.position.y = 0.16;
        const pin = this._sprite(pinTexture(p.type, col), 4.6, 5.75);
        pin.position.y = 8.6;
        g.add(cyl, ring, pin);
        g.position.set(p.x, p.y, p.z);
        this.scene.add(g);
        this.marks.push({ g, p, pin, cyl });
      } else {
        const post = (s, lat, tag) => {
          const q = road.point(s, lat, {}), y = W.base(q.x, q.z), h = q.h;
          if (W.index.near(q.x, q.z).edge < 1) return; // another road runs here
          this.solid.at(q.x, y, q.z, h).box(0, -1, 0, 0.28, 4.6, 0.28, '#e8ebec');
          this.solid.box(0, 0, 0, 0.8, 0.9, 0.8, col);
          if (tag) this._panel(q.x, y + 4.3, q.z, h + Math.PI, 2.6, 1.5, labelTexture(`${p.type}-${tag}`, tag, col, '#ffffff', 256, 148), true);
          this._circle(q.x, q.z, 0.35);
        };
        const e = road.hw + 1.6, tag = p.type === 'trap' ? 'SPEED' : p.type === 'drift' ? 'DRIFT' : 'AVG';
        const line = (s) => {
          const q = road.at(s, {}), m = new THREE.Mesh(new THREE.PlaneGeometry(road.width - 0.4, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -24, depthWrite: false }));
          m.position.set(q.x, W.base(q.x, q.z) + 0.1, q.z);
          const b = W.base, gy = (b(q.x + q.tx, q.z + q.tz) - b(q.x - q.tx, q.z - q.tz)) / 2;
          m.rotation.order = 'YXZ';
          m.rotation.set(-Math.atan(gy), q.h, 0);
          this.scene.add(m);
        };
        for (const s of p.type === 'trap' ? [p.s] : [p.s, p.s + p.len]) { post(s, e, tag); post(s, -e, tag); line(s); }
      }
    }
    // Bonus boards.
    this.boards = W.boards.map((b, i) => {
      const y = this.height(b.x, b.z), g = new THREE.Group();
      const f = new Builder();
      f.box(0, 0.55, 0, 3.5, 2.4, 0.12, '#ffc83d').box(-1.3, -0.4, 0, 0.14, 1, 0.14, '#7b5a3b').box(1.3, -0.4, 0, 0.14, 1, 0.14, '#7b5a3b');
      const m = new THREE.Mesh(f.geometry(), vertexMat());
      m.castShadow = true;
      const t = new THREE.MeshBasicMaterial({ map: labelTexture('bonus', '+60 XP', '#17191f', '#ffc83d', 256, 176) });
      const p1 = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 2.2), t), p2 = p1.clone();
      p1.position.set(0, 1.75, 0.07); p2.position.set(0, 1.75, -0.07); p2.rotation.y = Math.PI;
      g.add(m, p1, p2);
      g.position.set(b.x, y, b.z);
      g.rotation.y = b.h;
      this.scene.add(g);
      return { ...b, y, g, i };
    });
  }

  _nature() {
    const R = rng(31), sc = (this.scatter = new Scatter(384)), t = this.terrain, dens = this.engine.q.density;
    const clear = (x, z, m) => !W.clearings.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < (c.r + m) ** 2);
    const add = (kind, x, z, s, h = R.range(0, 6.28), lift = -0.15) => {
      const item = sc.add(kind, x, this.height(x, z) + lift, z, h, s, R.range(0.84, 1.12));
      if (SOLID[kind]) this._circle(x, z, SOLID[kind] * s, SOFT[kind] ? { soft: SOFT[kind], item } : null);
      return item;
    };
    // Houses along the lanes.
    for (const r of W.roads) {
      if (r.kind !== 'lane' && r.kind !== 'coast') continue;
      const p = r.path;
      for (let i = 14; i < p.n - 14; i += 7) for (const side of [1, -1]) {
        const cl = fbm(p.X[i] / 330 + 21, p.Z[i] / 330, 2);
        if (cl < 0.12 || R() < 0.45) continue;
        const lat = side * (p.hw + R.range(13, 22)), x = p.X[i] + p.TZ[i] * lat, z = p.Z[i] - p.TX[i] * lat, reg = W.regionAt(x, z);
        if (W.index.near(x, z).edge < 11 || !clear(x, z, 10) || t.slope(x, z) > 0.22 || inCity(x, z, 14) || W.inland(x, z) < 60 || W.waterAt(x, z, wet).edge < 15) continue;
        const kind = reg === 'desert' ? 'adobe' : reg === 'alpine' ? 'chalet' : reg === 'forest' ? 'cabin' : R() < 0.16 ? 'barn' : R.pick(['houseA', 'houseB', 'houseC']);
        const h = Math.atan2(p.X[i] - x, p.Z[i] - z), [hx, hz] = BOXES[kind];
        if (this.homes?.some((q) => Math.hypot(q[0] - x, q[1] - z) < 20)) continue;
        (this.homes ||= []).push([x, z]);
        sc.add(kind, x, Math.min(this.height(x, z), this.height(x + 4, z), this.height(x, z + 4), this.height(x - 4, z)) - 0.1, z, h, 1, WASH[kind] ? R.pick(WASH[kind]) : R.range(0.92, 1.06));
        this._box(x, z, hx, hz, h);
      }
    }
    const homes = this.homes || [];
    // Wild growth.
    const step = 18;
    for (let x = -W.HALF; x < W.HALF; x += step) for (let z = -W.HALF; z < W.HALF; z += step) {
      const px = x + R.range(0, step), pz = z + R.range(0, step), roll = R(), kindRoll = R(), size = R.range(0.75, 1.5);
      if (W.inland(px, pz) < 45 || W.waterAt(px, pz, wet).edge < 3.5) continue;
      const d = t.roadDist(px, pz);
      if (d < 6.5) continue;
      if (inCity(px, pz, 8)) {
        // Green spaces, riverbanks and courtyards.
        const l = W.lotAt(px, pz), at = this.col.at(px, pz);
        if (l?.green && W.parkPaved(px, pz, 1.5)) continue;
        if (roll < (l && !l.green ? 0.3 : 0.5) && !at?.some((c) => c.box && Math.hypot(c.x - px, c.z - pz) < Math.hypot(c.box.hx, c.box.hz) + 2.5)) add(kindRoll < 0.75 ? 'leafy' : 'poplar', px, pz, size * 0.85);
        continue;
      }
      const reg = W.regionAt(px, pz), L = LOOK[reg], clump = fbm(px / 130 + 7, pz / 130, 2);
      const k = reg === 'forest' ? 1.0 : L.dens * 1.25;
      if (roll > k * dens * (0.55 + clump * 1.5) * (d < 70 ? 1.5 : 0.62)) continue;
      const kind = pickProp(L.props, kindRoll);
      if (t.slope(px, pz) > 0.7 || !clear(px, pz, 3) || homes.some((q) => Math.abs(q[0] - px) < 11 && Math.abs(q[1] - pz) < 11)) continue;
      add(kind, px, pz, size);
    }
    // City trees and lamps, park trees, marker posts on fast roads.
    for (const r of W.roads) {
      if (r.kind !== 'street') continue;
      const p = r.path;
      for (let i = 4; i < p.n - 4; i += 5) for (const side of [1, -1]) {
        const lat = side * (p.hw + 1.7), x = p.X[i] + p.TZ[i] * lat, z = p.Z[i] - p.TX[i] * lat;
        if (W.index.near(x, z).edge < 1.4 || r.onBridge[i]) continue;
        if ((i / 5) % 3 < 1) add('lamp', x, z, 1, Math.atan2(p.X[i] - x, p.Z[i] - z), 0); else if (R() < 0.5) add(R() < 0.5 ? 'poplar' : 'leafy', x, z, R.range(0.6, 0.8));
      }
    }
    // Marker posts: cheap, and they make speed easy to read.
    for (const r of W.roads) {
      if (r.kind === 'street' || r.kind === 'dirt') continue;
      const p = r.path, gap = r.kind === 'lane' ? 7 : 8;
      for (let i = 3; i < p.n - 3; i += gap) for (const side of [1, -1]) {
        const lat = side * (p.hw + 0.9), x = p.X[i] + p.TZ[i] * lat, z = p.Z[i] - p.TX[i] * lat;
        if (W.index.near(x, z).edge < 0.6 || r.onBridge[i] || !clear(x, z, 0)) continue;
        add('post', x, z, 1, Math.atan2(p.TX[i], p.TZ[i]), 0);
      }
    }
    this.scene.add(sc.build());
  }

  // --- physics side ----------------------------------------------------------------------------

  /** @param under true for something below a bridge rather than on it */
  height(x, z, near = W.index.near(x, z, this.near), under = false) {
    const bridge = near.road?.onBridge[near.i];
    if (near.road && near.edge <= (bridge ? 0.4 : 0) && !under) return near.road.path.surfaceY(near.i, near.s / near.road.path.ds - near.i, near.lat) + near.road.lift;
    if (inCity(x, z, 4) && W.lotAt(x, z)) return W.base(x, z) + 0.14;
    if (!under && W.padAt(x, z)) return W.base(x, z) + 0.05;
    let t = this.terrain.sample(x, z);
    const w = W.waterAt(x, z, this.wet);
    if (w.edge < 0 && !w.lake) t = Math.max(t, w.level - 0.42); // rivers are shallow enough to drive through
    if (near.road && near.edge < VERGE && !bridge) return Math.max(t, W.base(x, z) - 0.9 * smoothstep(0, VERGE, near.edge));
    return t;
  }

  /** Height of the drawn surface under a wheel. */
  wheelY(x, z, car) {
    const n = W.index.near(x, z, (this.wheelNear ||= {}));
    return this.height(x, z, n, !!n.road?.onBridge[n.i] && n.edge < 1 && car.y < W.base(x, z) - 1.5);
  }

  ground(x, z, car, out) {
    const n = W.index.near(x, z, (car.road ||= {})), bridge = n.road?.onBridge[n.i];
    const under = !!bridge && n.edge < 1 && car.y < W.base(x, z) - 1.5;
    out.y = this.height(x, z, n, under);
    const e = 1.6, t = this.terrain, b = W.base, onRoad = n.road && n.edge < 0.2 && !under, lot = !onRoad && inCity(x, z, 4) ? W.lotAt(x, z) : null, pad = !onRoad && !lot && W.padAt(x, z);
    if ((n.road && n.edge < (bridge ? 0.4 : 2) && !under) || lot || pad) {
      out.type = pad ? 'asphalt' : lot ? (lot.green ? 'grass' : 'asphalt') : n.edge > 0.2 && !bridge ? this._off(x, z) : n.road.surface;
      out.gx = (b(x + e, z) - b(x - e, z)) / (2 * e);
      out.gz = (b(x, z + e) - b(x, z - e)) / (2 * e);
    } else {
      const w = this.wet;
      if (w.edge < 6 && out.y < w.level - 0.12) {
        out.type = 'water'; out.gx = out.gz = 0;
        return out;
      }
      out.type = this._off(x, z);
      out.gx = (t.sample(x + e, z) - t.sample(x - e, z)) / (2 * e);
      out.gz = (t.sample(x, z + e) - t.sample(x, z - e)) / (2 * e);
    }
    return out;
  }

  /** Is the car in water too deep to drive out of? */
  drowned(car) {
    if (car.y < -1.1) return true;
    const w = W.waterAt(car.x, car.z, this.wet);
    return w.lake && w.edge < 0 && car.y < w.level - 1.2;
  }

  _off(x, z) {
    let best = 0, r0 = 'meadow';
    W.blendRegions(x, z, (r, w) => { if (w > best) { best = w; r0 = r; } });
    if (r0 === 'coast' && this.terrain.sample(x, z) > 12) return 'grass';
    return OFF[r0];
  }

  walls(car) {
    const list = this.col.at(car.x, car.z);
    if (!list) return;
    for (const c of list) {
      if (c.gone || (c.deck !== undefined && car.y < c.deck - 1.4)) continue;
      if (Math.abs(c.x - car.x) > 60 || Math.abs(c.z - car.z) > 60) continue;
      const h = c.box ? hitBox(car, c.box) : hitCircle(car, c.x, c.z, c.r);
      if (!h) continue;
      if (c.soft && car.speed > 4) {
        c.gone = true;
        this.scatter.hide(c.item);
        this.smashed.push({ x: c.x, y: car.y, z: c.z, colors: c.soft });
        car.vx *= 0.94; car.vz *= 0.94;
        continue;
      }
      const v = bounceOff(car, h.nx, h.nz, h.depth, { restitution: 0.2, friction: c.box ? 0.08 : 0.18, turn: c.box ? 1 : 0, at: h.at });
      if (v > 1.5) car.event('wall', Math.min(1, v / 16));
    }
  }

  update(dt, t, cam) {
    const q = this.engine.q;
    this.sky.update(t);
    this.terrain.update(cam.x, cam.z);
    this.scatter.update(cam.x, cam.z, q.veg);
    const far = q.far * 0.62;
    for (const m of this.pieces) { const c = m.geometry.boundingSphere.center; m.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < far; }
    for (const m of this.marks) {
      const d = Math.hypot(m.p.x - cam.x, m.p.z - cam.z);
      m.g.visible = d < 750;
      if (!m.g.visible) continue;
      m.pin.position.y = 8.6 + Math.sin(t * 2 + m.p.x) * 0.35;
      m.pin.scale.set(4.6, 5.75, 1).multiplyScalar(clamp(d / 130, 1, 2.6));
      m.cyl.material.opacity = 0.42 + 0.2 * Math.sin(t * 3 + m.p.z);
    }
    for (const b of this.boards) b.g.visible = !b.gone && Math.abs(b.x - cam.x) + Math.abs(b.z - cam.z) < 700;
    for (const [m, w] of this.spin) m.rotation.z += w * dt;
    this.water.userData.uT.value = t;
    this.sea.position.x = cam.x; this.sea.position.z = cam.z;
  }
}

/** Map-pin icons, shared by the 3D markers and the map screen. */
export function drawIcon(g, type, x, y, r, col, ink = '#17191f') {
  g.save();
  g.translate(x, y);
  g.fillStyle = col;
  g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = r * 0.17; g.lineCap = g.lineJoin = 'round';
  const s = r * 0.55;
  g.beginPath();
  if (type === 'race') { for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) g.rect(-s * 0.7 + i * s * 0.6, -s * 0.85 + j * s * 0.6, s * 0.6, s * 0.6); g.rect(-s * 0.95, -s * 0.95, s * 0.2, s * 2); g.fill(); } else if (type === 'stage') { g.moveTo(-s, s * 0.8); g.quadraticCurveTo(-s * 0.2, s * 0.9, 0, 0); g.quadraticCurveTo(s * 0.2, -s * 0.9, s, -s * 0.8); g.stroke(); g.beginPath(); g.arc(-s, s * 0.8, r * 0.17, 0, 7); g.arc(s, -s * 0.8, r * 0.17, 0, 7); g.fill(); } else if (type === 'champ') { g.moveTo(-s * 0.7, -s); g.lineTo(s * 0.7, -s); g.quadraticCurveTo(s * 0.7, s * 0.3, 0, s * 0.35); g.quadraticCurveTo(-s * 0.7, s * 0.3, -s * 0.7, -s); g.fill(); g.fillRect(-s * 0.13, s * 0.2, s * 0.26, s * 0.6); g.fillRect(-s * 0.55, s * 0.75, s * 1.1, s * 0.28); } else if (type === 'garage') { g.moveTo(-s, -s * 0.1); g.lineTo(0, -s); g.lineTo(s, -s * 0.1); g.lineTo(s, s * 0.9); g.lineTo(-s, s * 0.9); g.fill(); g.fillStyle = col; g.fillRect(-s * 0.6, s * 0.05, s * 1.2, s * 0.22); g.fillRect(-s * 0.6, s * 0.42, s * 1.2, s * 0.22); } else if (type === 'drift') { for (const o of [-0.45, 0.35]) { g.moveTo(-s, s * (o + 0.6)); g.bezierCurveTo(-s * 0.3, s * (o + 0.6), s * 0.1, s * (o - 0.7), s, s * (o - 0.5)); } g.stroke(); } else { g.arc(0, s * 0.3, s, Math.PI, 0); g.moveTo(0, s * 0.3); g.lineTo(s * 0.55, -s * 0.35); g.stroke(); }
  g.restore();
}
const pins = new Map();
function pinTexture(type, col) {
  if (pins.has(type)) return pins.get(type);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#17191f';
  g.beginPath(); g.arc(64, 62, 60, 0, 7); g.fill();
  g.beginPath(); g.moveTo(34, 108); g.lineTo(94, 108); g.lineTo(64, 156); g.fill();
  drawIcon(g, type, 64, 62, 52, col);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  pins.set(type, t);
  return t;
}
