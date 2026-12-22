// The open world: builds the island scene and answers what the ground is like anywhere on it.
import * as THREE from 'three';
import * as W from './worlddef.js';
import { Terrain, ribbon, roadCols } from './terrain.js';
import { Sky } from './sky.js';
import { Scatter, Buildings, fillQuad, vertexMat, SOLID, SOFT, BOXES } from './scenery.js';
import { Builder, rgb } from './geo.js';
import { LOOK, regionDetail, regionColor, pickProp, roadMaterial, sea } from './trackscene.js';
import { VERGE } from './trackenv.js';
import { hitCircle, hitBox, bounceOff } from './crash.js';
import { brandTexture, labelTexture, beamTexture } from './textures.js';
import { blocks, inset, inQuad, downtown } from './citydef.js';
import { rng, fbm, lerp, smoothstep, clamp } from './util.js';
import { bakedCar, bakedMaterial } from './carmodel.js';
import { CAR } from './data.js';

const OFF = { city: 'asphalt', meadow: 'grass', forest: 'grass', desert: 'sand', alpine: 'snow', coast: 'sand' };
const inCity = (x, z, m = 0) => W.cityDist(x, z) < m;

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
    this.smashed = [];
  }

  /** Builds in steps so the loading bar can move. */
  *build() {
    yield ['Raising the island', 0.05];
    this.sky = new Sky(this.scene, 'world', this.engine);
    this._terrain();
    yield ['Colouring the ground', 0.3];
    this.scene.add(this.terrain.build());
    this.sea = sea(24000, 0);
    this.scene.add(this.sea);
    yield ['Laying 70 km of road', 0.5];
    this._roads();
    yield ['Building Port Solano', 0.62];
    this.solid = new Builder();
    this._city();
    yield ['Opening the festival', 0.7];
    this._landmarks();
    this._places();
    yield ['Planting trees', 0.8];
    this._nature();
    yield ['Final checks', 0.96];
    const m = new THREE.Mesh(this.solid.geometry(), vertexMat());
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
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
          const c0 = inCity(x, z, 60) ? 0 : 1;
          h *= c0;
        }
        // The beach runs into the sea.
        return e < 90 ? lerp(-13 - b, h, smoothstep(-90, 90, e)) : h;
      },
      keep: (x, z, d, top) => top > -9,
      color: (x, z, y, ny, d, out) => {
        if (y < 3.2 && W.inland(x, z) < 130) { const s = rgb(y < 0.4 ? '#cdb987' : '#ecdba9'); out[0] = s[0]; out[1] = s[1]; out[2] = s[2]; return; }
        let r0 = 0, g0 = 0, b0 = 0, s = 0;
        W.blendRegions(x, z, (r, w) => { regionColor(r === 'coast' && y > 14 ? 'meadow' : r, x, z, y, ny, d, c); r0 += c[0] * w; g0 += c[1] * w; b0 += c[2] * w; s += w; });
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
      mats[r.kind] ||= roadMaterial(r.kind, order[r.kind]);
      const p = r.path, end = p.closed ? p.n : p.n - 1;
      for (let a = 0; a < end; a += 48) {
        const m = new THREE.Mesh(ribbon(p, roadCols(p.hw, VERGE), { from: a, to: Math.min(end, a + 48), lift: 0.02 + order[r.kind] * 0.012, color: verge }), mats[r.kind]);
        m.receiveShadow = true;
        m.matrixAutoUpdate = false;
        this.scene.add(m);
        this.pieces.push(m);
      }
    }
  }

  /** A flat slab with a kerb, for a four-sided piece of ground. */
  _slab(q, y, h, top, side) {
    const b = this.solid.at(0, 0, 0), P = (k, yy) => [q[k][0], yy, q[k][1]];
    b.quad(P(3, y + h), P(2, y + h), P(1, y + h), P(0, y + h), top);
    for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; b.quad(P(n, y - 1), P(k, y - 1), P(k, y + h), P(n, y + h), side); }
  }

  _city() {
    const R = rng(99), bl = new Buildings();
    this.parks = [];
    for (const c of blocks) {
      const y = W.base(c.x, c.z) - 0.02;
      this._slab(c.lot, y, 0.16, c.park ? '#7fa04a' : '#b9b7b0', '#b9b7b0');
      if (c.park) {
        this.parks.push(c);
        const q = c.lot, strip = (a, b, d, e) => this._slab([a, b, d, e], y + 0.1, 0.08, '#d9cfb4', '#d9cfb4');
        strip(inQuad(q, 0, 0.47), inQuad(q, 1, 0.47), inQuad(q, 1, 0.53), inQuad(q, 0, 0.53));
        strip(inQuad(q, 0.47, 0), inQuad(q, 0.53, 0), inQuad(q, 0.53, 1), inQuad(q, 0.47, 1));
        this.solid.at(0, 0, 0).cyl(c.x, y + 0.1, c.z, 9, 9, 0.8, 18, '#cfc9ba', { capColor: '#57a5bf' });
        this.solid.cyl(c.x, y + 0.8, c.z, 1.4, 0.6, 3.2, 8, '#d9d3c4');
        this._circle(c.x, c.z, 9);
        continue;
      }
      // Towers gather round one point downtown and fall away unevenly from it.
      const d = Math.hypot(c.x - downtown[0], c.z - downtown[1]) / 400 + 0.22 * fbm(c.x / 210, c.z / 210 + 5, 2), hi = lerp(74, 13, clamp(d, 0, 1) ** 0.8);
      fillQuad(bl, R, inset(c.lot, c.open.map((o) => (o ? 4.5 : 1))), y + 0.14, hi * 0.4, hi, c.edge ? 0.24 : 0.1, (x, z, r) => this.parks.push({ x, z, yard: r }));
    }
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
    const local = (p, dx, dz) => [p.x + Math.cos(p.a) * dx + Math.sin(p.a) * dz, p.z - Math.sin(p.a) * dx + Math.cos(p.a) * dz];
    for (const p of W.places) {
      if (p.type !== 'garage') continue;
      // `a` faces the road; the forecourt lies between the building and the road.
      const a = Math.atan2(p.rx - p.x, p.rz - p.z), q = { x: p.x, z: p.z, a }, y = W.base(p.x, p.z);
      const pad = p.kind === 'hq' ? 46 : 30;
      s.at(p.x, y, p.z, a).box(0, -2.5, -3, pad, 2.56, 30, '#a9aaa8', { top: '#8f9193' });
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
      if (W.index.near(x, z).edge < 12) return;
      s.at(x, y, z, a + i).cyl(0, -1, 0, 5.4, 5.2, 3.6, 10, i % 2 ? '#fff4e0' : cols[i % 5], { cap: false }).cyl(0, 2.6, 0, 6.2, 0.2, 3.2, 10, cols[(i + 1) % 5]);
      s.cyl(0, 5.6, 0, 0.06, 0.05, 2.2, 4, '#d9dde0').quad([0, 7.8, 0], [0, 7, 0], [1.3, 7.2, 0], [1.3, 7.7, 0], cols[(i + 2) % 5]).quad([1.3, 7.7, 0], [1.3, 7.2, 0], [0, 7, 0], [0, 7.8, 0], cols[(i + 2) % 5]);
      this._circle(x, z, 5.4);
    });
    const [wx, wz] = local(q, -4, -62), wy = gy(wx, wz);
    if (W.index.near(wx, wz).edge > 14) {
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
    for (const [x0, z0] of [[-760, 720], [-900, 560], [-430, -900], [-620, -1040], [560, 1130], [720, 1010]]) {
      let x = x0, z = z0;
      for (let k = 0; k < 20 && W.index.near(x, z).edge < 30; k++) { x += 14; z += 9; }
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
    for (const ang of [0.35, 2.35]) {
      const r = W.shore(ang) - 70, x = Math.cos(ang) * r, z = Math.sin(ang) * r, y = gy(x, z), b = s.at(x, y, z);
      for (let i = 0; i < 6; i++) b.cyl(0, i * 4 - 1, 0, 3.4 - i * 0.3, 3.1 - i * 0.3, 4, 14, i % 2 ? '#f4f1e8' : '#d8372a', { cap: false });
      b.cyl(0, 23, 0, 2.6, 2.6, 0.4, 14, '#39424b').cyl(0, 23.4, 0, 1.2, 1.2, 2.2, 10, '#ffe9a8').cyl(0, 25.6, 0, 1.9, 0, 1.6, 14, '#d8372a');
      this._circle(x, z, 3.4);
    }
    const R = rng(7);
    for (const r of W.roads) {
      if (r.kind !== 'highway' && r.kind !== 'coast') continue;
      for (let i = 40; i < r.path.n - 20; i += R.int(70, 130)) {
        const p = r.path, side = R() < 0.5 ? 1 : -1, lat = side * (p.hw + 11), x = p.X[i] + p.TZ[i] * lat, z = p.Z[i] - p.TX[i] * lat;
        if (W.index.near(x, z).edge < 9 || Math.abs(p.K[i]) > 0.003 || W.clearings.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 14)) continue;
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
        if (p.type !== 'garage') {
          // A paved lay-by joins the ring to the road.
          this.solid.at(p.x, W.base(p.x, p.z), p.z, p.h).box(0, -2, 0, 17, 2.03, 20, '#8f9193');
        }
      } else {
        const post = (s, lat, tag) => {
          const q = road.point(s, lat, {}), y = W.base(q.x, q.z), h = q.h;
          this.solid.at(q.x, y, q.z, h).box(0, -1, 0, 0.28, 5.4, 0.28, '#e8ebec');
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
        if (W.index.near(x, z).edge < 11 || !clear(x, z, 10) || t.slope(x, z) > 0.22 || inCity(x, z, 30) || W.inland(x, z) < 90) continue;
        const kind = reg === 'desert' ? 'adobe' : reg === 'alpine' ? 'chalet' : reg === 'forest' ? 'chalet' : R() < 0.16 ? 'barn' : R.pick(['houseA', 'houseB', 'houseC']);
        const h = Math.atan2(p.X[i] - x, p.Z[i] - z), [hx, hz] = BOXES[kind];
        if (this.homes?.some((q) => Math.hypot(q[0] - x, q[1] - z) < 20)) continue;
        (this.homes ||= []).push([x, z]);
        sc.add(kind, x, Math.min(this.height(x, z), this.height(x + 4, z), this.height(x, z + 4), this.height(x - 4, z)) - 0.1, z, h, 1, R.range(0.92, 1.06));
        this._box(x, z, hx, hz, h);
      }
    }
    const homes = this.homes || [];
    // Wild growth.
    const step = 18;
    for (let x = -W.HALF; x < W.HALF; x += step) for (let z = -W.HALF; z < W.HALF; z += step) {
      const px = x + R.range(0, step), pz = z + R.range(0, step), roll = R(), kindRoll = R(), size = R.range(0.75, 1.5);
      if (W.inland(px, pz) < 70 || inCity(px, pz, 10)) continue;
      const d = t.roadDist(px, pz);
      if (d < 6.5) continue;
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
        if (W.index.near(x, z).edge < 1.4) continue;
        if ((i / 5) % 3 < 1) add('lamp', x, z, 1, Math.atan2(p.X[i] - x, p.Z[i] - z), 0); else if (R() < 0.5) add(R() < 0.5 ? 'poplar' : 'leafy', x, z, R.range(0.6, 0.8));
      }
    }
    // Marker posts: cheap, and they make speed easy to read.
    for (const r of W.roads) {
      if (r.kind === 'street' || r.kind === 'dirt') continue;
      const p = r.path, gap = r.kind === 'lane' ? 7 : 8;
      for (let i = 3; i < p.n - 3; i += gap) for (const side of [1, -1]) {
        const lat = side * (p.hw + 0.9), x = p.X[i] + p.TZ[i] * lat, z = p.Z[i] - p.TX[i] * lat;
        if (W.index.near(x, z).edge < 0.6 || !clear(x, z, 0)) continue;
        add('post', x, z, 1, Math.atan2(p.TX[i], p.TZ[i]), 0);
      }
    }
    for (const c of this.parks) for (let i = 0; i < (c.yard ? 4 : 24); i++) {
      const [x, z] = c.yard ? [c.x + R.range(-c.yard, c.yard), c.z + R.range(-c.yard, c.yard)] : inQuad(c.lot, R.range(0.06, 0.94), R.range(0.06, 0.94));
      if (c.yard || Math.hypot(x - c.x, z - c.z) > 13) add(R() < 0.8 ? 'leafy' : 'poplar', x, z, R.range(0.7, 1.2));
    }
    this.scene.add(sc.build());
  }

  // --- physics side ----------------------------------------------------------------------------

  height(x, z, near = W.index.near(x, z, this.near)) {
    if (near.road && near.edge <= 0) return W.base(x, z);
    if (inCity(x, z, -4)) return W.base(x, z) + 0.14;
    const t = this.terrain.sample(x, z);
    if (near.road && near.edge < VERGE) return Math.max(t, W.base(x, z) - 0.9 * smoothstep(0, VERGE, near.edge));
    return t;
  }

  ground(x, z, car, out) {
    const n = W.index.near(x, z, (car.road ||= {}));
    out.y = this.height(x, z, n);
    const e = 1.6;
    if (n.road && n.edge < 2) {
      out.type = n.edge > 0.2 ? this._off(x, z) : n.road.kind === 'dirt' ? 'dirt' : 'asphalt';
      const b = W.base;
      out.gx = (b(x + e, z) - b(x - e, z)) / (2 * e);
      out.gz = (b(x, z + e) - b(x, z - e)) / (2 * e);
    } else if (inCity(x, z, -4)) {
      out.type = 'asphalt'; out.gx = out.gz = 0;
    } else {
      out.type = this.clearing(x, z) ? 'asphalt' : this._off(x, z);
      const t = this.terrain;
      out.gx = (t.sample(x + e, z) - t.sample(x - e, z)) / (2 * e);
      out.gz = (t.sample(x, z + e) - t.sample(x, z - e)) / (2 * e);
    }
    return out;
  }

  clearing(x, z) {
    for (const p of W.places) if (p.r && Math.abs(p.x - x) < 16 && Math.abs(p.z - z) < 16 && Math.hypot(p.x - x, p.z - z) < (p.type === 'garage' ? 16 : 10)) return true;
    return false;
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
      if (c.gone) continue;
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
      const v = bounceOff(car, h.nx, h.nz, h.depth, { restitution: 0.2, friction: 0.25, turn: c.box ? 1 : 0.4 });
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
    if (this.sea.material.userData.uT) this.sea.material.userData.uT.value = t;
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
