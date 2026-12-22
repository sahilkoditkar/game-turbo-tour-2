// Car physics. Two tyre models are blended by `slide` (0 = grip, 1 = full slide):
//   grip   a bicycle model with a cornering limit; ask for more and the car runs wide (understeer)
//   slide  the tail is loose; steering and throttle set how far it hangs out, letting go straightens it
import { clamp, clamp01, lerp, approach, wrapAngle, damp } from './util.js';

export const G = 9.81;
const FALL = 15; // a little heavier than real life so jumps feel planted
const MAX_LOCK = 0.62;

// grip: share of the tyre's grip, speed: share of top speed, loose: how readily the tail steps out
export const SURFACE = {
  asphalt: { grip: 1, speed: 1, loose: 0, dust: 0 },
  kerb: { grip: 0.96, speed: 1, loose: 0, dust: 0, rumble: 1 },
  dirt: { grip: 0.78, speed: 0.88, loose: 0.3, dust: 1 },
  packed: { grip: 0.66, speed: 0.9, loose: 0.42, dust: 0.8 },
  hardsand: { grip: 0.74, speed: 0.84, loose: 0.34, dust: 1 },
  cobble: { grip: 0.92, speed: 0.97, loose: 0, dust: 0, rumble: 0.35 },
  grass: { grip: 0.6, speed: 0.5, loose: 0.35, dust: 0.5, rumble: 0.5 },
  sand: { grip: 0.58, speed: 0.44, loose: 0.4, dust: 1, rumble: 0.4 },
  water: { grip: 0.62, speed: 0.24, loose: 0.2, dust: 0, rumble: 0.5 },
  snow: { grip: 0.48, speed: 0.5, loose: 0.5, dust: 0.8, rumble: 0.3 },
};

export class Car {
  constructor(spec) {
    this.setSpec(spec);
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.pace = 1; // power multiplier used by the AI pacing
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
    this.spin = 0; // 1 just after a hard hit: the tyres have let go
    this.ax = 0; this.ay = 0; // body accelerations, for suspension and camera
    this.pitch = 0; this.rollB = 0;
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

  /** Largest useful front wheel angle at speed v. Full lock asks for more than the tyres can give. */
  maxSteer(v, sg = 1) {
    return Math.min(MAX_LOCK, Math.atan((this.spec.wb * this.latLimit(v, sg) * 1.35) / Math.max(9, v * v)) + 0.004);
  }

  /** @param env {ground(x, z, car, out)} and optionally {walls(car)} */
  step(dt, env) {
    const sp = this.spec, inp = this.input;
    this.px = this.x; this.py = this.y; this.pz = this.z; this.ph = this.h;
    const g = env.ground(this.x, this.z, this, this.g);
    const surf = SURFACE[g.type] || SURFACE.asphalt;
    this.surface = g.type;
    const rally = surf.grip < 0.95 ? sp.rally : 0;
    const sGrip = lerp(surf.grip, 1, rally * 0.72), sSpeed = lerp(surf.speed, 1, rally * 0.75);
    this.off = surf.grip < 0.7 ? 1 : 0;

    const fx = Math.sin(this.h), fz = Math.cos(this.h); // forward
    const lx = fz, lz = -fx; // left
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * lx + this.vz * lz;
    const v = Math.hypot(vf, vl);
    const contact = clamp01(1 - this.gap / 0.3); // fades out as the wheels leave the ground
    const spin = this.spin;

    // --- steering ---
    const want = clamp(inp.steer, -1, 1);
    const rate = (Math.abs(want) > Math.abs(this.steer) && want * this.steer >= 0 ? 4.6 : 8.5);
    this.steer = approach(this.steer, want, rate * dt);
    const delta = -this.steer * this.maxSteer(Math.abs(vf), sGrip); // left positive

    // --- engine and brakes ---
    const muA = this.latLimit(v, sGrip);
    let throttle = clamp01(inp.throttle), brake = clamp01(inp.brake);
    let aLong = 0;
    const reverse = brake > 0.05 && throttle < 0.05 && vf < 0.8;
    if (reverse) {
      aLong = vf > -11 ? -5.5 * brake : 0;
      brake = 0;
    } else if (throttle > 0) {
      const push = Math.min((this.pm * this.pace) / Math.max(4, Math.abs(vf)), muA * sp.awd * lerp(1, 0.9, this.slide));
      aLong = (vf < -0.5 ? muA * 0.8 : push) * throttle * (this.shiftT > 0 ? 0.45 : 1);
    }
    const brk = Math.min(sp.brake * G * (sGrip * 0.9 + 0.1) * (1 + sp.aero * 0.8 * (v / 90) ** 2), muA * 1.08);
    let aBrake = brake * brk;
    if (inp.handbrake) aBrake = Math.max(aBrake, 0.42 * G * sGrip);
    const vTop = sp.vTop * sSpeed;
    // Extra drag off the road, limited so that running wide is a scrub and not a wall.
    const cdOff = sSpeed < 1 ? this.pm / vTop ** 3 : this.cd * (1 / (this.pace > 1 ? this.pace : 1));
    const aDrag = Math.min(this.roll0 + cdOff * vf * vf, this.cd * vf * vf + 7.5) * Math.sign(vf);
    // Slopes pull the car downhill (softened a little so climbs never stall a slow car).
    const slope = -G * 0.7 * (g.gx * fx + g.gz * fz);

    // --- slide state ---
    const slip = v > 2 ? wrapAngle(this.h - Math.atan2(this.vx, this.vz)) : 0; // nose left of travel = positive
    this.slip = slip;
    const st = -this.steer;
    if (inp.handbrake && vf > 7 && contact > 0.5) this.slide = approach(this.slide, 1, 6 * dt);
    else {
      const holding = Math.abs(slip) > 0.14 && throttle > 0.15 && st * Math.sign(slip) > 0.12 && vf > 8;
      if (holding) this.slide = approach(this.slide, 1, 1.5 * dt);
      else {
        const floor = Math.abs(slip) > 0.22 ? 0.4 : surf.loose * clamp01(v / 12) * (0.35 + 0.65 * Math.abs(this.steer)) * (1 - rally * 0.3);
        this.slide = approach(this.slide, floor, (throttle > 0.15 ? 1.7 : 2.6) * dt);
      }
    }
    const S = this.slide;

    // --- grip yaw: bicycle model, clipped at what the tyres can hold ---
    const longUse = clamp01(Math.max(aBrake, Math.abs(aLong) * 0.7) / Math.max(1, muA));
    const latAvail = muA * Math.sqrt(1 - 0.45 * longUse * longUse);
    const rKin = (vf * Math.tan(delta)) / sp.wb;
    const rMax = latAvail / Math.max(3, Math.abs(vf));
    let rGrip = rKin, under = 0;
    if (Math.abs(rKin) > rMax) {
      under = clamp01((Math.abs(rKin) / rMax - 1) * 2.5);
      rGrip = Math.sign(rKin) * rMax;
    }
    this.under = under * (1 - S) * contact;

    // --- slide yaw: chase a target angle between nose and travel ---
    let slipWant = 0;
    if (throttle > 0.1 || inp.handbrake) {
      const reach = (inp.handbrake ? 0.8 : 0.42 + 0.22 * throttle) * sp.drift;
      slipWant = st * Math.min(0.95, reach);
    }
    const aSlide = muA * lerp(1, 0.86, S) * lerp(1, 0.5, spin);
    const latForce = -clamp(vl / 0.06, -aSlide, aSlide); // body-axis tyre force
    const turnRate = v > 2 ? (latForce * Math.cos(slip)) / v : 0; // how fast the travel direction turns
    const rSlide = clamp(turnRate + (slipWant - slip) * (inp.handbrake ? 4.6 : 3.4), -2.7, 2.7);

    const rWant = lerp(rGrip, rSlide, vf > 3 ? S : 0);
    const authority = contact * (1 - 0.92 * spin);
    this.r = damp(this.r, rWant, lerp(13, 8, S) * authority + 0.02, dt);
    if (spin > 0) {
      this.r *= Math.exp(-0.9 * dt);
      this.spin = Math.max(0, spin - dt / 0.85);
    }

    // --- integrate velocity ---
    const vl0 = vl;
    // At low slide the sideways force also has to turn the car, so clamp against the full limit.
    const latMax = lerp(latAvail * 1.25, aSlide, S) * lerp(1, 0.4, spin) * contact;
    const dvl = -clamp(vl, -latMax * dt, latMax * dt);
    vl += dvl;
    let a = (aLong + slope) * contact - aDrag * (0.3 + 0.7 * contact);
    if (S > 0.05 && v > 5) {
      // The tyre force across a sliding car mostly slows it; give most of that back so drifts keep flowing.
      a += Math.abs(dvl / dt) * Math.abs(Math.sin(slip)) * 0.5 * S * (throttle > 0.1 ? 1 : 0.4);
    }
    vf += a * dt;
    vf -= Math.sign(vf) * Math.min(Math.abs(vf), (aBrake * contact + under * (1 - S) * 2.6 * contact) * dt);
    if (v < 0.4 && throttle < 0.02 && !reverse) { vf *= 0.8; vl *= 0.8; }
    this.vx = fx * vf + lx * vl;
    this.vz = fz * vf + lz * vl;
    this.h = wrapAngle(this.h + this.r * dt);
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // --- height: follow the ground, or fly when it drops away faster than gravity ---
    const g2 = env.ground(this.x, this.z, this, this.g);
    const fall = this.y + this.vy * dt - 0.5 * FALL * dt * dt;
    if (fall > g2.y + 0.0005) {
      this.y = fall;
      this.vy -= FALL * dt;
    } else {
      const land = -this.vy;
      const follow = clamp((g2.y - this.y) / dt, -25, 25);
      if (this.airTime > 0.25 && land > 3) this.event('land', clamp01(land / 12));
      this.vy = follow;
      this.y = g2.y;
    }
    this.gap = this.y - g2.y;
    this.airTime = this.gap > 0.12 ? this.airTime + dt : 0;
    if (this.gap > 0.4) { this.nx = damp(this.nx, 0, 0.6, dt); this.nz = damp(this.nz, 0, 0.6, dt); } else {
      this.nx = damp(this.nx, g2.gx, 14, dt);
      this.nz = damp(this.nz, g2.gz, 14, dt);
    }

    env.walls?.(this, dt);

    // --- bookkeeping for sound, camera and visuals ---
    this.vf = this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h);
    this.vl = this.vx * Math.cos(this.h) - this.vz * Math.sin(this.h);
    this.speed = Math.hypot(this.vx, this.vz);
    const aF = clamp(a - aBrake * Math.sign(vf), -22, 16), aL = clamp(this.r * vf + (vl - vl0) * 0.1, -22, 22);
    this.ax = damp(this.ax, aF * contact, 9, dt);
    this.ay = damp(this.ay, aL * contact, 9, dt);
    this.pitch = damp(this.pitch, clamp(-this.ax * 0.0045, -0.06, 0.06), 7, dt);
    this.rollB = damp(this.rollB, clamp(this.ay * 0.0042, -0.075, 0.075), 7, dt);
    this.wheelSpin += (vf / sp.car.wheel) * dt;
    this._gears(dt, throttle);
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
