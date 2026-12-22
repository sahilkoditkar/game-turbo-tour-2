// What a race car can feel of a track: surface, height and walls. No rendering here.
import { trackPath } from './trackdefs.js';
import { bounceOff } from './crash.js';
import { smoothstep, lerp } from './util.js';

const OFF_SURFACE = { city: 'asphalt', meadow: 'grass', forest: 'grass', desert: 'sand', alpine: 'snow', coast: 'sand' };
export const VERGE = 8; // metres of verge that slopes from the road down to the terrain

export class TrackEnv {
  constructor(def) {
    this.def = def;
    this.path = trackPath(def);
    this.offType = OFF_SURFACE[def.region];
    this.terrain = null; // set by the scene once it is built
    this.tmp = {};
    this._runoff();
    this._kerbs();
  }

  /** Room between the road edge and the wall on each side, narrowed where the track doubles back. */
  _runoff() {
    const { path, def } = this, n = path.n, hw = path.hw;
    const want = def.wall === 'city' ? 2.2 : def.stage ? 6 : 10;
    this.runL = new Float32Array(n).fill(want);
    this.runR = new Float32Array(n).fill(want);
    const skip = Math.ceil(100 / path.ds);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j += 2) {
        let a = Math.abs(i - j);
        if (path.closed) a = Math.min(a, n - a);
        if (a < skip) continue;
        const dx = path.X[j] - path.X[i], dz = path.Z[j] - path.Z[i], d2 = dx * dx + dz * dz;
        if (d2 > 3600) continue;
        const room = Math.max(1.5, Math.sqrt(d2) / 2 - hw - 1.5);
        const side = dx * path.TZ[i] - dz * path.TX[i] > 0 ? this.runL : this.runR;
        side[i] = Math.min(side[i], room);
      }
      // On the inside of a tight bend the wall must stay clear of the bend's centre.
      const k = path.K[i], lim = Math.max(1.5, 0.72 / Math.max(1e-4, Math.abs(k)) - hw);
      if (k > 0) this.runL[i] = Math.min(this.runL[i], lim);
      else this.runR[i] = Math.min(this.runR[i], lim);
    }
    for (const arr of [this.runL, this.runR]) {
      // Spread each narrow spot to its neighbours, then smooth, so the wall never steps.
      for (let it = 0; it < 6; it++) {
        const c = arr.slice();
        for (let i = 0; i < n; i++) arr[i] = Math.min(c[i], c[path.wrapI(i - 1)] + 0.5, c[path.wrapI(i + 1)] + 0.5);
      }
      for (let it = 0; it < 6; it++) {
        const c = arr.slice();
        for (let i = 0; i < n; i++) arr[i] = Math.min(c[i], (c[path.wrapI(i - 1)] + c[path.wrapI(i + 1)] + 2 * c[i]) / 4);
      }
    }
  }

  _kerbs() {
    const { path, def } = this, n = path.n;
    this.kerbL = new Uint8Array(n);
    this.kerbR = new Uint8Array(n);
    if (def.stage || def.wall === 'city') return;
    for (let i = 0; i < n; i++) {
      const k = path.K[i];
      if (Math.abs(k) < 0.0075) continue;
      for (let j = -3; j <= 3; j++) (k > 0 ? this.kerbL : this.kerbR)[path.wrapI(i + j)] = 1; // apex
      for (let j = 0; j <= 7; j++) (k > 0 ? this.kerbR : this.kerbL)[path.wrapI(i + j)] = 1; // exit
    }
  }

  wallAt(i, lat) { return this.path.hw + (lat > 0 ? this.runL[i] : this.runR[i]); }

  /** Height of the drawn surface under a wheel. */
  wheelY(x, z, car) {
    const path = this.path, p = path.project(x, z, car.hint, this.tmp), a = Math.abs(p.lat) - path.hw;
    if (a > 0) return this.height(x, z, p.lat);
    const f = (path.closed ? p.s : Math.min(p.s, path.length - 0.01)) / path.ds, i = Math.floor(f);
    return path.surfaceY(path.wrapI(i), f - i, p.lat) + 0.02;
  }

  height(x, z, lat) {
    const a = Math.abs(lat) - this.path.hw, base = this.path.base(x, z);
    if (a <= 0 || !this.terrain) return base;
    const t = smoothstep(0, VERGE, a);
    return Math.max(this.terrain.sample(x, z), lerp(base, base - 0.9, t));
  }

  ground(x, z, car, out) {
    const p = this.path.project(x, z, car.hint, (car.proj ||= {}));
    car.hint = p.i;
    const a = Math.abs(p.lat) - this.path.hw;
    if (a <= 0.1) out.type = this.def.surface;
    else if (a < 1.5 && (p.lat > 0 ? this.kerbL : this.kerbR)[p.i]) out.type = 'kerb';
    else out.type = this.offType;
    out.y = this.height(x, z, p.lat);
    // Slope from the smooth base surface; good enough on the verge too.
    const e = 1.5, b = this.path.base;
    out.gx = (b(x + e, z) - b(x - e, z)) / (2 * e);
    out.gz = (b(x, z + e) - b(x, z - e)) / (2 * e);
    return out;
  }

  walls(car) {
    const p = car.proj, path = this.path;
    const lat = (car.x - p.x) * p.tz - (car.z - p.z) * p.tx;
    const cs = Math.abs(Math.sin(car.h) * p.tx + Math.cos(car.h) * p.tz);
    const half = cs * car.halfW + Math.sqrt(Math.max(0, 1 - cs * cs)) * car.halfL;
    const lim = this.wallAt(p.i, lat) - half;
    if (Math.abs(lat) > lim) {
      const s = lat > 0 ? 1 : -1; // wall on the left pushes right
      const hit = bounceOff(car, -s * p.tz, s * p.tx, Math.abs(lat) - lim);
      if (hit > 1.2) car.event('wall', Math.min(1, hit / 16));
      else if (car.speed > 6) car.scrape = 0.1;
    }
    if (!path.closed && p.s <= 0.01) {
      const back = (car.x - p.x) * p.tx + (car.z - p.z) * p.tz;
      if (back < -14) bounceOff(car, p.tx, p.tz, -14 - back);
    }
  }
}
