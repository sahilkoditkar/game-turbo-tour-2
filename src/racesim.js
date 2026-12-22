// Race rules without any rendering: grid, countdown, laps, positions, gaps and results.
import { Car } from './car.js';
import { Driver } from './ai.js';
import { collideCars } from './crash.js';
import { TrackEnv } from './trackenv.js';
import { clamp } from './util.js';

export const STEP = 1 / 120;
const START_S = 110; // stages start a little way in, so the grid has road behind it
const FINISH_TAIL = 90;

export class RaceSim {
  /**
   * @param {object} o
   * @param {object} o.track   track definition
   * @param {number} o.laps    Infinity for time trial
   * @param {object[]} o.entries {spec, name, human?:number, skill, dynamic}
   * @param {boolean} [o.rolling] time trial: start without a countdown grid
   */
  constructor({ track, laps, entries, countdown = 3.6 }) {
    this.track = track;
    this.env = new TrackEnv(track);
    this.path = this.env.path;
    this.laps = track.stage ? 1 : laps;
    this.startS = track.stage ? START_S : 0;
    this.lapLen = track.stage ? this.path.length - START_S - FINISH_TAIL : this.path.length;
    this.total = this.lapLen * this.laps;
    this.time = 0;
    this.count = countdown;
    this.state = 'count';
    this.events = [];
    this.acc = 0;
    const n = entries.length;
    this.cars = entries.map((e, i) => {
      const car = new Car(e.spec);
      const c = {
        ...e, idx: i, car, driver: null, prog: 0, lastS: 0, lap: 0, lapStart: 0, laps: [], best: null,
        finished: false, finishTime: null, pos: i + 1, wrong: 0, offT: 0, resetT: 0, ghostRun: null, topSpeed: 0,
      };
      const back = 9 + i * 7.5, lat = (i % 2 ? -1 : 1) * this.path.hw * 0.42;
      this._put(c, this.startS - back, lat);
      c.prog = -back;
      if (e.human == null) {
        const gap = n > 2 ? 5.5 - (11 * i) / (n - 1) : 1.5;
        c.driver = new Driver(car, this.env, { skill: e.skill, dynamic: e.dynamic, gap, seed: i + 1 });
      }
      return c;
    });
    this.humans = this.cars.filter((c) => c.human != null);
    this.order = this.cars.slice();
  }

  _put(c, s, lat = 0, v = 0) {
    const p = this.path.point(s, lat, {}), base = this.env.height(p.x, p.z, lat);
    c.car.place(p.x, base, p.z, p.h, v);
    c.car.hint = p.i;
    c.car.proj = this.path.project(p.x, p.z, p.i, {});
    c.lastS = c.car.proj.s;
  }

  /** Puts a car back on the road where it left it. */
  reset(c) {
    const s = c.car.proj.s;
    c.car.input.throttle = 0;
    this._put(c, s, clamp(c.car.proj.lat, -this.path.hw * 0.4, this.path.hw * 0.4), 0);
    c.resetT = 1;
    this.events.push({ type: 'reset', c });
  }

  update(dt) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this._step(STEP);
    }
    this.alpha = this.acc / STEP;
  }

  _step(dt) {
    if (this.state === 'count') {
      const before = Math.ceil(this.count);
      this.count -= dt;
      const now = Math.ceil(this.count);
      if (now !== before && now >= 0) this.events.push({ type: 'count', n: now });
      if (this.count <= 0) this.state = 'run';
      for (const c of this.cars) {
        // Held on the brakes, engine revving.
        const thr = c.car.input.throttle;
        c.car.rpm += ((0.18 + thr * 0.6) - c.car.rpm) * 6 * dt;
        c.car.px = c.car.x; c.car.py = c.car.y; c.car.pz = c.car.z; c.car.ph = c.car.h;
      }
      return;
    }
    this.time += dt;
    const lead = this._human();
    const all = this.cars.map((c) => c.car);
    for (const c of this.cars) {
      if (c.driver) {
        if (lead && c.driver.dynamic && !lead.finished) c.driver.setPace(this.gap(c, lead), lead.prog / this.total);
        else if (c.finished || lead?.finished) c.driver.pace = c.finished ? 0.8 : 1;
        c.driver.done = c.finished && !this.path.closed;
        if (c.driver.update(dt, all)) { this.reset(c); c.driver.stuck = 0; }
      }
      c.car.step(dt, this.env);
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const hit = collideCars(this.cars[i].car, this.cars[j].car);
        if (hit && hit.power > 0.03) this.events.push({ type: 'contact', a: this.cars[i], b: this.cars[j], ...hit });
      }
    }
    for (const c of this.cars) this._track(c, dt);
    this.order.sort((a, b) => (a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.prog - a.prog));
    this.order.forEach((c, i) => { c.pos = i + 1; });
    if (this.state === 'run' && this.humans.length && this.humans.every((h) => h.finished)) this.state = 'done';
  }

  /** The human the pack paces itself against: whoever is ahead in split screen. */
  _human() {
    let b = null;
    for (const h of this.humans) if (!b || h.prog > b.prog) b = h;
    return b;
  }

  _track(c, dt) {
    const s = c.car.proj.s, L = this.path.length;
    let ds = s - c.lastS;
    if (this.path.closed) { if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L; }
    c.lastS = s;
    c.prog += ds;
    c.resetT = Math.max(0, c.resetT - dt);
    c.topSpeed = Math.max(c.topSpeed, c.car.speed);
    const along = c.car.vx * c.car.proj.tx + c.car.vz * c.car.proj.tz;
    c.wrong = along < -3 && c.car.vf > 0 ? c.wrong + dt : 0;
    if (c.finished) return;
    const lap = Math.floor(c.prog / this.lapLen);
    if (c.prog >= 0 && lap > c.lap) {
      const t = this.time - c.lapStart;
      c.laps.push(t);
      const best = c.best == null || t < c.best;
      if (best) c.best = t;
      c.lap = lap;
      c.lapStart = this.time;
      this.events.push({ type: 'lap', c, time: t, best, lap });
      if (c.prog >= this.total) {
        c.finished = true;
        c.finishTime = this.time;
        this.events.push({ type: 'finish', c, pos: this.cars.filter((x) => x.finished).length });
      }
    }
  }

  /** Seconds that car a is ahead of car b, judged by b's recent speed. */
  gap(a, b) {
    return (a.prog - b.prog) / Math.max(18, b.car.speed);
  }

  /** Hands a human's car to the computer after the flag. */
  autopilot(c) {
    c.driver = new Driver(c.car, this.env, { skill: 0.7, seed: 1 });
  }

  /** Final order. Cars still running get a time estimated from their pace so far. */
  results() {
    const rows = this.cars.map((c) => {
      let t = c.finishTime, est = false;
      if (t == null) {
        const pace = Math.max(12, c.prog / Math.max(1, this.time));
        t = this.time + Math.max(0.05, (this.total - c.prog) / pace);
        est = true;
      }
      return { c, name: c.name, human: c.human, time: t, best: c.best, est };
    });
    rows.sort((a, b) => a.time - b.time);
    rows.forEach((r, i) => { r.pos = i + 1; });
    return rows;
  }
}
