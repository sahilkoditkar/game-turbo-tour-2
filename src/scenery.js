// Props that fill the island and the tracks: trees, rocks, houses, lamps and buildings.
import * as THREE from 'three';
import { Builder } from './geo.js';
import { facade, facadeGlow, FACADE_COUNT } from './textures.js';
import { rng } from './util.js';

const make = {
  pine: (b) => {
    b.cyl(0, 0, 0, 0.28, 0.18, 1.8, 5, '#5b4330', { cap: false });
    b.cyl(0, 1.3, 0, 2.1, 0.5, 3.0, 7, '#2f5f3a', { cap: false });
    b.cyl(0, 3.3, 0, 1.65, 0.35, 2.7, 7, '#38704a', { cap: false });
    b.cyl(0, 5.2, 0, 1.15, 0, 2.9, 7, '#447e50');
  },
  pineSnow: (b) => {
    b.cyl(0, 0, 0, 0.28, 0.18, 1.8, 5, '#54402f', { cap: false });
    b.cyl(0, 1.3, 0, 2.0, 0.5, 2.9, 7, '#3f6655', { cap: false });
    b.cyl(0, 3.2, 0, 1.6, 0.3, 2.7, 7, '#a9c2c4', { cap: false });
    b.cyl(0, 5.1, 0, 1.1, 0, 2.8, 7, '#eef4f6');
  },
  leafy: (b) => {
    b.cyl(0, 0, 0, 0.32, 0.2, 2.6, 6, '#6b4f36', { cap: false });
    b.blob(0, 4.2, 0, 2.2, 1.9, 2.1, '#6f9f3f', { seed: 1, jag: 0.16 });
    b.blob(1.2, 3.5, 0.6, 1.3, 1.1, 1.3, '#628f37', { seed: 2, jag: 0.16, detail: 0 });
    b.blob(-0.9, 5.2, -0.5, 1.4, 1.2, 1.3, '#83b04c', { seed: 3, jag: 0.16, detail: 0 });
  },
  autumn: (b) => {
    b.cyl(0, 0, 0, 0.3, 0.2, 2.8, 6, '#6b4f36', { cap: false });
    b.blob(0, 4.4, 0, 1.9, 2.1, 1.9, '#cf8a36', { seed: 4, jag: 0.17 });
    b.blob(0.8, 3.4, -0.8, 1.2, 1.0, 1.2, '#bf6d2c', { seed: 5, jag: 0.17, detail: 0 });
  },
  poplar: (b) => {
    b.cyl(0, 0, 0, 0.25, 0.18, 1.6, 5, '#6b4f36', { cap: false });
    b.blob(0, 5.2, 0, 1.0, 4.2, 1.0, '#5b8a3a', { seed: 6, jag: 0.12 });
  },
  palm: (b) => {
    let p = [0, 0, 0];
    for (let i = 1; i <= 5; i++) {
      const q = [0.05 * i * i, i * 1.25, 0];
      b.beam(p, q, 0.34 - i * 0.025, i % 2 ? '#8b7050' : '#7a6145');
      p = q;
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, s = Math.sin(a), c = Math.cos(a), w = 0.42;
      const m = [p[0] + s * 1.5, p[1] + 0.35, c * 1.5], e = [p[0] + s * 3.0, p[1] - 0.85, c * 3.0], g = i % 2 ? '#5f9440' : '#4e8238';
      const L = [m[0] + c * w, m[1] - 0.12, m[2] - s * w], R = [m[0] - c * w, m[1] - 0.12, m[2] + s * w];
      for (const [A, B, C] of [[p, L, m], [p, m, R], [m, L, e], [m, e, R]]) { b.tri(A, B, C, g); b.tri(A, C, B, '#3d6a2e'); }
    }
    b.blob(p[0], p[1] - 0.15, 0, 0.3, 0.3, 0.3, '#7b5a34', { detail: 0 });
  },
  cactus: (b) => {
    b.cyl(0, 0, 0, 0.36, 0.33, 3.6, 7, '#4f8450');
    b.blob(0, 3.6, 0, 0.33, 0.3, 0.33, '#5b935b', { jag: 0.03, detail: 1 });
    b.beam([0.2, 1.5, 0], [1.05, 1.7, 0], 0.4, '#4f8450'); b.cyl(1.05, 1.55, 0, 0.24, 0.22, 1.35, 6, '#5b935b');
    b.beam([-0.2, 1.1, 0], [-0.9, 1.25, 0], 0.36, '#4f8450'); b.cyl(-0.9, 1.1, 0, 0.22, 0.2, 1.7, 6, '#5b935b');
  },
  rock: (b) => { b.blob(0, 0.5, 0, 1.5, 1.05, 1.25, '#8a8c8b', { jag: 0.28, detail: 1, seed: 7, shade: 0.4 }); },
  rockRed: (b) => {
    b.blob(0, 0.7, 0, 1.7, 1.4, 1.4, '#b5673f', { jag: 0.26, detail: 1, seed: 8, shade: 0.4 });
    b.blob(1.3, 0.3, 0.7, 0.8, 0.6, 0.8, '#a35a37', { jag: 0.26, detail: 0, seed: 9, shade: 0.4 });
  },
  rockSnow: (b) => {
    b.blob(0, 0.6, 0, 1.7, 1.2, 1.4, '#7f8a92', { jag: 0.28, detail: 1, seed: 10, shade: 0.4 });
    b.blob(-0.1, 1.1, 0, 1.2, 0.75, 1.0, '#eff4f6', { jag: 0.2, detail: 1, seed: 11 });
  },
  bush: (b) => { b.blob(0, 0.5, 0, 0.95, 0.75, 0.9, '#6d9440', { jag: 0.2, detail: 1, seed: 12 }); },
  dryBush: (b) => { b.blob(0, 0.35, 0, 0.8, 0.5, 0.8, '#a9954f', { jag: 0.25, detail: 0, seed: 13 }); },
  lamp: (b) => {
    b.cyl(0, 0, 0, 0.12, 0.07, 7, 6, '#4a5058', { cap: false });
    b.beam([0, 6.9, 0], [0, 7.25, 1.9], 0.09, '#4a5058');
    b.box(0, 7.1, 1.9, 0.34, 0.1, 0.8, '#3a3f46', { bottom: true });
  },
  post: (b) => {
    b.box(0, -0.3, 0, 0.12, 1.25, 0.09, '#eef0ee');
    b.box(0, 0.62, 0, 0.13, 0.16, 0.1, '#d8372a');
  },
  bale: (b) => {
    const seg = 12;
    for (let i = 0; i < seg; i++) {
      const p = (a, x, r = 0.75) => [x, 0.75 + Math.sin(a) * r, Math.cos(a) * r], a = (i / seg) * 6.2832, c = ((i + 1) / seg) * 6.2832;
      b.quad(p(a, 0.6), p(c, 0.6), p(c, -0.6), p(a, -0.6), '#d9b65a');
      b.tri([0.6, 0.75, 0], p(c, 0.6), p(a, 0.6), '#c79f45'); b.tri([-0.6, 0.75, 0], p(a, -0.6), p(c, -0.6), '#c79f45');
    }
  },
  houseA: (b) => house(b, '#efe6d3', '#b5523c', 8, 4, 10),
  houseB: (b) => house(b, '#d9c3a0', '#7c4a3a', 9, 3.4, 8),
  houseC: (b) => house(b, '#c9d3d2', '#46606f', 7.5, 5.6, 8.5),
  chalet: (b) => house(b, '#8c623e', '#eef3f5', 9, 4.4, 9, 3.6),
  adobe: (b) => {
    b.box(0, 0, 0, 9, 3.6, 8, '#d8a877', { top: '#c79364' });
    b.box(2, 3.6, 1, 4.6, 2.6, 4.4, '#dcb083', { top: '#c79364' });
    b.box(-2, 0, 4.03, 1.3, 2.3, 0.1, '#5d4632');
    for (const x of [0.5, 2.8]) b.box(x, 1.2, 4.03, 1.0, 1.1, 0.1, '#3a4d58');
    for (const x of [-3.6, -1.2, 1.2, 3.6]) b.beam([x, 3.2, 3.8], [x, 3.2, 4.6], 0.18, '#6b4f36');
  },
  barn: (b) => {
    b.box(0, 0, 0, 11, 4.6, 15, '#a5402f');
    b.gable(0, 4.6, 0, 12, 3.6, 15.8, '#5b6066', '#a5402f');
    b.box(0, 0, 7.55, 4, 3.6, 0.1, '#efe6d3'); b.box(0, 0.2, 7.6, 3.6, 3.2, 0.1, '#8d3527');
  },
};
function house(b, wall, roof, w, h, d, rh = 2.6) {
  b.box(0, 0, 0, w, h, d, wall);
  b.gable(0, h, 0, w + 0.9, rh, d + 0.8, roof, wall);
  b.box(w * 0.18, h + rh * 0.4, -d * 0.2, 0.8, rh * 0.8, 0.8, '#8d6a58');
  b.box(-w * 0.15, 0, d / 2 + 0.03, 1.2, 2.2, 0.1, '#54402f');
  for (const [x, z, ry] of [[w * 0.22, d / 2 + 0.03, 0], [-w * 0.36, d / 2 + 0.03, 0]]) b.box(x, 1.1, z + ry, 1.2, 1.2, 0.08, '#4a6470');
  for (const s of [-1, 1]) for (const z of [-d * 0.25, d * 0.2]) b.box(s * (w / 2 + 0.03), 1.1, z, 0.08, 1.2, 1.3, '#4a6470');
}

// Collision radius per unit of scale; 0 = drive through. `soft` props break instead of stopping the car.
export const SOLID = { pine: 0.35, pineSnow: 0.35, leafy: 0.4, autumn: 0.38, poplar: 0.35, palm: 0.35, cactus: 0.4, rock: 1.25, rockRed: 1.5, rockSnow: 1.4, bush: 0.7, dryBush: 0.5, lamp: 0.15, bale: 0.8, post: 0.1 };
export const SOFT = { cactus: ['#4f8450', '#5b935b'], bush: ['#6d9440', '#587a32'], dryBush: ['#a9954f'], lamp: ['#4a5058', '#ffe2a0'], bale: ['#d9b65a', '#c79f45'], post: ['#eef0ee', '#d8372a'] };
export const BOXES = { houseA: [4, 5], houseB: [4.5, 4], houseC: [3.75, 4.25], chalet: [4.5, 4.5], adobe: [4.5, 4], barn: [5.5, 7.5] };

const geos = new Map();
export function propGeo(name) {
  if (!geos.has(name)) {
    const b = new Builder();
    make[name](b);
    const g = b.geometry();
    g.userData.shared = true;
    geos.set(name, g);
  }
  return geos.get(name);
}
const propMat = new THREE.MeshLambertMaterial({ vertexColors: true });
propMat.userData.shared = true;
export const vertexMat = () => propMat;

/** Collects thousands of props and draws them as instanced meshes, one per kind and map tile. */
export class Scatter {
  constructor(tile = 300) {
    this.tile = tile;
    this.bins = new Map();
    this.count = 0;
  }

  add(name, x, y, z, h = 0, s = 1, tint = 1) {
    const key = `${name}|${Math.floor(x / this.tile)}|${Math.floor(z / this.tile)}`;
    if (!this.bins.has(key)) this.bins.set(key, { name, list: [] });
    const bin = this.bins.get(key), item = { x, y, z, h, s, tint, bin, i: bin.list.length };
    bin.list.push(item);
    this.count++;
    return item;
  }

  build() {
    const group = (this.group = new THREE.Group()), o = new THREE.Object3D(), c = new THREE.Color();
    this.meshes = [];
    for (const bin of this.bins.values()) {
      const m = new THREE.InstancedMesh(propGeo(bin.name), propMat, bin.list.length);
      let x = 0, z = 0;
      bin.list.forEach((p, i) => {
        o.position.set(p.x, p.y, p.z);
        o.rotation.y = p.h;
        o.scale.setScalar(p.s);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, c.setRGB(p.tint, p.tint, p.tint * 0.97));
        x += p.x; z += p.z;
      });
      m.castShadow = true;
      m.userData.mid = [x / bin.list.length, z / bin.list.length];
      m.computeBoundingSphere();
      m.matrixAutoUpdate = false;
      bin.mesh = m;
      group.add(m);
      this.meshes.push(m);
    }
    return group;
  }

  /** Removes one prop from view after it has been knocked over. */
  hide(item) {
    const o = new THREE.Object3D();
    o.position.set(item.x, -500, item.z);
    o.scale.setScalar(0.001);
    o.updateMatrix();
    item.bin.mesh.setMatrixAt(item.i, o.matrix);
    item.bin.mesh.instanceMatrix.needsUpdate = true;
  }

  update(cx, cz, far) {
    for (const m of this.meshes) {
      m.visible = Math.hypot(m.userData.mid[0] - cx, m.userData.mid[1] - cz) < far;
    }
  }
}

/** Town buildings: boxes with tiled window textures, merged into one mesh per facade. */
export class Buildings {
  constructor(night = false) {
    this.night = night;
    this.walls = Array.from({ length: FACADE_COUNT }, () => new Builder());
    this.trim = new Builder();
    this.glow = new Builder();
    this.colliders = [];
  }

  add(x, y, z, w, d, h, rot, style, R) {
    const b = this.walls[style].at(x, y, z, rot), t = this.trim.at(x, y, z, rot), k = R.range(0.82, 1.06), tint = [k, k * R.range(0.96, 1), k * R.range(0.92, 1)];
    const uv = [26, 28], base = 4.4, u0 = R.int(0, 7) / 8, v0 = R.int(0, 7) / 8;
    // Shop floor.
    t.box(0, -2, 0, w + 0.3, base + 2, d + 0.3, '#4b5058', { top: '#8d9296' });
    const awn = R.pick(['#d8372a', '#2f7f86', '#ffc83d', '#3a56c5', '#efe6d3', '#7fb03a']);
    const g = this.night ? this.glow.at(x, y, z, rot) : t;
    for (const [hx, hz, len, r] of [[0, d / 2, w, 0], [0, -d / 2, w, Math.PI], [w / 2, 0, d, Math.PI / 2], [-w / 2, 0, d, -Math.PI / 2]]) {
      const s = Math.sin(r), c = Math.cos(r), n = Math.max(1, Math.floor(len / 7));
      for (let i = 0; i < n; i++) {
        const o = (i + 0.5 - n / 2) * (len / n), ww = (len / n) * 0.74, q = 0.18;
        const P = (a, yy, off) => [hx + c * a + s * off, yy, hz - s * a + c * off];
        g.quad(P(o - ww / 2, 0.5, q), P(o + ww / 2, 0.5, q), P(o + ww / 2, 3.1, q), P(o - ww / 2, 3.1, q), this.night ? R.pick(['#ffcf8a', '#ff9e6b', '#8fd6ff', '#ffe7bd', '#f58ad0']) : '#7fa3b3');
        if (R() < 0.6) t.quad(P(o - ww / 2 - 0.2, 3.2, 1.5), P(o + ww / 2 + 0.2, 3.2, 1.5), P(o + ww / 2 + 0.2, 3.9, 0.15), P(o - ww / 2 - 0.2, 3.9, 0.15), awn);
      }
    }
    // Main block, with a setback on tall towers.
    const tall = h > 34, h1 = tall ? h * R.range(0.55, 0.75) : h;
    b.box(0, base, 0, w, h1 - base, d, tint, { top: '#7c8288', uv, u0, v0 });
    t.box(0, h1, 0, w + 0.5, 0.7, d + 0.5, '#d8d3c8', { top: '#6f757a' });
    if (tall) {
      b.box(0, h1 + 0.7, 0, w * 0.72, h - h1, d * 0.72, tint, { top: '#7c8288', uv, u0, v0 });
      t.box(0, h + 0.7, 0, w * 0.74, 0.6, d * 0.74, '#d8d3c8', { top: '#6f757a' });
      if (h > 60) t.cyl(0, h + 1, 0, 0.35, 0.08, 14, 5, '#c9ced1');
    }
    const top = (tall ? h : h1) + 0.7;
    for (let i = 0; i < 3; i++) t.box(R.range(-w * 0.25, w * 0.25), top, R.range(-d * 0.25, d * 0.25), R.range(1.5, 4), R.range(1, 2.6), R.range(1.5, 4), '#9aa0a4');
    this.colliders.push({ x, z, hx: w / 2 + 0.2, hz: d / 2 + 0.2, h: rot });
  }

  build() {
    const g = new THREE.Group();
    this.walls.forEach((b, i) => {
      if (b.empty) return;
      const mat = new THREE.MeshLambertMaterial({ map: facade(i), vertexColors: true });
      if (this.night) { mat.emissive.set('#ffffff'); mat.emissiveMap = facadeGlow(i); mat.emissiveIntensity = 1.3; }
      const m = new THREE.Mesh(b.geometry(true), mat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    });
    if (!this.trim.empty) {
      const m = new THREE.Mesh(this.trim.geometry(), propMat);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    if (!this.glow.empty) g.add(new THREE.Mesh(this.glow.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true })));
    return g;
  }
}

/**
 * Fills a four-sided plot with buildings that follow its edges. Plots are split unevenly and some
 * are left as small green yards, so no two blocks look alike.
 */
export function fillQuad(blds, R, q, y, hLo, hHi, empty, yard) {
  const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), at = (u, v) => [0, 1].map((c) => (q[0][c] * (1 - u) + q[1][c] * u) * (1 - v) + (q[3][c] * (1 - u) + q[2][c] * u) * v);
  const w = (len(q[0], q[1]) + len(q[3], q[2])) / 2, d = (len(q[0], q[3]) + len(q[1], q[2])) / 2;
  const cuts = (l) => {
    const n = Math.max(1, Math.round(l / R.range(27, 46))), c = [0];
    for (let i = 1; i < n; i++) c.push((i + R.range(-0.24, 0.24)) / n);
    return [...c, 1];
  };
  const rows = cuts(d), style = R.int(0, FACADE_COUNT - 1);
  for (let j = 0; j + 1 < rows.length; j++) {
    const cols = cuts(w);
    for (let i = 0; i + 1 < cols.length; i++) {
      const a = at(cols[i], rows[j]), b = at(cols[i + 1], rows[j]), c = at(cols[i + 1], rows[j + 1]), e = at(cols[i], rows[j + 1]);
      const x = (a[0] + b[0] + c[0] + e[0]) / 4, z = (a[1] + b[1] + c[1] + e[1]) / 4;
      const bw = Math.min(len(a, b), len(e, c)), bd = Math.min(len(a, e), len(b, c));
      const inner = i > 0 && j > 0 && i + 2 < cols.length && j + 2 < rows.length;
      if (R() < (inner ? 0.6 : empty) || bw < 11 || bd < 11) { yard(x, z, Math.min(bw, bd) * 0.32); continue; }
      const rot = -Math.atan2(b[1] - a[1] + c[1] - e[1], b[0] - a[0] + c[0] - e[0]);
      const h = lerpH(R(), hLo, hHi) * (R() < 0.1 ? 1.55 : 1), slim = h > 45 ? 0.82 : 1;
      blds.add(x, y, z, (bw - R.range(2, 5.5)) * slim, (bd - R.range(2, 5.5)) * slim, Math.max(7, h), rot, R() < 0.45 ? style : R.int(0, FACADE_COUNT - 1), R);
    }
  }
}
const lerpH = (t, a, b) => a + (b - a) * t * t * (3 - 2 * t);

export const seeded = rng;
