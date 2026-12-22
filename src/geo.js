// Tiny mesh builder: collects flat-shaded, vertex-coloured triangles into one BufferGeometry.
import * as THREE from 'three';

const colorCache = new Map();
export function rgb(c) {
  if (Array.isArray(c)) return c;
  if (!colorCache.has(c)) {
    const k = new THREE.Color(c);
    colorCache.set(c, [k.r, k.g, k.b]);
  }
  return colorCache.get(c);
}

export class Builder {
  constructor() {
    this.pos = []; this.nor = []; this.col = []; this.uv = [];
    this.at(0, 0, 0);
  }

  /** Everything added after this is placed at x, y, z, turned by h and scaled by s. */
  at(x, y, z, h = 0, s = 1) {
    this.t = [x, y, z, Math.sin(h), Math.cos(h), s];
    return this;
  }

  _p(p) {
    const [x, y, z, sn, cs, s] = this.t;
    return [x + (p[0] * cs + p[2] * sn) * s, y + p[1] * s, z + (p[2] * cs - p[0] * sn) * s];
  }

  tri(a, b, c, color, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
    a = this._p(a); b = this._p(b); c = this._p(c);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const k = rgb(color);
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) { this.nor.push(nx, ny, nz); this.col.push(k[0], k[1], k[2]); }
    this.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    return this;
  }

  /** Corners in counter-clockwise order seen from outside. */
  quad(a, b, c, d, color, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.tri(a, b, c, color, [u0, v0], [u1, v0], [u1, v1]);
    return this.tri(a, c, d, color, [u0, v0], [u1, v1], [u0, v1]);
  }

  /** Box standing on y0. `sides` / `top` colours may differ; uv = [metresPerU, metresPerV] tiles the sides. */
  box(x, y0, z, w, h, d, color, { top = color, uv = null, bottom = false, u0 = 0, v0 = 0 } = {}) {
    const a = w / 2, b = d / 2, y1 = y0 + h;
    const U = (m) => (uv ? m / uv[0] : 1), V = uv ? h / uv[1] : 1;
    const f = (p, q, m) => this.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color, u0, v0, u0 + U(m), v0 + V);
    f([x - a, z + b], [x + a, z + b], w);
    f([x + a, z + b], [x + a, z - b], d);
    f([x + a, z - b], [x - a, z - b], w);
    f([x - a, z - b], [x - a, z + b], d);
    this.quad([x - a, y1, z + b], [x + a, y1, z + b], [x + a, y1, z - b], [x - a, y1, z - b], top, 0, 0, 0, 0);
    if (bottom) this.quad([x - a, y0, z - b], [x + a, y0, z - b], [x + a, y0, z + b], [x - a, y0, z + b], color, 0, 0, 0, 0);
    return this;
  }

  /** Tapered cylinder standing on y0. */
  cyl(x, y0, z, r0, r1, h, seg, color, { cap = true, capColor = color, tilt = 0 } = {}) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
      const p = (r, t, y, dx = 0) => [x + Math.sin(t) * r + dx, y, z + Math.cos(t) * r];
      const A = p(r0, a, y0), B = p(r0, b, y0), C = p(r1, b, y0 + h, tilt), D = p(r1, a, y0 + h, tilt);
      if (r1 > 0.001) this.quad(A, B, C, D, color, i / seg, 0, (i + 1) / seg, 1);
      else this.tri(A, B, D, color);
      if (cap && r1 > 0.001) this.tri(D, C, [x + tilt, y0 + h, z], capColor);
    }
    return this;
  }

  /** Lumpy ball: an icosahedron with its corners pushed about by `jag`. */
  blob(x, y, z, rx, ry, rz, color, { jag = 0.15, detail = 1, seed = 1, shade = 0.25 } = {}) {
    const g = new THREE.IcosahedronGeometry(1, Math.min(detail, Builder.maxBlob)), p = g.attributes.position;
    const k = rgb(color);
    const v = (i) => {
      const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i);
      const n = 1 + jag * Math.sin(X * 5.1 + seed * 1.7) * Math.cos(Z * 4.3 + seed) + jag * 0.6 * Math.sin(Y * 6.7 + seed * 2.9 + X * 3);
      return [x + X * rx * n, y + Y * ry * n, z + Z * rz * n];
    };
    for (let i = 0; i < p.count; i += 3) {
      const up = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
      const m = 1 - shade + shade * (up * 0.5 + 0.5) * 1.6;
      this.tri(v(i), v(i + 1), v(i + 2), [k[0] * m, k[1] * m, k[2] * m]);
    }
    g.dispose();
    return this;
  }

  /** Gabled roof prism over a w x d rectangle, ridge along z. */
  gable(x, y0, z, w, h, d, color, end = color) {
    const a = w / 2, b = d / 2, y1 = y0 + h;
    this.quad([x + a, y0, z + b], [x + a, y0, z - b], [x, y1, z - b], [x, y1, z + b], color, 0, 0, 0, 0);
    this.quad([x - a, y0, z - b], [x - a, y0, z + b], [x, y1, z + b], [x, y1, z - b], color, 0, 0, 0, 0);
    this.tri([x - a, y0, z + b], [x + a, y0, z + b], [x, y1, z + b], end);
    this.tri([x + a, y0, z - b], [x - a, y0, z - b], [x, y1, z - b], end);
    return this;
  }

  /** Square beam between two points. */
  beam(p, q, w, color) {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dx, dy, dz) || 1;
    const f = new THREE.Vector3(dx / l, dy / l, dz / l);
    const u = Math.abs(f.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s = new THREE.Vector3().crossVectors(f, u).normalize().multiplyScalar(w / 2);
    const t = new THREE.Vector3().crossVectors(s, f).normalize().multiplyScalar(w / 2);
    const c = (o, a, b) => [o[0] + s.x * a + t.x * b, o[1] + s.y * a + t.y * b, o[2] + s.z * a + t.z * b];
    for (const [a, b, c2, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
      this.quad(c(p, a, b), c(q, a, b), c(q, c2, d), c(p, c2, d), color);
    }
    return this;
  }

  static maxBlob = 9;

  get empty() { return this.pos.length === 0; }

  geometry(withUV = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (withUV) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}
