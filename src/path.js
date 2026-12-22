// A road or race-track centre line: a polygon with rounded corners, resampled at an even spacing.
//
// Conventions used everywhere in the game:
//   heading h:   forward = (sin h, cos h) in (x, z); h grows when turning left
//   lateral:     positive is to the left of the direction of travel
//   curvature k: positive for a left-hand bend
import { clamp, mod } from './util.js';

function filletPolyline(pts, closed) {
  const n = pts.length;
  const out = [];
  const seg = (i) => {
    const a = pts[i], b = pts[(i + 1) % n];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  // Tangent length each corner would like, shrunk where two corners fight over one straight.
  const tl = new Float64Array(n), ang = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) continue;
    const p = pts[mod(i - 1, n)], c = pts[i], q = pts[(i + 1) % n];
    const a1 = Math.atan2(c[0] - p[0], c[1] - p[1]);
    const a2 = Math.atan2(q[0] - c[0], q[1] - c[1]);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    ang[i] = d;
    tl[i] = (c[2] ?? 60) * Math.tan(Math.min(Math.abs(d), 3.0) / 2);
  }
  const shrink = new Float64Array(n).fill(1);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n, need = tl[i] + tl[j], have = seg(i) * 0.98;
    if (need > have) {
      shrink[i] = Math.min(shrink[i], have / need);
      shrink[j] = Math.min(shrink[j], have / need);
    }
  }
  for (let i = 0; i < n; i++) {
    const c = pts[i], t = tl[i] * shrink[i];
    if (t < 0.5) { out.push([c[0], c[1]]); continue; }
    const p = pts[mod(i - 1, n)], q = pts[(i + 1) % n];
    const l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(q[0] - c[0], q[1] - c[1]);
    const ux = (c[0] - p[0]) / l1, uz = (c[1] - p[1]) / l1;
    const wx = (q[0] - c[0]) / l2, wz = (q[1] - c[1]) / l2;
    const r = t / Math.tan(Math.abs(ang[i]) / 2);
    const sx = c[0] - ux * t, sz = c[1] - uz * t;
    const sgn = Math.sign(ang[i]);
    // Centre of the arc, to the left (+) or right (-) of the incoming direction.
    const ox = sx + uz * sgn * r, oz = sz - ux * sgn * r;
    const steps = Math.max(3, Math.ceil(Math.abs(ang[i]) / 0.06));
    for (let k = 0; k <= steps; k++) {
      const a = (ang[i] * k) / steps, ca = Math.cos(a), sa = Math.sin(a);
      const vx = sx - ox, vz = sz - oz;
      out.push([ox + vx * ca + vz * sa, oz - vx * sa + vz * ca]);
    }
    void wx; void wz;
  }
  return out;
}

function resample(poly, closed, step) {
  const pts = closed ? poly.concat([poly[0]]) : poly;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const len = cum[cum.length - 1];
  const segs = Math.max(4, Math.round(len / step));
  const n = closed ? segs : segs + 1;
  const X = new Float64Array(n), Z = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (len * i) / segs;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = clamp((s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]), 0, 1);
    X[i] = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t;
    Z[i] = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t;
  }
  return { X, Z, len, n };
}

export class Path {
  /**
   * @param {number[][]} points [x, z, cornerRadius] polygon vertices. On a closed path the first one is s = 0.
   * @param {{closed?:boolean, step?:number, width?:number, smooth?:number}} opts
   */
  constructor(points, { closed = false, step = 5, width = 10, smooth = 6 } = {}) {
    this.closed = closed;
    this.width = width;
    this.hw = width / 2;
    let r = resample(filletPolyline(points, closed), closed, step);
    // Ease the curvature jumps at the ends of each arc.
    const { n } = r;
    for (let it = 0; it < smooth; it++) {
      const NX = r.X.slice(), NZ = r.Z.slice();
      for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
        const a = mod(i - 1, n), b = (i + 1) % n;
        NX[i] = r.X[i] * 0.5 + (r.X[a] + r.X[b]) * 0.25;
        NZ[i] = r.Z[i] * 0.5 + (r.Z[a] + r.Z[b]) * 0.25;
      }
      r.X = NX; r.Z = NZ;
    }
    const poly = [];
    for (let i = 0; i < n; i++) poly.push([r.X[i], r.Z[i]]);
    r = resample(poly, closed, step);
    this.X = r.X;
    this.Z = r.Z;
    this.n = r.n;
    this.length = r.len;
    this.ds = r.len / (closed ? r.n : r.n - 1);
    this.Y = new Float64Array(r.n);
    this._frames();
  }

  _frames() {
    const { n, X, Z, closed } = this;
    const TX = (this.TX = new Float64Array(n)), TZ = (this.TZ = new Float64Array(n));
    const K = (this.K = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const a = closed ? mod(i - 1, n) : Math.max(0, i - 1), b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1;
      TX[i] = dx / l;
      TZ[i] = dz / l;
    }
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = closed ? mod(i - 1, n) : Math.max(0, i - 1), b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      const cr = TX[b] * TZ[a] - TZ[b] * TX[a];
      raw[i] = Math.asin(clamp(cr, -1, 1)) / (this.ds * (closed || (i > 0 && i < n - 1) ? 2 : 1));
    }
    for (let i = 0; i < n; i++) {
      const a = closed ? mod(i - 1, n) : Math.max(0, i - 1), b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      K[i] = raw[i] * 0.5 + (raw[a] + raw[b]) * 0.25;
    }
  }

  setElevation(fn) {
    for (let i = 0; i < this.n; i++) this.Y[i] = fn(this.X[i], this.Z[i]);
  }

  wrapI(i) { return this.closed ? mod(i, this.n) : clamp(i, 0, this.n - 1); }
  wrapS(s) { return this.closed ? mod(s, this.length) : clamp(s, 0, this.length); }

  /** Interpolated frame at distance s. */
  at(s, out = {}) {
    s = this.wrapS(s);
    const f = s / this.ds;
    let i = Math.floor(f);
    let t = f - i;
    if (!this.closed && i >= this.n - 1) { i = this.n - 2; t = 1; }
    i = this.wrapI(i);
    const j = this.wrapI(i + 1);
    out.x = this.X[i] + (this.X[j] - this.X[i]) * t;
    out.y = this.Y[i] + (this.Y[j] - this.Y[i]) * t;
    out.z = this.Z[i] + (this.Z[j] - this.Z[i]) * t;
    let tx = this.TX[i] + (this.TX[j] - this.TX[i]) * t, tz = this.TZ[i] + (this.TZ[j] - this.TZ[i]) * t;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    out.tx = tx; out.tz = tz;
    out.k = this.K[i] + (this.K[j] - this.K[i]) * t;
    out.h = Math.atan2(tx, tz);
    out.i = i;
    return out;
  }

  /** World position at distance s, `lat` metres left of the centre line. */
  point(s, lat, out = {}) {
    this.at(s, out);
    out.x += out.tz * lat;
    out.z -= out.tx * lat;
    return out;
  }

  /**
   * Nearest point on the path. With a hint only its neighbourhood is searched, so sections that
   * run close to each other are never confused.
   */
  /**
   * Height of the road as it is drawn: flat pieces between the samples, four across its width. The
   * smooth surface underneath can differ from this by several centimetres.
   */
  surfaceY(i, t, lat) {
    const { X, Z, TX, TZ, hw, base } = this, j = this.wrapI(i + 1);
    const u = clamp((lat / hw + 1) * 2, 0, 4), c = Math.min(3, Math.floor(u)), a = (c / 2 - 1) * hw, b = a + hw / 2, f = u - c;
    const y = (k, l) => base(X[k] + TZ[k] * l, Z[k] - TX[k] * l);
    return (y(i, a) * (1 - f) + y(i, b) * f) * (1 - t) + (y(j, a) * (1 - f) + y(j, b) * f) * t;
  }

  project(x, z, hint = -1, out = {}) {
    const { X, Z, n } = this;
    let bi = 0, bd = Infinity;
    if (hint >= 0) {
      for (let k = -14; k <= 14; k++) {
        const i = this.wrapI(hint + k), dx = x - X[i], dz = z - Z[i], d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bi = i; }
      }
    } else {
      for (let i = 0; i < n; i++) {
        const dx = x - X[i], dz = z - Z[i], d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bi = i; }
      }
    }
    const along = (x - X[bi]) * this.TX[bi] + (z - Z[bi]) * this.TZ[bi];
    out.i = bi;
    out.s = this.wrapS(bi * this.ds + clamp(along, -this.ds, this.ds));
    this.at(out.s, out);
    out.lat = (x - out.x) * out.tz - (z - out.z) * out.tx;
    out.i = bi;
    out.dist = Math.hypot(x - out.x, z - out.z);
    return out;
  }
}
