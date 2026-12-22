// Computer drivers: a racing line, a braking plan for it, and a driver that follows both.
import { clamp, clamp01, lerp, wrapAngle, damp, approach } from './util.js';
import { G, SURFACE } from './car.js';

const lines = new WeakMap();

/** A smooth line through the corners that uses the whole road. */
export class RacingLine {
  static for(path) {
    if (!lines.has(path)) lines.set(path, new RacingLine(path));
    return lines.get(path);
  }

  constructor(path) {
    this.path = path;
    const n = path.n, off = (this.off = new Float64Array(n)), lim = path.hw - 1.5;
    const px = (i) => path.X[i] + path.TZ[i] * off[i], pz = (i) => path.Z[i] - path.TX[i] * off[i];
    // Pull each point towards the straight line between its neighbours, coarse steps first.
    for (const [st, iters] of [[12, 60], [6, 60], [3, 60], [1, 40]]) {
      for (let it = 0; it < iters; it++) {
        for (let i0 = 0; i0 < st; i0++) {
          for (let i = i0; i < n; i += st) {
            const a = path.wrapI(i - st), b = path.wrapI(i + st);
            if (a === i || b === i) continue;
            const mx = (px(a) + px(b)) / 2 - path.X[i], mz = (pz(a) + pz(b)) / 2 - path.Z[i];
            off[i] = clamp(lerp(off[i], mx * path.TZ[i] - mz * path.TX[i], 0.7), -lim, lim);
          }
        }
      }
    }
    const k = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = path.wrapI(i - 2), b = path.wrapI(i + 2);
      const h1 = Math.atan2(px(i) - px(a), pz(i) - pz(a)), h2 = Math.atan2(px(b) - px(i), pz(b) - pz(i));
      const l = (Math.hypot(px(i) - px(a), pz(i) - pz(a)) + Math.hypot(px(b) - px(i), pz(b) - pz(i))) / 2;
      k[i] = a === i || b === i ? 0 : Math.abs(wrapAngle(h2 - h1)) / Math.max(1, l);
    }
    this.k = k.map((_, i) => (k[path.wrapI(i - 1)] + 2 * k[i] + k[path.wrapI(i + 1)]) / 4);
  }

  /** Fastest speed at each point for a given car, including the braking needed for what comes next. */
  profile(spec, surfGrip = 1) {
    const { path, k } = this, n = path.n, v = new Float64Array(n);
    const A = spec.grip * G * surfGrip * 0.97, ae = spec.aero / 8100;
    for (let i = 0; i < n; i++) {
      const d = k[i] - A * ae;
      v[i] = d > 1e-5 ? Math.min(spec.vTop, Math.sqrt(A / d)) : spec.vTop;
    }
    const ab = Math.min(spec.brake, spec.grip * 1.05) * G * surfGrip * 0.8;
    for (let pass = 0; pass < (path.closed ? 2 : 1); pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const j = path.closed ? (i + 1) % n : Math.min(n - 1, i + 1);
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * ab * path.ds));
      }
    }
    return v;
  }
}

export class Driver {
  /**
   * @param {{skill:number, dynamic?:boolean, gap?:number, seed?:number}} opts
   *   skill   1 = drives at the limit of the car
   *   dynamic adjust pace to sit `gap` seconds from the player (positive = ahead)
   */
  constructor(car, env, opts) {
    this.car = car;
    this.env = env;
    this.path = env.path;
    this.line = RacingLine.for(env.path);
    this.surfGrip = env.def.surface === 'asphalt' ? 1 : lerp(SURFACE[env.def.surface].grip, 1, car.spec.rally * 0.72);
    this.v = this.line.profile(car.spec, this.surfGrip);
    this.skill = opts.skill;
    this.dynamic = !!opts.dynamic;
    this.gap = opts.gap ?? 0;
    this.pace = 1;
    this.dodge = 0;
    this.phase = (opts.seed ?? 0) * 2.4;
    this.stuck = 0;
    this.t = 0;
    this.p = {};
  }

  /** gapNow: seconds ahead of the player; progress: 0..1 through the race. */
  setPace(gapNow, progress) {
    if (!this.dynamic || gapNow == null) { this.pace = 1; return; }
    // The lead a rival defends melts away towards the end, so a clean drive is always rewarded.
    const target = this.gap > 0 ? this.gap * (1 - 1.15 * clamp01(progress)) : this.gap;
    this.pace = clamp(1 - (gapNow - target) * 0.045, 0.68, 1.075);
  }

  update(dt, others) {
    const { car, path } = this;
    this.t += dt;
    const p = path.project(car.x, car.z, car.hint, this.p);
    const v = Math.max(0, car.vf);
    const sk = this.skill * this.pace * (1 + 0.012 * Math.sin(this.t * 0.35 + this.phase));

    // --- traffic ahead: pick a side and go round ---
    let dodge = 0, cap = Infinity;
    const lineLat = this._off(p.s);
    for (const o of others) {
      if (o === car) continue;
      const q = o.proj;
      if (!q) continue;
      let ds = q.s - p.s;
      if (path.closed) ds = ((ds + path.length * 1.5) % path.length) - path.length / 2;
      const reach = 9 + Math.max(0, v - o.vf) * 2.2 + v * 0.18;
      if (ds < -4.5 || ds > reach) continue;
      const side = p.lat - q.lat, clear = car.halfW + o.halfW + 0.7;
      if (ds < 5 && Math.abs(side) < clear + 1.2) {
        dodge += (side >= 0 ? 1 : -1) * 1.2; // side by side: leave room
        continue;
      }
      if (Math.abs(lineLat + this.dodge - q.lat) < clear + 0.5) {
        const roomL = path.hw - q.lat, roomR = path.hw + q.lat;
        const go = Math.abs(side) > 1 ? Math.sign(side) : roomL > roomR ? 1 : -1;
        dodge += q.lat + go * (clear + 0.6) - lineLat;
        // No way past yet: tuck in behind instead of ramming.
        if (Math.abs(side) < clear * 0.85 && ds < 7 + Math.max(0, v - o.vf) * 1.1) cap = Math.min(cap, Math.max(4, o.vf + (ds - 6) * 0.7));
      }
    }
    const lim = path.hw - 1.3;
    this.dodge = approach(this.dodge, clamp(dodge, -lim * 2, lim * 2), (Math.abs(dodge) > 0.1 ? 5.5 : 2.5) * dt);

    // --- steer at a point further along the line ---
    const look = 6 + v * 0.42;
    const s2 = p.s + look;
    const lat = clamp(this._off(s2) + this.dodge, -lim, lim);
    const tgt = path.point(s2, lat, (this.q ||= {}));
    const ang = wrapAngle(Math.atan2(tgt.x - car.x, tgt.z - car.z) - car.h);
    const ld = Math.hypot(tgt.x - car.x, tgt.z - car.z);
    const curve = (2 * Math.sin(ang)) / Math.max(4, ld);
    const inp = car.input;
    let steer = car.steerFor(curve, v, this.surfGrip);
    if (Math.abs(ang) > 1.6) steer = -Math.sign(ang);
    // Catch the car when a hit has knocked it sideways.
    if (Math.abs(car.slip) > 0.15 && car.speed > 8) steer += car.slip * 1.6;
    inp.steer = clamp(steer, -1, 1);

    // --- speed ---
    const vT = Math.min(this._v(p.s + v * 0.12) * sk, cap);
    const err = vT - v;
    inp.throttle = err > 0 ? clamp01(0.35 + err * 0.6) : 0;
    inp.brake = err < -0.8 ? clamp01(-err * 0.28) : 0;
    if (Math.abs(p.lat) > path.hw + 1 && v > 16) inp.throttle = Math.min(inp.throttle, 0.6);
    inp.handbrake = false;
    car.pace = this.dynamic ? clamp(this.pace, 0.9, 1.1) : 1;

    // --- past the end of a stage: pull up and stay put ---
    if (this.done) {
      const left = path.length - p.s;
      if (left < 12) inp.steer = 0;
      inp.throttle = 0; inp.brake = v > 1 ? 1 : 0; inp.handbrake = v <= 1;
      this.stuck = 0;
      return false;
    }

    // --- facing the wrong way or wedged against something ---
    if (v < 2.5) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.6 && this.stuck < 3.4) {
      inp.throttle = 0; inp.brake = 1; inp.steer = clamp(ang * 2, -1, 1);
    }
    return this.stuck > 4.5; // ask the race to put the car back on the road
  }

  _off(s) {
    const f = this.path.wrapS(s) / this.path.ds, i = Math.floor(f), t = f - i;
    return lerp(this.line.off[this.path.wrapI(i)], this.line.off[this.path.wrapI(i + 1)], t);
  }
  _v(s) {
    const f = this.path.wrapS(s) / this.path.ds, i = Math.floor(f), t = f - i;
    return lerp(this.v[this.path.wrapI(i)], this.v[this.path.wrapI(i + 1)], t);
  }
}
void damp;
