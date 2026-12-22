// Height-field ground shared by the island and the race tracks.
//
// `base(x, z)` is a smooth surface that every road lies on, so roads meet at the same height wherever
// they cross. Hills and rocks are added on top of it only away from the roads.
import * as THREE from 'three';
import { clamp, smoothstep } from './util.js';
import { groundDetail } from './textures.js';

const CH = 32; // cells per chunk side

export class Terrain {
  /**
   * @param o.minX,minZ,nx,nz,cell  grid (nx, nz cells)
   * @param o.base    (x, z) => height of the smooth surface
   * @param o.detail  (x, z, roadDist, base) => extra height away from roads
   * @param o.color   (x, z, y, ny, roadDist, out[3]) => void
   * @param o.paths   roads to keep clear
   * @param [o.carve] (x, z, y) => final height, for things that cut into the ground even beside a road
   * @param [o.keep]  (x, z, roadDist) => false to skip a chunk centred there
   */
  constructor(o) {
    this.o = o;
    this.cell = o.cell;
    this.minX = o.minX; this.minZ = o.minZ;
    this.nx = Math.ceil(o.nx / CH) * CH; this.nz = Math.ceil(o.nz / CH) * CH;
    this.W = this.nx + 1;
    this._distances();
    this._heights();
  }

  _distances() {
    const { W, nz, cell, minX, minZ } = this, H = nz + 1;
    const D = (this.D = new Float32Array(W * H).fill(1e5));
    for (const p of this.o.paths) {
      const reach = p.hw + 40, end = p.closed ? p.n : p.n - 1;
      for (let s = 0; s < end; s++) {
        const ax = p.X[s], az = p.Z[s], t = (s + 1) % p.n, dx = p.X[t] - ax, dz = p.Z[t] - az, L = dx * dx + dz * dz || 1;
        const i0 = Math.max(0, Math.floor((ax - reach - minX) / cell)), i1 = Math.min(W - 1, Math.ceil((ax + reach - minX) / cell));
        const j0 = Math.max(0, Math.floor((az - reach - minZ) / cell)), j1 = Math.min(H - 1, Math.ceil((az + reach - minZ) / cell));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = minX + i * cell - ax, z = minZ + j * cell - az, u = clamp((x * dx + z * dz) / L, 0, 1);
          const d = Math.hypot(x - dx * u, z - dz * u) - p.hw, k = j * W + i;
          if (d < D[k]) D[k] = d;
        }
      }
    }
    // Spread outwards for everything further than the reach above.
    const a = cell, b = cell * Math.SQRT2;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i;
      let d = D[k];
      if (i) d = Math.min(d, D[k - 1] + a);
      if (j) { d = Math.min(d, D[k - W] + a); if (i) d = Math.min(d, D[k - W - 1] + b); if (i < W - 1) d = Math.min(d, D[k - W + 1] + b); }
      D[k] = d;
    }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
      const k = j * W + i;
      let d = D[k];
      if (i < W - 1) d = Math.min(d, D[k + 1] + a);
      if (j < H - 1) { d = Math.min(d, D[k + W] + a); if (i < W - 1) d = Math.min(d, D[k + W + 1] + b); if (i) d = Math.min(d, D[k + W - 1] + b); }
      D[k] = d;
    }
  }

  _heights() {
    const { W, nz, cell, minX, minZ, D } = this, H = nz + 1, { base, detail, carve } = this.o;
    const Y = (this.Y = new Float32Array(W * H));
    // Any cell that can touch the road must stay below it: a cell and a half beyond the edge.
    const clear = cell * 1.5;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = minX + i * cell, z = minZ + j * cell, k = j * W + i, d = D[k], b = base(x, z);
      const t = smoothstep(clear, clear + 70, d);
      Y[k] = b - 0.5 * (1 - smoothstep(clear, clear + 16, d)) + (t > 0 ? t * detail(x, z, d, b) : 0);
      if (carve) Y[k] = carve(x, z, Y[k]);
    }
  }

  _idx(x, z) {
    const u = clamp((x - this.minX) / this.cell, 0, this.nx - 1e-4), v = clamp((z - this.minZ) / this.cell, 0, this.nz - 1e-4);
    const i = Math.floor(u), j = Math.floor(v);
    return [j * this.W + i, u - i, v - j];
  }

  /** Height of the rendered surface. */
  sample(x, z) {
    const [k, u, v] = this._idx(x, z), { Y, W } = this;
    const b = Y[k + 1], c = Y[k + W];
    if (u + v < 1) { const a = Y[k]; return a + (b - a) * u + (c - a) * v; }
    const d = Y[k + W + 1];
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  /** Distance to the nearest road edge. */
  roadDist(x, z) {
    const [k, u, v] = this._idx(x, z), { D, W } = this;
    return (D[k] * (1 - u) + D[k + 1] * u) * (1 - v) + (D[k + W] * (1 - u) + D[k + W + 1] * u) * v;
  }

  slope(x, z) {
    const e = this.cell * 0.6;
    return Math.hypot(this.sample(x + e, z) - this.sample(x - e, z), this.sample(x, z + e) - this.sample(x, z - e)) / (2 * e);
  }

  build() {
    const { W, nx, nz, cell, minX, minZ, Y, D } = this, H = nz + 1, group = (this.group = new THREE.Group());
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: groundDetail() });
    this.lods = [1, 2, 4].map((s) => this._index(s));
    this.chunks = [];
    const N = CH + 1, col = [0, 0, 0];
    for (let cj = 0; cj < nz / CH; cj++) for (let ci = 0; ci < nx / CH; ci++) {
      const mx = minX + (ci + 0.5) * CH * cell, mz = minZ + (cj + 0.5) * CH * cell;
      let near = Infinity, top = -Infinity;
      for (let j = 0; j <= CH; j += 4) for (let i = 0; i <= CH; i += 4) {
        const k = (cj * CH + j) * W + ci * CH + i;
        near = Math.min(near, D[k]); top = Math.max(top, Y[k]);
      }
      if (this.o.keep && !this.o.keep(mx, mz, near, top)) continue;
      const count = N * N + N * 4, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), colr = new Float32Array(count * 3), uv = new Float32Array(count * 2);
      const put = (v, i, j, drop) => {
        const gi = ci * CH + i, gj = cj * CH + j, k = gj * W + gi;
        const x = minX + gi * cell, z = minZ + gj * cell, y = Y[k];
        const l = Y[gi ? k - 1 : k], r = Y[gi < W - 1 ? k + 1 : k], u = Y[gj ? k - W : k], d = Y[gj < H - 1 ? k + W : k];
        const ax = (l - r) / (2 * cell), az = (u - d) / (2 * cell), q = 1 / Math.hypot(ax, 1, az);
        pos[v * 3] = x; pos[v * 3 + 1] = y - drop; pos[v * 3 + 2] = z;
        nor[v * 3] = ax * q; nor[v * 3 + 1] = q; nor[v * 3 + 2] = az * q;
        this.o.color(x, z, y, q, D[k], col);
        colr[v * 3] = col[0]; colr[v * 3 + 1] = col[1]; colr[v * 3 + 2] = col[2];
        uv[v * 2] = x / 11; uv[v * 2 + 1] = z / 11;
      };
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) put(j * N + i, i, j, 0);
      // Skirts hide the hairline gaps between chunks at different detail.
      let v = N * N;
      for (const f of [(t) => [t, 0], (t) => [t, CH], (t) => [0, t], (t) => [CH, t]]) for (let t = 0; t < N; t++) { const [i, j] = f(t); put(v++, i, j, cell * 0.6); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(this.lods[0]);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.userData.mid = [mx, mz];
      group.add(m);
      this.chunks.push(m);
    }
    return group;
  }

  _index(s) {
    const N = CH + 1, out = [];
    for (let j = 0; j < CH; j += s) for (let i = 0; i < CH; i += s) {
      const a = j * N + i, b = a + s, c = a + s * N, d = c + s;
      out.push(a, c, b, b, c, d);
    }
    const edges = [[(t) => t, 0, 1], [(t) => CH * N + t, 1, 0], [(t) => t * N, 2, 0], [(t) => t * N + CH, 3, 1]];
    for (const [f, e, flip] of edges) for (let t = 0; t < CH; t += s) {
      const a = f(t), b = f(t + s), c = N * N + e * N + t, d = c + s;
      if (flip) out.push(a, b, c, b, d, c); else out.push(a, c, b, b, c, d);
    }
    return new THREE.BufferAttribute(new Uint16Array(out), 1);
  }

  update(cx, cz) {
    const span = CH * this.cell;
    for (const m of this.chunks) {
      const d = Math.hypot(m.userData.mid[0] - cx, m.userData.mid[1] - cz) / span;
      const lod = this.lods[d < 2.2 ? 0 : d < 4.5 ? 1 : 2];
      if (m.geometry.index !== lod) m.geometry.setIndex(lod);
    }
  }
}

/** Cross-section of a road with its verges for ribbon(): the road is white, the verges take `verge` colour. */
export const roadCols = (hw, verge = 8) => [
  [hw + verge, 0.9, 0.02, 1], [hw + verge * 0.45, 0.42, 0.045, 1], [hw + 0.05, 0.05, 0.07, 1],
  ...[1, 0.5, 0, -0.5, -1].map((t) => [t * hw, 0, 0.5 - t * 0.4, 0]),
  [-hw - 0.05, 0.05, 0.93, 1], [-hw - verge * 0.45, 0.42, 0.955, 1], [-hw - verge, 0.9, 0.98, 1],
];

/** Ribbon that follows a path. `cols` are lateral offsets with height drops: [[lat, drop, u], ...] from left to right. */
export function ribbon(path, cols, { from = 0, to = null, closed = path.closed, vLen = 24, base = path.base, lift = 0, step = 1, color = null } = {}) {
  const idx = [];
  const end = to ?? (closed ? path.n : path.n - 1);
  for (let i = from; i <= end; i += step) idx.push(i);
  if (idx[idx.length - 1] !== end) idx.push(end);
  const M = cols.length, pos = [], nor = [], uv = [], ix = [], col = [];
  // Whole number of texture repeats round a closed loop.
  const len = path.length, reps = closed && to == null ? Math.max(1, Math.round(len / vLen)) / len : 1 / vLen;
  for (let r = 0; r < idx.length; r++) {
    const i = path.wrapI(idx[r]), x = path.X[i], z = path.Z[i], lx = path.TZ[i], lz = -path.TX[i];
    for (const c of cols) {
      const lat = typeof c[0] === 'function' ? c[0](i) : c[0];
      const px = x + lx * lat, pz = z + lz * lat, y = base(px, pz);
      const e = 2, gx = (base(px + e, pz) - base(px - e, pz)) / (2 * e), gz = (base(px, pz + e) - base(px, pz - e)) / (2 * e), q = 1 / Math.hypot(gx, 1, gz);
      pos.push(px, y - c[1] + lift, pz);
      nor.push(-gx * q, q, -gz * q);
      uv.push(c[2], idx[r] * path.ds * reps);
      if (color) { if (c[3] === 0) col.push(1, 1, 1); else col.push(...color(px, pz, y)); }
    }
    if (r) for (let k = 0; k < M - 1; k++) {
      const a = (r - 1) * M + k, b = a + 1, c = a + M, d = c + 1;
      ix.push(a, b, c, b, d, c); // columns run left to right, so this winding faces up
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(ix);
  g.computeBoundingSphere();
  return g;
}
