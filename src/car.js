// Car physics, seen from above: two axles whose tyres push sideways in proportion to how far they are
// dragged off their rolling direction, up to a limit. Weight moves between the axles under power and
// braking, so the car turns in on the brakes and pushes wide on the throttle.
// `slide` (0 = grip, 1 = drifting) blends in a drift controller: steering and throttle set how far the
// tail hangs out, letting go straightens it.
// The body rides on four springs. It squats, dives, leans, floats over crests and can leave the ground.
import { clamp, clamp01, lerp, approach, wrapAngle, damp, smoothstep } from './util.js';

export const G = 9.81;
const FALL = 15; // a little heavier than real life so jumps feel planted
const MAX_LOCK = 0.62;
const PEAK_F = 0.115, PEAK_R = 0.1; // slip angle, in radians, at which each axle grips hardest
const SPRING = 150, DAMP = 13.5; // ride: about 2 Hz, settles after one bounce
const SAG = FALL / SPRING; // how far the body can rise before the wheels hang free
const TRAVEL = 0.1; // how far it can sink before the bump stops

/** Share of the grip a tyre gives at x times its best slip angle. */
const tyre = (x) => { const a = Math.abs(x); return Math.sign(x) * (a < 1 ? a * (1.5 - 0.5 * a * a) : 1 - 0.12 * Math.min(1, (a - 1) / 2)); };
/** Small bumps, felt through the springs. */
const bumps = (x, z) => Math.sin(x * 1.9 + z * 0.7) * 0.5 + Math.sin(z * 2.7 - x * 1.1) * 0.35 + Math.sin(x * 4.1 + z * 3.3) * 0.15;
// How much each kind of car moves on its springs.
const SOFT = { roadster: 1.15, hatch: 1.05, rally: 1.25, muscle: 1.45, coupe: 0.9, tuner: 0.75, gt: 0.9, super: 0.55, proto: 0.3, hyper: 0.5, f1: 0.22 };

// grip: share of the tyre's grip, speed: share of top speed, loose: how readily the tail steps out,
// rough: height of the bumps in metres
export const SURFACE = {
  asphalt: { grip: 1, speed: 1, loose: 0, dust: 0, rough: 0.0015 },
  kerb: { grip: 0.96, speed: 1, loose: 0, dust: 0, rumble: 1, rough: 0.022 },
  dirt: { grip: 0.78, speed: 0.88, loose: 0.3, dust: 1, rough: 0.02 },
  packed: { grip: 0.66, speed: 0.9, loose: 0.42, dust: 0.8, rough: 0.012 },
  hardsand: { grip: 0.74, speed: 0.84, loose: 0.34, dust: 1, rough: 0.016 },
  cobble: { grip: 0.92, speed: 0.97, loose: 0, dust: 0, rumble: 0.35, rough: 0.009 },
  grass: { grip: 0.6, speed: 0.5, loose: 0.35, dust: 0.5, rumble: 0.5, rough: 0.026 },
  sand: { grip: 0.58, speed: 0.44, loose: 0.4, dust: 1, rumble: 0.4, rough: 0.026 },
  water: { grip: 0.62, speed: 0.24, loose: 0.2, dust: 0, rumble: 0.5, rough: 0.012 },
  snow: { grip: 0.48, speed: 0.5, loose: 0.5, dust: 0.8, rumble: 0.3, rough: 0.022 },
};

export class Car {
  constructor(spec) {
    this.setSpec(spec);
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.pace = 1; // power multiplier used by the AI pacing
    this.wheelH = [0, 0, 0, 0];
    this.g = { y: 0, type: 'asphalt', gx: 0, gz: 0 };
    this.place(0, 0, 0, 0);
  }

  setSpec(spec) {
    this.spec = spec;
    this.halfL = spec.len / 2;
    this.halfW = spec.wid / 2;
    this.radius = Math.hypot(this.halfL, this.halfW);
    this.mass = spec.mass;
    this.inertia = (spec.mass * (spec.len ** 2 + spec.wid ** 2)) / 12;
    this.pm = spec.power;
    this.soft = SOFT[spec.car.body] ?? 1;
    this.k2 = 0.28 * spec.wb ** 2; // yaw inertia over mass
    this.roll0 = 0.12;
    // Drag chosen so the car runs out of breath exactly at its top speed.
    this.cd = (this.pm / spec.vTop - this.roll0) / spec.vTop ** 2;
  }

  place(x, y, z, h, v = 0) {
    this.x = this.px = x; this.y = this.py = y; this.z = this.pz = z;
    this.h = this.ph = h;
    this.vx = Math.sin(h) * v; this.vz = Math.cos(h) * v; this.vy = 0;
    this.r = 0;
    this.steer = 0;
    this.slide = 0; this.slip = 0;
    this.vf = v; this.vl = 0; this.speed = v;
    this.gap = 0; this.airTime = 0;
    this.gy = y; this.load = 1; // ground under the wheels, and the share of the weight they carry
    this.wy = [0, 0, 0, 0]; // each wheel's height against the body, for drawing
    this.thr = 0; this.brk = 0; // pedals as the car feels them
    this.delta = 0; this.still = 0; this.touchT = 0; this.blocked = 0;
    this.spin = 0; // 1 just after a hard hit: the tyres have let go
    this.ax = 0; this.ay = 0; // body accelerations, for suspension and camera
    this.pitch = 0; this.rollB = 0; this.pitchV = 0; this.rollV = 0;
    this.gear = 1; this.rpm = 0.2; this.shiftT = 0;
    this.wheelSpin = 0;
    this.off = 0; this.under = 0;
    this.surface = 'asphalt';
    this.hint = -1;
    this.nx = 0; this.nz = 0;
    this.hits = null;
  }

  /** Cornering limit in m/s² at speed v on a surface with grip factor sg. */
  latLimit(v, sg = 1) {
    return this.spec.grip * G * sg * (1 + this.spec.aero * (v / 90) ** 2);
  }

  /** How far past its best the front axle is pushed at full lock: more at speed, so the car runs wide. */
  _push(v, sg) { return 1 + 0.32 * smoothstep(16 * sg, 42 * sg, v); }

  /** Steering input that follows a bend of curvature k (positive = left) at speed v. */
  steerFor(k, v, sg = 1) {
    const slow = Math.atan(this.spec.wb * k) / MAX_LOCK;
    const need = Math.min(1, (Math.abs(k) * v * v) / this.latLimit(v, sg));
    // Undo the curve in tyre().
    const x = 2 * Math.sin(Math.asin(need) / 3);
    return -lerp(slow, (Math.sign(k) * x) / this._push(v, sg), smoothstep(3, 9, v));
  }

  /** @param env {ground(x, z, car, out)} and optionally {walls(car), wheelY(x, z, car)} */
  step(dt, env) {
    const sp = this.spec, inp = this.input;
    this.px = this.x; this.py = this.y; this.pz = this.z; this.ph = this.h;
    const g = env.ground(this.x, this.z, this, this.g);
    const surf = SURFACE[g.type] || SURFACE.asphalt;
    this.surface = g.type;
    const rally = surf.grip < 0.95 ? sp.rally : 0;
    const sGrip = lerp(surf.grip, 1, rally * 0.72), sSpeed = lerp(surf.speed, 1, rally * 0.75);
    this.off = surf.grip <= 0.62 ? 1 : 0;

    const fx = Math.sin(this.h), fz = Math.cos(this.h); // forward
    const lx = fz, lz = -fx; // left
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * lx + this.vz * lz;
    const v = Math.hypot(vf, vl), av = Math.abs(vf);
    const contact = clamp01(this.load * 2.5); // fades out as the wheels leave the ground
    const spin = this.spin;

    // --- pedals and steering: a foot and two hands take a moment ---
    const want = clamp(inp.steer, -1, 1);
    const rate = want * this.steer < 0 ? 9 : Math.abs(want) < Math.abs(this.steer) ? 6.5 : lerp(5.4, 3.6, clamp01(v / 60));
    this.steer = approach(this.steer, want, rate * dt);
    this.thr = approach(this.thr, clamp01(inp.throttle), (inp.throttle > this.thr ? 6 : 12) * dt);
    this.brk = approach(this.brk, clamp01(inp.brake), (inp.brake > this.brk ? 7 : 14) * dt);
    const throttle = this.thr, st = -this.steer;
    let brake = this.brk;

    // --- engine and brakes ---
    // Grip follows the load on the tyres: a little more in a dip, less over a crest.
    const muA = this.latLimit(v, sGrip) * Math.pow(clamp(this.load, 0.05, 1.5), 0.85);
    let aLong = 0;
    // Holding the brake stops the car first and only then backs up.
    this.still = inp.brake > 0.05 && Math.abs(vf) < 0.5 ? this.still + dt : 0;
    const reverse = inp.brake > 0.05 && inp.throttle < 0.05 && (vf < -0.3 || this.still > 0.28);
    if (reverse) {
      aLong = vf > -11 ? -5.5 * brake : 0;
      brake = 0;
    } else if (throttle > 0.01) {
      const push = Math.min((this.pm * this.pace) / Math.max(4, av), muA * sp.awd * lerp(1, 0.9, this.slide));
      aLong = (vf < -0.5 ? muA * 0.8 : push) * throttle * (this.shiftT > 0 ? 0.35 : 1) * (inp.handbrake ? 0.12 : 1);
    } else if (av > 0.6) aLong = -Math.sign(vf) * (vf < 0 ? 2.4 : 1.3 + 0.014 * av); // engine braking
    const brk = Math.min(sp.brake * G * (sGrip * 0.9 + 0.1) * (1 + sp.aero * 0.8 * (v / 90) ** 2), muA * 1.08);
    let aBrake = brake * brk;
    if (inp.handbrake) aBrake = Math.max(aBrake, 0.5 * G * sGrip);
    const vTop = sp.vTop * sSpeed;
    // Extra drag off the road, limited so that running wide is a scrub and not a wall.
    const cdOff = sSpeed < 1 ? this.pm / vTop ** 3 : this.cd * (1 / (this.pace > 1 ? this.pace : 1));
    const aDrag = Math.min(this.roll0 + cdOff * vf * vf, this.cd * vf * vf + 7.5) * Math.sign(vf);
    // Slopes pull the car downhill (softened a little so climbs never stall a slow car).
    const slope = -G * 0.7 * (g.gx * fx + g.gz * fz);

    // --- slide state ---
    const slip = v > 2 ? wrapAngle(this.h - Math.atan2(this.vx, this.vz)) : 0; // nose left of travel = positive
    this.slip = slip;
    if (inp.handbrake && vf > 7 && contact > 0.5) this.slide = approach(this.slide, 1, 6 * dt);
    else {
      // Throttle and steering in keep a drift alive; steering against it brings the tail back gently.
      const into = st * Math.sign(slip), holding = Math.abs(slip) > 0.24 && throttle > 0.15 && Math.abs(into) > 0.12 && vf > 8;
      if (holding) this.slide = approach(this.slide, 1, 1.5 * dt);
      else {
        const floor = Math.max(this._loosen(aLong, muA, sp, vf, throttle), Math.abs(slip) > 0.26 ? 0.4 : surf.loose * clamp01(v / 12) * (0.35 + 0.65 * Math.abs(this.steer)) * (1 - rally * 0.3));
        this.slide = approach(this.slide, floor, (throttle > 0.15 ? 1.9 : 2.6) * dt);
      }
    }
    const S = this.slide, half = sp.wb / 2;

    // --- grip: each axle's tyres against the way they are being dragged ---
    const w = smoothstep(3, 9, av); // below walking pace the car simply rolls where the wheels point
    const shift = clamp((this.ax / G) * 0.1, -0.085, 0.065); // weight moved to the back axle
    const nf = 0.5 - shift, nr = 0.5 + shift;
    const roll = Math.max(3, av);
    const travelF = Math.atan2(vl + half * this.r, roll), travelR = Math.atan2(vl - half * this.r, roll);
    const pushed = this._push(v, sGrip);
    // The steering asks for a slip angle, not a wheel angle, so full lock is always worth something.
    const dyn = clamp(travelF * 0.9 + st * pushed * PEAK_F, -MAX_LOCK, MAX_LOCK), slow = st * MAX_LOCK;
    const delta = (this.delta = lerp(slow, dyn, w));
    // Braking and driving use up some of what the tyres have for cornering.
    const useB = Math.min(0.72, aBrake / Math.max(1, muA)) * (1 - 0.25 * Math.abs(this.steer));
    const useD = Math.min(clamp(0.28 + 0.24 * sp.drift, 0.4, 0.62), Math.max(0, aLong) / Math.max(1, muA));
    const gripF = muA * 2 * nf * Math.sqrt(1 - useB * useB) * 0.5;
    const gripR = muA * 2 * nr * Math.sqrt(1 - Math.max(useB * 0.6, useD) ** 2) * 0.545;
    const forceF = gripF * tyre((delta - travelF) / PEAK_F), forceR = -gripR * tyre(travelR / PEAK_R);
    const under = clamp01((Math.abs(this.steer) * pushed - 1) * 2.6) * w;
    this.under = under * (1 - S) * contact;
    // Turning force of the two axles, with a light hand on the tail so it does not wag.
    const path = (forceF + forceR) / Math.max(6, av);
    let turnGrip = (half * (forceF - forceR)) / this.k2 - (this.r - path) * (2.4 + 0.07 * av + 14 * Math.max(0, Math.abs(slip) - 0.12));
    const rKin = clamp((vf * Math.tan(delta)) / sp.wb, -muA / Math.max(3, av), muA / Math.max(3, av));
    turnGrip = lerp((rKin - this.r) * 12, turnGrip, w);

    // --- drift: chase a target angle between nose and travel ---
    let slipWant = 0;
    const out = Math.abs(slip) > 0.24; // properly sideways, as opposed to a little loose
    if (inp.handbrake) slipWant = st * Math.min(0.95, 0.8 * sp.drift);
    else if (throttle > 0.1) slipWant = out ? Math.max(0, st * Math.sign(slip)) * Math.sign(slip) * Math.min(0.85, (0.32 + 0.3 * throttle) * sp.drift * (1 + 0.45 * surf.loose * (1 - rally * 0.4))) : st * 0.2 * throttle;
    // How fast the tail may come round: out with the handbrake, back in, and back in against the lock.
    const against = out && !inp.handbrake && st * Math.sign(slip) < -0.12;
    const swing = inp.handbrake ? 1.5 : against ? 1.05 : 2;
    const aSlide = muA * lerp(1, 0.86, S) * lerp(1, 0.5, spin);
    const latForce = -clamp(vl / 0.06, -aSlide, aSlide); // body-axis tyre force
    const turnRate = v > 2 ? (latForce * Math.cos(slip)) / v : 0; // how fast the travel direction turns
    const rSlide = clamp(turnRate + clamp((slipWant - slip) * (inp.handbrake ? 4.6 : 3.4), -swing, swing), -2.6, 2.6);
    const turnSlide = (rSlide - this.r) * 8;

    const mix = vf > 3 ? S : 0;
    this.r += lerp(turnGrip, turnSlide, mix) * contact * (1 - 0.92 * spin) * dt;
    this.r = clamp(this.r, -5, 5);
    if (spin > 0) {
      this.r *= Math.exp(-0.9 * dt);
      this.spin = Math.max(0, spin - dt / 0.85);
    }

    // --- integrate velocity ---
    const hold = clamp(-vl / dt, -muA * 1.25, muA * 1.25); // rolling: no sideways movement at all
    const side = lerp(forceF * Math.cos(delta) + forceR, hold, 1 - w);
    const aLat = lerp(side, clamp(-vl / dt, -aSlide, aSlide), mix) * lerp(1, 0.4, spin) * contact;
    vl += aLat * dt;
    let a = (aLong + slope) * contact - aDrag * (0.3 + 0.7 * contact);
    a -= Math.abs(forceF * Math.sin(delta)) * w * (1 - S) * 0.6 * contact * Math.sign(vf); // tyre scrub
    if (S > 0.05 && v > 5) {
      // The tyre force across a sliding car mostly slows it; give most of that back so drifts keep flowing.
      const lost = Math.abs(aLat) * Math.abs(Math.sin(slip));
      a += lost * 0.5 * S * (throttle > 0.1 ? 1 : 0.4);
      // A shallow slide keeps its speed, a deep one scrubs it off however strong the engine is.
      const most = (lerp(3, -1.6, smoothstep(0.18, 0.55, Math.abs(slip))) + lost) / Math.max(0.4, Math.cos(slip));
      a = Math.min(a, lerp(Math.max(a, most), most, S));
    }
    vf += a * dt;
    vf -= Math.sign(vf) * Math.min(Math.abs(vf), (aBrake * contact + this.under * 1.4) * dt);
    if (v < 0.4 && inp.throttle < 0.02 && !reverse) { vf *= 0.8; vl *= 0.8; }
    this.vx = fx * vf + lx * vl;
    this.vz = fz * vf + lz * vl;
    this.h = wrapAngle(this.h + this.r * dt);
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this._ride(dt, env, surf);
    this.touchT = Math.max(0, this.touchT - dt);
    env.walls?.(this, dt);
    this.blocked = this.touchT > 0 && inp.throttle > 0.5 && Math.hypot(this.vx, this.vz) < 1.6 ? this.blocked + dt : 0;

    // --- bookkeeping for sound, camera and visuals ---
    this.vf = this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h);
    this.vl = this.vx * Math.cos(this.h) - this.vz * Math.sin(this.h);
    this.speed = Math.hypot(this.vx, this.vz);
    const aF = clamp(a - aBrake * Math.sign(vf) * (Math.abs(vf) > 0.3 ? 1 : 0), -22, 16);
    this.ax = damp(this.ax, aF * contact, 14, dt);
    this.ay = damp(this.ay, clamp(aLat, -30, 30) * contact, 14, dt);
    // The body leans on its springs: quick to move, one small overshoot, then settled.
    const W = 11 / Math.sqrt(0.6 + 0.4 * this.soft), D = 2 * 0.5 * W;
    this.pitchV += ((clamp(-this.ax * 0.0042 * this.soft, -0.075, 0.075) - this.pitch) * W * W - this.pitchV * D) * dt;
    this.rollV += ((clamp(this.ay * 0.0056 * this.soft, -0.1, 0.1) - this.rollB) * W * W - this.rollV * D) * dt;
    this.pitch += this.pitchV * dt;
    this.rollB += this.rollV * dt;
    this.wheelSpin += (vf / sp.car.wheel) * dt;
    this._gears(dt, throttle);
  }

  /** Strong engines loosen the tail out of slow corners: more so when only the back wheels drive. */
  _loosen(aLong, muA, sp, vf, throttle) {
    if (vf < 5 || throttle < 0.6) return 0;
    const spare = clamp01((aLong / muA - 0.3) * 2.4) * clamp01((0.98 - sp.awd) * 3.2);
    return 0.62 * spare * clamp01((Math.abs(this.steer) - 0.45) * 2.5) * (1 - smoothstep(18, 28, vf));
  }

  /** Height and attitude: the body on its springs over the ground under each wheel. */
  _ride(dt, env, surf) {
    const g = env.ground(this.x, this.z, this, this.g), H = this.wheelH, half = this.spec.wb / 2, tr = this.halfW * 0.86;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), rough = surf.rough * clamp01(this.speed / 6);
    let mean = 0, felt = 0;
    for (let i = 0; i < 4; i++) {
      const f = i < 2 ? half : -half, l = i % 2 ? -tr : tr, dx = fx * f + fz * l, dz = fz * f - fx * l;
      const y = env.wheelY ? env.wheelY(this.x + dx, this.z + dz, this) : g.y + g.gx * dx + g.gz * dz;
      H[i] = y;
      mean += y / 4;
      felt += (rough * bumps(this.x + dx, this.z + dz)) / 4;
    }
    const pf = (H[0] + H[1] - H[2] - H[3]) / (4 * half), pl = (H[0] + H[2] - H[1] - H[3]) / (4 * tr);
    const gy = mean + felt, most = 2 + this.speed * 0.7, rise = clamp((gy - this.gy) / dt, -most, most);
    this.gy = gy;
    const air = this.y - gy > SAG;
    const push = Math.max(0, FALL + SPRING * (gy - this.y) + DAMP * (clamp(rise, -9, 9) - this.vy)) * (air ? 0 : 1);
    this.load = damp(this.load, Math.min(2, push / FALL), 60, dt);
    this.vy += (push - FALL) * dt;
    this.y += this.vy * dt;
    if (this.y < gy - TRAVEL) {
      if (this.airTime > 0.25 && rise - this.vy > 2.5) this.landed = Math.max(this.landed || 0, rise - this.vy);
      this.y = gy - TRAVEL;
      // A kerb or a ledge jolts the car; only a real slope may carry it upwards.
      this.vy = Math.max(this.vy, Math.min(rise, Math.max(0, this.nx * this.vx + this.nz * this.vz) + 0.5));
    }
    if (this.airTime > 0.25 && !air) { this.event('land', clamp01(Math.max(this.landed || 0, rise - this.vy) / 12)); this.landed = 0; }
    this.gap = Math.max(0, this.y - gy - SAG);
    this.airTime = air ? this.airTime + dt : 0;
    const gx = pf * fx + pl * fz, gz = pf * fz - pl * fx, k = air ? 0.5 : 20;
    this.nx = damp(this.nx, air ? 0 : gx, k, dt);
    this.nz = damp(this.nz, air ? 0 : gz, k, dt);
    // Where each wheel sits against the body, so the tyres stay on the ground while the body moves.
    const bf = this.nx * fx + this.nz * fz, bl = this.nx * fz - this.nz * fx;
    for (let i = 0; i < 4; i++) this.wy[i] = clamp(H[i] - (this.y + bf * (i < 2 ? half : -half) + bl * (i % 2 ? -tr : tr)), -0.11, 0.13);
  }

  _gears(dt, throttle) {
    const n = 6, top = this.spec.vTop, v = Math.abs(this.vf);
    const upAt = (g) => top * Math.pow(g / n, 0.82) * (g === n ? 1.1 : 0.97);
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (this.gear < n && v > upAt(this.gear) && this.shiftT <= 0) { this.gear++; this.shiftT = 0.12; this.event('shift', 1); }
    else if (this.gear > 1 && v < upAt(this.gear - 1) * 0.8) this.gear--;
    const lo = this.gear === 1 ? 0 : upAt(this.gear - 1) * 0.62, hi = upAt(this.gear);
    let t = clamp01((v - lo) / (hi - lo));
    if (this.gear === 1 && throttle > 0.2) t = Math.max(t, 0.3 * throttle);
    if (this.slide > 0.4 && throttle > 0.3) t = Math.min(1, t + 0.12);
    this.rpm = damp(this.rpm, 0.16 + 0.84 * t, 14, dt);
  }

  event(type, power) { (this.hits ||= []).push({ type, power, x: this.x, z: this.z }); }

  /** Smoothed pose between physics steps. */
  pose(alpha, out) {
    out.x = lerp(this.px, this.x, alpha);
    out.y = lerp(this.py, this.y, alpha);
    out.z = lerp(this.pz, this.z, alpha);
    out.h = this.ph + wrapAngle(this.h - this.ph) * alpha;
    return out;
  }
}
