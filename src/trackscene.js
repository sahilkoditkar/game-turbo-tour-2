// Builds everything you see at a race track from its definition.
import * as THREE from 'three';
import { Terrain, ribbon, roadCols } from './terrain.js';
import { Sky } from './sky.js';
import { Scatter, Buildings, vertexMat } from './scenery.js';
import { Builder, rgb } from './geo.js';
import { roadTexture, kerbTexture, wallTexture, checker, crowdTexture, brandTexture, BRANDS, chevronTexture, labelTexture } from './textures.js';
import { VERGE } from './trackenv.js';
import { rng, fbm, ridge, lerp, smoothstep, clamp } from './util.js';

/** Look of each region: ground colours, how bumpy it is and what grows there. */
export const LOOK = {
  city: { g1: '#7f8f6a', g2: '#8f9a76', far: 6, props: [['leafy', 0.5], ['poplar', 0.3], ['bush', 0.2]], dens: 0.12, verge: '#8b8d8c' },
  meadow: { g1: '#86a84a', g2: '#a9b75a', far: 22, props: [['leafy', 0.45], ['poplar', 0.15], ['bush', 0.25], ['autumn', 0.05], ['bale', 0.1]], dens: 0.2, verge: '#8fae52' },
  forest: { g1: '#4f7538', g2: '#6a7d42', far: 38, props: [['pine', 0.72], ['leafy', 0.1], ['autumn', 0.08], ['bush', 0.06], ['rock', 0.04]], dens: 0.72, verge: '#5f7f40' },
  desert: { g1: '#d49a5c', g2: '#c17f49', far: 60, props: [['cactus', 0.3], ['rockRed', 0.28], ['dryBush', 0.42]], dens: 0.16, verge: '#cf9b62' },
  alpine: { g1: '#e6edf1', g2: '#c9d5db', far: 150, props: [['pineSnow', 0.62], ['pine', 0.16], ['rockSnow', 0.22]], dens: 0.38, verge: '#dfe7eb' },
  coast: { g1: '#e2cf9a', g2: '#a8b562', far: 16, props: [['palm', 0.55], ['bush', 0.25], ['rock', 0.1], ['leafy', 0.1]], dens: 0.18, verge: '#d9c993' },
};

/** Adds region hills to the smooth base. Mesas in the desert, sharp peaks in the alps. */
export function regionDetail(region, x, z, d) {
  const n = fbm(x / 230 + 3, z / 230, 4);
  if (region === 'alpine') return n * 14 + Math.pow(ridge(x / 560, z / 560, 4), 2.4) * 290 * smoothstep(50, 420, d);
  if (region === 'desert') {
    const m = fbm(x / 340 + 9, z / 340 + 2, 3);
    const mesa = smoothstep(0.12, 0.2, m) * 26 + smoothstep(0.3, 0.36, m) * 30;
    return n * 5 + mesa * smoothstep(40, 130, d);
  }
  if (region === 'forest') return n * 26 + smoothstep(60, 400, d) * 14;
  if (region === 'coast') return n * 6;
  if (region === 'city') return n * 2;
  return n * 15 + smoothstep(100, 500, d) * 8 * (n + 0.4);
}

const C1 = [0, 0, 0];
/** Ground colour for a region at a spot, with rock showing on steep slopes. */
export function regionColor(region, x, z, y, ny, d, out) {
  const L = LOOK[region], a = rgb(L.g1), b = rgb(L.g2);
  let t = clamp(fbm(x / 70, z / 70, 3) * 0.9 + 0.5, 0, 1);
  const v = 0.9 + 0.2 * fbm(x / 19 + 5, z / 19, 2);
  let r = lerp(a[0], b[0], t) * v, g = lerp(a[1], b[1], t) * v, bl = lerp(a[2], b[2], t) * v;
  const steep = smoothstep(0.88, 0.72, ny);
  if (steep > 0) {
    const k = region === 'desert' ? rgb(Math.floor(y / 5) % 2 ? '#b5633a' : '#a4532f') : region === 'alpine' ? rgb('#77828c') : rgb('#857a68');
    r = lerp(r, k[0], steep); g = lerp(g, k[1], steep); bl = lerp(bl, k[2], steep);
  }
  out[0] = r; out[1] = g; out[2] = bl;
  void d;
}

export function pickProp(props, r) {
  for (const [n, w] of props) { if (r < w) return n; r -= w; }
  return props[0][0];
}

export function roadMaterial(kind, layer = 0) {
  return new THREE.MeshLambertMaterial({ map: roadTexture(kind), vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1 - layer, polygonOffsetUnits: -1 - layer * 2 });
}

/** Rippling water. Set material.userData.uT.value to the time. */
export function waterMaterial(color = '#2b7f9c') {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.16, metalness: 0.1 }), uT = (mat.userData.uT = { value: 0 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = uT;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float fd = 1.0 / (1.0 + length(vViewPosition) * 0.006);
        vec2 q = vW.xz; float a = sin(q.x * 0.21 + uT * 1.1 + sin(q.y * 0.13)) + sin(q.x * 0.53 - q.y * 0.4 + uT * 1.7) * 0.6;
        float b = sin(q.y * 0.25 - uT * 0.9 + sin(q.x * 0.17)) + sin(q.y * 0.61 + q.x * 0.35 - uT * 1.9) * 0.6;
        normal = normalize(normal + (viewMatrix * vec4(a, 0.0, b, 0.0)).xyz * 0.085 * fd);`);
  };
  return mat;
}

export function sea(size, y = 0, mat = waterMaterial()) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
  m.position.y = y;
  return m;
}

export class TrackScene {
  constructor(env, engine) {
    this.env = env;
    this.engine = engine;
    this.def = env.def;
    this.path = env.path;
    this.scene = new THREE.Scene();
    this.R = rng(this.def.seed * 7919 + 13);
    this.night = this.def.sky === 'night';
    this.sky = new Sky(this.scene, this.def.sky, engine);
    this.solid = new Builder();
    this._terrain();
    this._road();
    this._walls();
    this._start();
    this._signs();
    this._props();
    const m = new THREE.Mesh(this.solid.geometry(), vertexMat());
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
  }

  _terrain() {
    const { path, def } = this;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, low = 1e9;
    for (let i = 0; i < path.n; i++) {
      x0 = Math.min(x0, path.X[i]); x1 = Math.max(x1, path.X[i]); z0 = Math.min(z0, path.Z[i]); z1 = Math.max(z1, path.Z[i]);
      low = Math.min(low, path.Y[i]);
    }
    const cell = def.stage ? 14 : 11, pad = def.stage ? 620 : 700;
    this.bounds = { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
    // By the sea the land drops away on one side of the map.
    const coast = def.region === 'coast';
    this.seaY = low - 7;
    const shore = z1 + 60;
    const detail = (x, z, d, b) => {
      const h = regionDetail(def.region, x, z, d) * (def.region === 'alpine' || def.region === 'desert' ? 1 : smoothstep(0, 200, d) * 0.5 + 0.5);
      if (!coast) return h;
      const wet = Math.max(smoothstep(shore - 20, shore + 150, z + 40 * Math.sin(x / 260)), def.stage ? smoothstep(40, 150, d) * smoothstep(0, 60, z - this._zNear(x)) : 0);
      return lerp(h + smoothstep(120, 600, d) * 45, this.seaY - 9 - b, wet);
    };
    const t = (this.terrain = new Terrain({
      minX: this.bounds.x0, minZ: this.bounds.z0, nx: (this.bounds.x1 - this.bounds.x0) / cell, nz: (this.bounds.z1 - this.bounds.z0) / cell, cell,
      base: path.base, detail, paths: [path],
      keep: def.stage ? (x, z, d) => d < 480 : null,
      color: (x, z, y, ny, d, out) => {
        if (coast && y < this.seaY + 4) { const s = rgb('#e8d7a6'); out[0] = s[0]; out[1] = s[1]; out[2] = s[2]; return; }
        regionColor(def.region, x, z, y, ny, d, out);
      },
    }));
    this.scene.add(t.build());
    this.env.terrain = t;
    if (coast) { this.sea = sea(16000, this.seaY); this.scene.add(this.sea); }
  }

  _zNear(x) {
    // Stage paths run along +x, so the nearest sample in x gives the road's z.
    const p = this.path;
    let lo = 0, hi = p.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.X[m] < x) lo = m; else hi = m; }
    return p.Z[lo];
  }

  _road() {
    const { path, def, env } = this, hw = path.hw, kind = { dirt: 'dirt', packed: 'snow' }[def.surface] || (def.stage ? 'coast' : 'track');
    const L = LOOK[def.region], vc = rgb(def.wall === 'city' ? '#6d6f73' : L.verge);
    const vergeCol = (x, z) => { const v = 0.9 + 0.22 * fbm(x / 17, z / 17, 2); return [vc[0] * v, vc[1] * v, vc[2] * v]; };
    // Road and verges share one mesh, cut into pieces so whatever is out of view is skipped.
    const mat = roadMaterial(kind, 1), end = path.closed ? path.n : path.n - 1, piece = 60;
    for (let a = 0; a < end; a += piece) {
      const m = new THREE.Mesh(ribbon(path, roadCols(hw, VERGE), { from: a, to: Math.min(end, a + piece), lift: 0.02, color: vergeCol, vLen: path.closed ? path.length / Math.round(path.length / 24) : 24 }), mat);
      m.receiveShadow = true;
      this.scene.add(m);
    }
    // Kerbs.
    const km = new THREE.MeshLambertMaterial({ map: kerbTexture(), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 });
    for (const [arr, s] of [[env.kerbL, 1], [env.kerbR, -1]]) this._runs(arr, (a, b) => {
      const cols = [[s * (hw + 1.1), -0.02, 0], [s * (hw + 0.1), -0.07, 0.5], [s * (hw - 0.35), -0.01, 1]];
      if (s < 0) cols.reverse();
      const m = new THREE.Mesh(ribbon(path, cols, { from: a, to: b, vLen: 3.2, lift: 0.03 }), km);
      m.receiveShadow = true;
      this.scene.add(m);
    });
  }

  /** Calls fn(from, to) for every run of set flags, wrapping past the start line on a closed track. */
  _runs(arr, fn) {
    const { path } = this, n = path.n;
    let s0 = 0;
    if (path.closed) { while (s0 < n && arr[s0]) s0++; if (s0 === n) return fn(0, n); }
    let a = -1;
    for (let k = 0; k <= n; k++) {
      const on = k < n && arr[path.wrapI(s0 + k)];
      if (on && a < 0) a = s0 + k;
      if (!on && a >= 0) { if (s0 + k - 1 > a) fn(a, s0 + k - 1); a = -1; }
    }
  }

  _walls() {
    const { path, env, def } = this, kind = def.wall, h = kind === 'city' ? 1.05 : kind === 'wood' ? 0.95 : 0.8;
    const mat = new THREE.MeshLambertMaterial({ map: wallTexture(kind), side: THREE.DoubleSide });
    const n = path.closed ? path.n : path.n - 1, y0 = kind === 'rail' ? 0.38 : kind === 'wood' ? 0.3 : -0.4;
    for (const s of [1, -1]) {
      const pos = [], uv = [], ix = [], nor = [];
      for (let r = 0; r <= n; r++) {
        const i = path.wrapI(r), lat = s * env.wallAt(i, s), x = path.X[i] + path.TZ[i] * lat, z = path.Z[i] - path.TX[i] * lat, y = env.height(x, z, lat);
        for (const yy of [y0, h]) { pos.push(x, y + yy, z); uv.push((r * path.ds) / 6, yy === h ? 1 : 0); nor.push(-s * path.TZ[i], 0.3, s * path.TX[i]); }
        if (r) { const a = (r - 1) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        if (kind !== 'city' && r % (kind === 'wood' ? 1 : 1) === 0) this.solid.at(x + s * path.TZ[i] * 0.09, y, z - s * path.TX[i] * 0.09, Math.atan2(path.TX[i], path.TZ[i])).box(0, -0.6, 0, 0.14, h + 0.55, 0.14, kind === 'wood' ? '#5a4029' : '#767e83');
        else if (kind === 'city' && r % 2 === 0) this.solid.at(x + s * path.TZ[i] * 0.2, y, z - s * path.TX[i] * 0.2, Math.atan2(path.TX[i], path.TZ[i])).box(0, 0, 0, 0.12, 3.1, 0.12, '#6b7278');
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(ix);
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true;
      this.scene.add(m);
    }
  }

  _pt(s, lat) {
    const p = this.path.point(s, lat, {});
    p.y = this.env.height(p.x, p.z, lat);
    return p;
  }

  _panel(p, h, w, ht, y, tex, { back = '#3a3f46', glow = 0, uv = null } = {}) {
    const g = new THREE.PlaneGeometry(w, ht);
    if (uv) g.attributes.uv.set(uv);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex }));
    if (this.night || glow) { m.material.emissive.set('#fff'); m.material.emissiveMap = tex; m.material.emissiveIntensity = this.night ? 0.75 : glow; }
    m.position.set(p.x, p.y + y, p.z);
    m.rotation.y = h;
    this.scene.add(m);
    this.solid.at(p.x - Math.sin(h) * 0.09, p.y + y - ht / 2, p.z - Math.cos(h) * 0.09, h).box(0, 0, 0, w + 0.1, ht + 0.02, 0.12, back);
    return m;
  }

  _gantry(s, tex) {
    const { path, env, solid } = this, p = path.at(s, {}), i = p.i, l = Math.min(env.wallAt(i, 1), path.hw + 4) + 0.6, r = Math.min(env.wallAt(i, -1), path.hw + 4) + 0.6;
    for (const lat of [l, -r]) {
      const q = this._pt(s, lat);
      solid.at(q.x, q.y, q.z, p.h).box(0, -1, 0, 0.55, 8, 0.55, '#d9dde0');
      solid.at(q.x, q.y, q.z, p.h).box(0, -1, 0, 1.1, 1.6, 1.1, '#17191f');
    }
    const c = this._pt(s, (l - r) / 2), y = p.y - c.y;
    solid.at(c.x, c.y + y, c.z, p.h).box(0, 6.6, 0, l + r + 0.6, 0.35, 0.6, '#d9dde0', { bottom: true });
    this._panel({ x: c.x - p.tx * 0.32, y: c.y + y, z: c.z - p.tz * 0.32 }, p.h + Math.PI, l + r - 0.6, 1.7, 5.7, tex, { glow: 0.12 });
  }

  _start() {
    const { path, def, env, solid, R } = this, s0 = def.stage ? 110 : 0, p = path.at(s0, {});
    const line = (s) => {
      const c = path.at(s, {}), g = new THREE.PlaneGeometry(path.width - 0.5, 2.4).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: checker(), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
      const e = 2, b = path.base, gy = (b(c.x + c.tx * e, c.z + c.tz * e) - b(c.x - c.tx * e, c.z - c.tz * e)) / (2 * e);
      m.position.set(c.x, c.y + 0.05, c.z);
      m.rotation.order = 'YXZ';
      m.rotation.set(-Math.atan(gy), c.h, 0);
      m.receiveShadow = true;
      this.scene.add(m);
    };
    line(s0);
    this._gantry(s0 + 1.5, brandTexture(6));
    if (def.stage) {
      line(path.length - 90);
      this._gantry(path.length - 90, labelTexture('finish', 'FINISH', '#d8372a', '#fff4e0', 1024, 128));
      this._stand(path.length - 60, 1, 34);
      this._stand(s0 + 20, -1, 30);
      return;
    }
    // Grid slots.
    const box = new THREE.MeshLambertMaterial({ color: '#e9e6dc', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    for (let i = 0; i < 12; i++) {
      const q = path.point(-(9 + i * 7.5) + 2.8, (i % 2 ? -1 : 1) * path.hw * 0.42, {});
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.18).rotateX(-Math.PI / 2), box);
      m.position.set(q.x, path.base(q.x, q.z) + 0.05, q.z);
      m.rotation.y = q.h;
      this.scene.add(m);
    }
    void env; void solid; void p;
    if (def.wall === 'city') { this._stand(-30, 1, 46); this._stand(40, 1, 40); return; }
    // Pit building on one side of the straight, grandstands on the other.
    this._stand(-58, 1, 48); this._stand(-6, 1, 48); this._stand(46, 1, 48);
    const side = -1, q0 = this._pt(-20, side * (path.hw + 26));
    if (this.terrain.roadDist(q0.x, q0.z) > 14) {
      const b = solid.at(q0.x, q0.y - 0.3, q0.z, path.at(-20, {}).h);
      b.box(0, -3, 0, 14, 7.4, 92, '#e9e4d8', { top: '#59616a' });
      b.box(1.2, 4.4, 0, 11, 3.2, 88, '#39454f', { top: '#e9e4d8' });
      for (let i = -7; i <= 7; i++) b.box(7.05, 0, i * 6, 0.12, 3.4, 4.6, i % 2 ? '#d8372a' : '#2c3238');
      for (let i = 0; i < 5; i++) b.cyl(3, 7.6, -40 + i * 20, 0.06, 0.05, 4.5, 4, '#d9dde0');
      for (let i = 0; i < 5; i++) b.quad([3, 10.6, -40 + i * 20], [3, 10.6, -38 + i * 20], [3, 11.9, -38 + i * 20], [3, 11.9, -40 + i * 20], R.pick(['#d8372a', '#ffc83d', '#19c2b0']));
    }
  }

  _stand(s, side, len) {
    const { path, env, solid } = this, p = path.at(s, {});
    if (Math.abs(p.k) > 0.004) return;
    const off = env.wallAt(p.i, side) + 3.5, a = this._pt(s, side * (off + 7));
    if (this.terrain.roadDist(a.x, a.z) < off - path.hw - 1) return;
    const h = p.h + (side > 0 ? -Math.PI / 2 : Math.PI / 2), depth = 13, rise = 7.4; // +z faces the track
    const y = Math.max(a.y, path.base(p.x, p.z) - 1);
    const b = solid.at(a.x, y, a.z, h);
    b.box(0, -4, depth / 2 - 0.2, len, 5.3, 0.4, '#d8372a');
    b.quad([-len / 2, -4, -depth / 2], [-len / 2, -4, depth / 2], [-len / 2, 1.2, depth / 2], [-len / 2, rise + 1.2, -depth / 2], '#8d9499');
    b.quad([len / 2, -4, depth / 2], [len / 2, -4, -depth / 2], [len / 2, rise + 1.2, -depth / 2], [len / 2, 1.2, depth / 2], '#8d9499');
    b.box(0, -4, -depth / 2 - 0.2, len, rise + 9.5, 0.4, '#59616a');
    b.box(0, rise + 5.2, -1.4, len + 1.5, 0.3, depth - 1, '#f4f1e8', { bottom: true });
    for (let i = 0; i <= 4; i++) b.beam([(i / 4 - 0.5) * (len - 1), rise + 5.2, 3.6], [(i / 4 - 0.5) * (len - 1), rise * 0.4, 1.5], 0.18, '#d9dde0');
    const g = new Builder().at(a.x, y, a.z, h);
    g.quad([-len / 2, 1.2, depth / 2 - 0.4], [len / 2, 1.2, depth / 2 - 0.4], [len / 2, rise + 1.2, -depth / 2], [-len / 2, rise + 1.2, -depth / 2], this.night ? '#8a8fb0' : '#ffffff', 0, 0, len / 22, 1);
    const m = new THREE.Mesh(g.geometry(true), new THREE.MeshLambertMaterial({ map: crowdTexture(), vertexColors: true }));
    m.receiveShadow = true;
    this.scene.add(m);
    this.blocks = this.blocks || [];
    this.blocks.push([a.x, a.z, Math.hypot(len / 2, depth / 2) + 3]);
  }

  _signs() {
    const { path, env, R, def } = this, n = path.n;
    // Arrow boards on the outside of tight corners, braking boards before them.
    let last = -99;
    for (let i = 0; i < n; i++) {
      const k = path.K[i];
      if (Math.abs(k) < (def.stage ? 0.009 : 0.013) || i - last < 14) continue;
      if (Math.abs(k) < Math.abs(path.K[path.wrapI(i + 1)]) || Math.abs(k) < Math.abs(path.K[path.wrapI(i - 1)])) continue;
      last = i;
      const side = k > 0 ? -1 : 1, tex = chevronTexture();
      for (let j = -2; j <= 2; j++) {
        const ii = path.wrapI(i + j * 2), lat = side * (env.wallAt(ii, side) + 0.55), p = this._pt(ii * path.ds, lat);
        const uv = side < 0 ? [1, 1, 0, 1, 1, 0, 0, 0] : [0, 1, 1, 1, 0, 0, 1, 0];
        this._panel(p, p.h + Math.PI - side * 0.35, 1.7, 1.7, 1.9, tex, { uv });
        this.solid.at(p.x, p.y, p.z, p.h).box(0, -1, 0, 0.12, 2.2, 0.12, '#3a3f46');
      }
      if (def.stage) continue;
      for (const m of [150, 100, 50]) {
        const s = (i - 6) * path.ds - m, q = path.at(s, {});
        if (Math.abs(q.k) > 0.004) break;
        const p = this._pt(s, side * (env.wallAt(q.i, side) + 0.6));
        this._panel(p, p.h + Math.PI, 1.3, 1.5, 1.9, labelTexture('b' + m, String(m), '#f4f1e8', '#17191f', 128, 148));
        this.solid.at(p.x, p.y, p.z, p.h).box(0, -1, 0, 0.12, 2.2, 0.12, '#3a3f46');
      }
    }
    // Sponsor boards along the straights.
    const gap = def.stage ? 420 : 130;
    for (let s = 60; s < path.length - 60; s += gap * R.range(0.7, 1.3)) {
      const q = path.at(s, {});
      if (Math.abs(q.k) > 0.003) continue;
      const side = R() < 0.5 ? 1 : -1, p = this._pt(s, side * (env.wallAt(q.i, side) + 2.4));
      if (this.terrain.roadDist(p.x, p.z) < env.wallAt(q.i, side) - path.hw + 1) continue;
      this._panel(p, p.h + Math.PI - side * 0.55, 9, 2.25, 2.7, brandTexture(R.int(0, BRANDS.length - 1)));
      for (const o of [-3.4, 3.4]) this.solid.at(p.x, p.y, p.z, p.h - side * 0.55).box(o, -1.5, 0.2, 0.18, 3.6, 0.18, '#3a3f46');
    }
  }

  _props() {
    const { def, terrain, R, engine, path, env } = this, L = LOOK[def.region], b = this.bounds;
    const sc = (this.scatter = new Scatter(def.stage ? 260 : 320));
    const free = (x, z, r) => !(this.blocks || []).some(([bx, bz, br]) => (x - bx) ** 2 + (z - bz) ** 2 < (br + r) ** 2);
    const city = def.region === 'city' || def.id === 'monte';
    const reach = def.stage ? 230 : 420, step = def.region === 'forest' ? 12 : 17, min = (def.wall === 'city' ? 2.2 : 11) + 3;
    if (city) {
      const bl = new Buildings(this.night), Rb = rng(def.seed + 500);
      const lot = 34;
      for (let x = b.x0 + 200; x < b.x1 - 200; x += lot) for (let z = b.z0 + 200; z < b.z1 - 200; z += lot) {
        const cx = x + lot / 2, cz = z + lot / 2, d = Math.min(...[[0, 0], [-13, -13], [13, -13], [-13, 13], [13, 13]].map(([a, c]) => terrain.roadDist(cx + a, cz + c)));
        if (d < 6.5 || d > 330 || !free(cx, cz, 20) || Rb() < (d < 40 ? 0.12 : 0.35)) continue;
        if (def.id === 'monte' && terrain.sample(cx, cz) < this.seaY + 2.5) continue;
        const w = Rb.range(20, 28), dd = Rb.range(20, 28), h = def.id === 'monte' ? Rb.range(12, 30) : Rb.range(14, 38) * (Rb() < 0.25 ? 2 : 1);
        bl.add(cx, terrain.sample(cx, cz) - 0.5, cz, w, dd, h, 0, Rb.int(0, 4), Rb);
      }
      this.scene.add(bl.build());
    }
    for (let x = b.x0; x < b.x1; x += step) for (let z = b.z0; z < b.z1; z += step) {
      const px = x + R.range(0, step), pz = z + R.range(0, step), d = terrain.roadDist(px, pz);
      if (d < min || d > reach || R() > L.dens * engine.q.density * (d > 140 ? 0.75 : 1)) continue;
      const clump = fbm(px / 90 + 7, pz / 90, 2);
      if (clump < (def.region === 'forest' ? -0.45 : -0.05)) continue;
      if (city && d > 5 && d < 330 && def.region === 'city') continue;
      const y = terrain.sample(px, pz);
      if (this.sea && y < this.seaY + 1.2) continue;
      if (!free(px, pz, 2) || terrain.slope(px, pz) > 0.75) continue;
      const kind = pickProp(L.props, R());
      sc.add(kind, px, y - 0.15, pz, R.range(0, 6.28), R.range(0.75, 1.45), R.range(0.82, 1.12));
    }
    // Lamps along city and night tracks.
    if (def.wall === 'city' || this.night) {
      const heads = [];
      for (let s = 12; s < path.length; s += 34) {
        const q = path.at(s, {}), side = Math.round(s / 34) % 2 ? 1 : -1, p = this._pt(s, side * (env.wallAt(q.i, side) + 0.7));
        sc.add('lamp', p.x, p.y, p.z, p.h + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 1);
        heads.push([p.x - side * p.tz * 1.9, p.y + 7.05, p.z + side * p.tx * 1.9]);
      }
      if (this.night) this._lampGlow(heads);
    }
    this.scene.add(sc.build());
  }

  /** Fake light pools: additive discs on the road and a bright spot at each lamp head. */
  _lampGlow(heads) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'), k = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    k.addColorStop(0, 'rgba(255,225,170,.8)'); k.addColorStop(0.5, 'rgba(255,205,140,.24)'); k.addColorStop(1, 'rgba(255,200,130,0)');
    g.fillStyle = k;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.42, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -10 }), heads.length);
    const o = new THREE.Object3D();
    heads.forEach(([x, y, z], i) => {
      o.position.set(x, y - 6.95, z);
      o.scale.setScalar(24);
      o.updateMatrix();
      pools.setMatrixAt(i, o.matrix);
    });
    pools.renderOrder = 3;
    pools.frustumCulled = false;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(heads.flat(), 3));
    this.scene.add(pools, new THREE.Points(pg, new THREE.PointsMaterial({ map: tex, size: 5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  }

  update(t, cam) {
    this.sky.update(t);
    this.terrain.update(cam.x, cam.z);
    this.scatter.update(cam.x, cam.z, this.engine.q.veg);
    if (this.sea?.material.userData.uT) this.sea.material.userData.uT.value = t;
  }
}
