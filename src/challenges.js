// Speed traps, average-speed zones and drift zones. Pure logic: feed it the car, get results back.
import { places, ROAD } from './worlddef.js';
import { mod, clamp } from './util.js';

const LIST = places.filter((p) => ['trap', 'drift', 'avg'].includes(p.type));
export const starsFor = (targets, v) => targets.filter((t) => v >= t).length;

/** Points per second for a slide: angle times speed. */
export function driftRate(car) {
  const a = Math.abs(car.slip);
  return car.speed > 8 && a > 0.16 && a < 2 && car.gap < 0.2 ? Math.min(a, 1) * car.speed * 32 : 0;
}

export class Challenges {
  constructor() { this.active = null; this.prev = null; }

  /** Signed distance past a line across the road at s, and how far off-centre. */
  _line(p, s, x, z) {
    const o = ROAD[p.road].path.at(s, {});
    const dx = x - o.x, dz = z - o.z;
    return { f: dx * o.tx + dz * o.tz, l: Math.abs(dx * o.tz - dz * o.tx) };
  }

  /** @returns events: {type:'start'|'end'|'cancel'|'trap', place, value, stars} */
  update(dt, car) {
    const out = [], a = this.prev, x = car.x, z = car.z;
    this.prev = { x, z };
    if (!a || Math.hypot(a.x - x, a.z - z) > 30) { if (this.active) { out.push({ type: 'cancel', place: this.active.place }); this.active = null; } return out; }
    const crossed = (p, s) => {
      const n = this._line(p, s, x, z), m = this._line(p, s, a.x, a.z), hw = ROAD[p.road].path.hw + 2.5;
      return n.l < hw && m.f * n.f <= 0 && m.f !== n.f ? (n.f > m.f ? 1 : -1) : 0;
    };
    for (const p of LIST) {
      if (this.active && this.active.place !== p) continue;
      if (p.type === 'trap') {
        if (Math.abs(p.x - x) > 60 || Math.abs(p.z - z) > 60) continue;
        if (crossed(p, p.s)) { const v = car.speed * 3.6; out.push({ type: 'trap', place: p, value: v, stars: starsFor(p.targets, v) }); }
        continue;
      }
      if (!this.active) {
        const near0 = Math.abs(p.x - x) < 60 && Math.abs(p.z - z) < 60, near1 = Math.abs(p.x2 - x) < 60 && Math.abs(p.z2 - z) < 60;
        if (!near0 && !near1) continue;
        const d0 = near0 ? crossed(p, p.s) : 0, d1 = near1 ? crossed(p, p.s + p.len) : 0;
        if (d0 > 0 || d1 < 0) { this.active = { place: p, dir: d0 > 0 ? 1 : -1, t: 0, value: 0, off: 0 }; out.push({ type: 'start', place: p }); return out; }
        continue;
      }
      const c = this.active, path = ROAD[p.road].path;
      c.t += dt;
      const q = path.project(x, z, -1, (this.q ||= {}));
      let s = q.s - p.s;
      if (path.closed) s = mod(s + path.length / 2, path.length) - path.length / 2;
      c.done = clamp((c.dir > 0 ? s : p.len - s) / p.len, 0, 1);
      if (p.type === 'drift') c.value += driftRate(car) * dt;
      else c.value = ((c.done * p.len) / Math.max(0.5, c.t)) * 3.6;
      c.off = Math.abs(q.lat) > path.hw + 14 ? c.off + dt : 0;
      const leave = c.dir > 0 ? crossed(p, p.s + p.len) > 0 : crossed(p, p.s) < 0;
      const back = c.dir > 0 ? crossed(p, p.s) < 0 : crossed(p, p.s + p.len) > 0;
      if (leave) {
        if (p.type === 'avg') c.value = (p.len / c.t) * 3.6;
        out.push({ type: 'end', place: p, value: c.value, stars: starsFor(p.targets, c.value) });
        this.active = null;
      } else if (back || c.off > 2.5 || c.t > 180) { out.push({ type: 'cancel', place: p }); this.active = null; }
    }
    return out;
  }
}
